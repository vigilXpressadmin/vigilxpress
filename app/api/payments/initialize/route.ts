import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  customerEmailSchema,
  mapCheckoutRpcFailure,
  parsePaystackInitialization,
} from '@/lib/payments/payment-initialize.mjs';

const requestSchema = z.object({
  address: z.object({
    label: z.string().trim().min(1).max(80),
    line1: z.string().trim().min(3).max(300),
    area: z.string().trim().min(1).max(120),
    city: z.string().trim().min(1).max(120),
    instructions: z.string().trim().max(500).optional().default(''),
  }),
  items: z.array(z.object({
    productId: z.string().uuid(),
    qty: z.number().int().min(1).max(50),
  }).passthrough()).min(1).max(100),
  distanceBand: z.enum(['within_3km', '3_to_6km', 'town_to_town']).default('within_3km'),
});

function logPaymentFailure(code: string) {
  console.error(`[payments/initialize] ${code}`);
}

function getCallbackOrigin(request: NextRequest) {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return new URL(configuredUrl || request.url).origin;
}

export async function POST(request: NextRequest) {
  let orderId: string | undefined;
  try {
    const { user } = await requireRole('customer');
    const email = typeof user.email === 'string' ? user.email.trim() : '';
    if (!customerEmailSchema.safeParse(email).success) {
      logPaymentFailure('EMAIL_INVALID');
      return NextResponse.json({
        error: 'Your account needs a valid email before you can pay',
        code: 'EMAIL_INVALID',
        retryable: false,
      }, { status: 400 });
    }

    let input: z.infer<typeof requestSchema>;
    try {
      input = requestSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: 'Invalid checkout details.', details: error.issues }, { status: 400 });
      }
      return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
    }

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return NextResponse.json({ error: 'Payment service is not configured.' }, { status: 500 });
    }

    const admin = createAdminClient();
    const { data: allowed, error: rateLimitError } = await admin.rpc('consume_api_rate_limit', {
      p_bucket: `payments:initialize:${user.id}`,
      p_limit: 5,
      p_window_seconds: 60,
    });
    if (rateLimitError) throw new Error(`Unable to check payment rate limit: ${rateLimitError.message}`);
    if (allowed !== true) {
      return NextResponse.json({ error: 'Too many payment attempts. Try again shortly.' }, {
        status: 429,
        headers: { 'Retry-After': '60' },
      });
    }

    const { data, error } = await admin.rpc('create_checkout_order', {
      p_customer_id: user.id,
      p_address: input.address,
      p_items: input.items.map((item) => ({
        productId: item.productId,
        quantity: item.qty,
      })),
      p_distance_band: input.distanceBand,
    });
    if (error) {
      const failure = mapCheckoutRpcFailure(error.message);
      logPaymentFailure(failure.code);
      return NextResponse.json({
        error: failure.message,
        code: failure.code,
        retryable: false,
      }, { status: failure.status });
    }

    const created = Array.isArray(data) ? data[0] : data;
    if (!created?.order_group_id || !created?.payment_id || !created?.reference) {
      throw new Error('Checkout order creation returned incomplete payment details.');
    }
    orderId = created.order_group_id;
    if (
      !Number.isSafeInteger(created.amount_kobo)
      || created.amount_kobo <= 0
      || created.currency !== 'NGN'
    ) {
      logPaymentFailure('FEES_UNAVAILABLE');
      return NextResponse.json({
        error: 'Delivery fees are currently unavailable. Please try again later.',
        code: 'FEES_UNAVAILABLE',
        retryable: false,
        orderId,
      }, { status: 503 });
    }

    const payment = {
      id: created.payment_id,
      reference: created.reference,
      amount_kobo: created.amount_kobo,
      currency: 'NGN',
    };
    const { error: pendingError } = await admin
      .from('payments')
      .update({ status: 'pending', updated_at: new Date().toISOString() })
      .eq('id', payment.id)
      .eq('status', 'initialized');
    if (pendingError) throw new Error(`Unable to save pending payment: ${pendingError.message}`);

    let response: Response;
    try {
      const origin = getCallbackOrigin(request);
      const callbackUrl = new URL(
        `/orders/${orderId}?reference=${encodeURIComponent(payment.reference)}`,
        origin
      ).toString();
      response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          amount: payment.amount_kobo,
          currency: 'NGN',
          reference: payment.reference,
          metadata: { order_id: orderId },
          callback_url: callbackUrl,
        }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      logPaymentFailure('PAYSTACK_UNREACHABLE');
      return NextResponse.json({
        error: "We couldn't connect to Paystack. Your order is saved; try initializing payment again.",
        code: 'PAYSTACK_UNREACHABLE',
        retryable: true,
        orderId,
      }, { status: 502 });
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const initialized = parsePaystackInitialization(payload, payment.reference);
    if (!response.ok || !initialized) {
      const { error: updateError } = await admin
        .from('payments')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('id', payment.id)
        .eq('status', 'pending');
      if (updateError) throw new Error(`Paystack initialization failed and payment status could not be recorded: ${updateError.message}`);
      logPaymentFailure('PAYSTACK_REJECTED');
      return NextResponse.json({
        error: "Paystack couldn't accept the payment request. Please contact support if this continues.",
        code: 'PAYSTACK_REJECTED',
        retryable: false,
        orderId,
      }, { status: 502 });
    }

    const { error: saveError } = await admin
      .from('payments')
      .update({ access_code: initialized.access_code, updated_at: new Date().toISOString() })
      .eq('id', payment.id)
      .eq('status', 'pending');
    if (saveError) throw new Error(`Paystack initialized but the payment record could not be saved: ${saveError.message}`);

    return NextResponse.json({
      success: true,
      orderId,
      reference: payment.reference,
      authorization_url: initialized.authorization_url,
    });
  } catch (error) {
    const authResponse = roleErrorResponse(error);
    if (authResponse) return authResponse;
    logPaymentFailure('PAYMENT_INITIALIZATION_FAILED');
    return NextResponse.json({
      error: "We couldn't start checkout. Please contact support if this continues.",
      code: 'PAYMENT_INITIALIZATION_FAILED',
      retryable: false,
      ...(orderId ? { orderId } : {}),
    }, { status: 500 });
  }
}
