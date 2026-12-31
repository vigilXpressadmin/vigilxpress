import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';
import { createAdminClient } from '@/lib/supabase/admin';
import { matchesVerifiedPayment } from '@/lib/payments/payment-security.mjs';

const requestSchema = z.object({
  reference: z.string().trim().min(1).max(120),
});

type PaystackVerification = {
  status: string;
  reference: string;
  amount: number;
  currency: string;
  paid_at?: string;
};

export async function POST(request: NextRequest) {
  try {
    const { user } = await requireRole('customer');
    let input: z.infer<typeof requestSchema>;
    try {
      input = requestSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: 'A valid payment reference is required.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
    }

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return NextResponse.json({ error: 'Payment verification is not configured.' }, { status: 500 });
    }
    const admin = createAdminClient();
    const { data: allowed, error: rateLimitError } = await admin.rpc('consume_api_rate_limit', {
      p_bucket: `payments:verify:${user.id}`,
      p_limit: 10,
      p_window_seconds: 60,
    });
    if (rateLimitError) throw new Error(`Unable to check payment rate limit: ${rateLimitError.message}`);
    if (allowed !== true) {
      return NextResponse.json({ error: 'Too many verification attempts. Try again shortly.' }, {
        status: 429,
        headers: { 'Retry-After': '60' },
      });
    }

    const { data: payment, error: paymentError } = await admin
      .from('payments')
      .select('id, reference, amount_kobo, currency, status, order_group_id')
      .eq('reference', input.reference)
      .maybeSingle();
    if (paymentError) throw new Error(`Unable to load payment record: ${paymentError.message}`);
    if (!payment) return NextResponse.json({ error: 'Payment reference was not found.' }, { status: 404 });

    const { data: group, error: groupError } = await admin
      .from('order_groups')
      .select('id, customer_id')
      .eq('id', payment.order_group_id)
      .maybeSingle();
    if (groupError) throw new Error(`Unable to load order owner: ${groupError.message}`);
    if (!group || group.customer_id !== user.id) {
      return NextResponse.json({ error: 'Payment reference was not found.' }, { status: 404 });
    }

    const gatewayResponse = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.reference)}`,
      {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(12_000),
      }
    );
    const gatewayBody = await gatewayResponse.json() as { status: boolean; message?: string; data?: PaystackVerification };
    if (!gatewayResponse.ok || !gatewayBody.status || !gatewayBody.data) {
      return NextResponse.json({ error: gatewayBody.message || 'Paystack verification failed.' }, { status: 502 });
    }
    if (!matchesVerifiedPayment(payment, gatewayBody.data)) {
      return NextResponse.json({
        error: 'Paystack status, reference, amount, or currency does not match the stored payment.',
      }, { status: 409 });
    }

    const { error: successError } = await admin.rpc('mark_payment_success', {
      p_reference: payment.reference,
      p_amount_kobo: gatewayBody.data.amount,
      p_currency: gatewayBody.data.currency,
      p_provider_event_id: `verify:${payment.reference}`,
      p_payload: gatewayBody.data,
    });
    if (successError) throw new Error(`Verified payment could not be recorded: ${successError.message}`);

    const { data: pin, error: pinError } = await admin.rpc('customer_get_delivery_pin', {
      p_order_group_id: payment.order_group_id,
      p_customer_id: user.id,
    });
    if (pinError) throw new Error(`Payment was recorded but the customer PIN could not be issued: ${pinError.message}`);

    return NextResponse.json({
      success: true,
      status: 'paid',
      orderGroupId: payment.order_group_id,
      reference: payment.reference,
      amountKobo: gatewayBody.data.amount,
      paidAt: gatewayBody.data.paid_at,
      deliveryPin: pin,
      message: 'Payment verified and recorded.',
    });
  } catch (error) {
    const authResponse = roleErrorResponse(error);
    if (authResponse) return authResponse;
    console.error('Payment verification failed:', error);
    const message = error instanceof Error ? error.message : 'Unexpected payment verification failure.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
