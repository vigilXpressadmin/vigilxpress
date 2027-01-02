import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';
import { createAdminClient } from '@/lib/supabase/admin';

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
  }).passthrough()).min(1).max(100).optional(),
  orderGroupId: z.string().uuid().optional(),
  distanceBand: z.enum(['within_3km', '3_to_6km', 'town_to_town']).default('within_3km'),
});

type PaystackInitResponse = {
  status: boolean;
  message?: string;
  data?: {
    reference: string;
    access_code: string;
    authorization_url: string;
  };
};

type PaymentFailure = {
  code: string;
  message: string;
  status: number;
};

const emailSchema = z.string().email();

function maskEmail(email: string) {
  if (!email) return '(missing)';
  const separator = email.indexOf('@');
  if (separator <= 0) return `${email[0]}***`;
  return `${email[0]}***@${email[separator + 1] || '*'}***`;
}

function mapCheckoutRpcFailure(message: string): PaymentFailure {
  const normalized = message.toLowerCase();
  if (normalized.includes('you cannot place an order at your own store')) {
    return {
      code: 'OWN_STORE',
      message: "You can't order from your own store. Use a customer account.",
      status: 403,
    };
  }
  if (
    normalized.includes('one or more cart items are unavailable')
    || normalized.includes('cart has no eligible store items')
  ) {
    return {
      code: 'ITEM_UNAVAILABLE',
      message: 'One or more items in your cart are no longer available. Update your cart and try again.',
      status: 409,
    };
  }
  if (/store.{0,40}(closed|not open|not accepting orders)/.test(normalized)) {
    return {
      code: 'STORE_CLOSED',
      message: 'This store is currently closed. Please choose another store or try again when it reopens.',
      status: 409,
    };
  }
  if (
    normalized.includes('delivery fee')
    || normalized.includes('service fee')
    || normalized.includes('financial settings')
  ) {
    return {
      code: 'FEES_UNAVAILABLE',
      message: 'Delivery fees are currently unavailable. Please try again later.',
      status: 503,
    };
  }
  return {
    code: 'PAYMENT_INITIALIZATION_FAILED',
    message: "We couldn't start checkout. Please contact support if this continues.",
    status: 500,
  };
}

function logPaymentFailure(code: string) {
  console.error(`[payments/initialize] ${code}`);
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await requireRole('customer');
    const email = typeof user.email === 'string' ? user.email.trim() : '';
    console.info(`[payments/initialize] auth email for Paystack: ${maskEmail(email)}`);
    if (!emailSchema.safeParse(email).success) {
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
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
    if (!secret || !siteUrl) {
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

    let payment: {
      id: string;
      reference: string;
      amount_kobo: number;
      currency: string;
      status: string;
      access_code: string | null;
      order_group_id: string;
    } | null = null;
    let orderGroupId = input.orderGroupId;

    if (orderGroupId) {
      const { data: group, error: groupError } = await admin
        .from('order_groups')
        .select('id, customer_id, status')
        .eq('id', orderGroupId)
        .eq('customer_id', user.id)
        .maybeSingle();
      if (groupError) throw new Error(`Unable to load checkout order: ${groupError.message}`);
      if (!group || group.status !== 'payment_pending') {
        return NextResponse.json({ error: 'This order is not available for payment.' }, { status: 404 });
      }
      const { data: paymentRow, error: paymentError } = await admin
        .from('payments')
        .select('id, reference, amount_kobo, currency, status, access_code, order_group_id')
        .eq('order_group_id', group.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (paymentError) throw new Error(`Unable to load payment record: ${paymentError.message}`);
      payment = paymentRow;
      if (!payment || !['initialized', 'pending'].includes(payment.status)) {
        return NextResponse.json({ error: 'No payable payment attempt exists for this order.' }, { status: 409 });
      }
      if (payment.access_code) {
        return NextResponse.json({
          success: true,
          orderGroupId: group.id,
          accessCode: payment.access_code,
          reference: payment.reference,
          amountKobo: payment.amount_kobo,
        });
      }
    } else {
      if (!input.items) {
        return NextResponse.json({ error: 'Cart items are required.' }, { status: 400 });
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
      orderGroupId = created.order_group_id;
      payment = {
        id: created.payment_id,
        reference: created.reference,
        amount_kobo: created.amount_kobo,
        currency: created.currency,
        status: 'initialized',
        access_code: null,
        order_group_id: created.order_group_id,
      };
    }

    const callbackUrl = new URL('/account', siteUrl).toString();
    let paystackResponse: Response;
    try {
      paystackResponse = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          amount: payment.amount_kobo,
          reference: payment.reference,
          callback_url: callbackUrl,
          currency: payment.currency,
          metadata: { orderGroupId, customerId: user.id },
        }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      logPaymentFailure('PAYSTACK_UNREACHABLE');
      return NextResponse.json({
        error: "We couldn't connect to Paystack. Your order is saved; try initializing payment again.",
        code: 'PAYSTACK_UNREACHABLE',
        retryable: true,
        orderGroupId,
      }, { status: 502 });
    }

    let paystack: PaystackInitResponse;
    try {
      paystack = await paystackResponse.json() as PaystackInitResponse;
    } catch {
      paystack = { status: false };
    }
    if (!paystackResponse.ok || !paystack.status || !paystack.data?.access_code) {
      const { error: updateError } = await admin
        .from('payments')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('id', payment.id)
        .eq('status', 'initialized');
      if (updateError) throw new Error(`Paystack initialization failed and payment status could not be recorded: ${updateError.message}`);
      logPaymentFailure('PAYSTACK_REJECTED');
      return NextResponse.json({
        error: "Paystack couldn't accept the payment request. Please contact support if this continues.",
        code: 'PAYSTACK_REJECTED',
        retryable: false,
      }, { status: 502 });
    }

    const { error: saveError } = await admin
      .from('payments')
      .update({
        access_code: paystack.data.access_code,
        status: 'pending',
        updated_at: new Date().toISOString(),
      })
      .eq('id', payment.id)
      .in('status', ['initialized', 'pending']);
    if (saveError) throw new Error(`Paystack initialized but the payment record could not be saved: ${saveError.message}`);

    return NextResponse.json({
      success: true,
      orderGroupId,
      accessCode: paystack.data.access_code,
      reference: payment.reference,
      authorizationUrl: paystack.data.authorization_url,
      amountKobo: payment.amount_kobo,
    });
  } catch (error) {
    const authResponse = roleErrorResponse(error);
    if (authResponse) return authResponse;
    logPaymentFailure('PAYMENT_INITIALIZATION_FAILED');
    return NextResponse.json({
      error: "We couldn't start checkout. Please contact support if this continues.",
      code: 'PAYMENT_INITIALIZATION_FAILED',
      retryable: false,
    }, { status: 500 });
  }
}
