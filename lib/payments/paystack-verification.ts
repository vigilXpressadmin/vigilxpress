import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getPaystackRequestedAmount,
  matchesPaymentDetails,
} from '@/lib/payments/payment-security.mjs';

type PaystackVerification = {
  status: string;
  reference: string;
  amount: number;
  requested_amount?: number | null;
  currency: string;
  paid_at?: string;
};

export class PaymentVerificationError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'PaymentVerificationError';
  }
}

export async function verifyStoredPayment(
  reference: string,
  customerId: string,
  expectedOrderId?: string
) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    throw new PaymentVerificationError('Payment verification is not configured.', 500);
  }

  const admin = createAdminClient();
  const { data: payment, error: paymentError } = await admin
    .from('payments')
    .select('id, reference, amount_kobo, currency, status, order_group_id')
    .eq('reference', reference)
    .maybeSingle();
  if (paymentError) throw new Error(`Unable to load payment record: ${paymentError.message}`);
  if (!payment) throw new PaymentVerificationError('Payment reference was not found.', 404);

  const { data: group, error: groupError } = await admin
    .from('order_groups')
    .select('id, customer_id')
    .eq('id', payment.order_group_id)
    .maybeSingle();
  if (groupError) throw new Error(`Unable to load order owner: ${groupError.message}`);
  if (
    !group
    || group.customer_id !== customerId
    || (expectedOrderId && group.id !== expectedOrderId)
  ) {
    throw new PaymentVerificationError('Payment reference was not found.', 404);
  }
  if (!['initialized', 'pending', 'paid'].includes(payment.status)) {
    throw new PaymentVerificationError('This payment is no longer in a verifiable state.', 409);
  }

  const gatewayResponse = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.reference)}`,
    {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(12_000),
    }
  );
  let gatewayBody: { status: boolean; message?: string; data?: PaystackVerification };
  try {
    gatewayBody = await gatewayResponse.json() as typeof gatewayBody;
  } catch {
    throw new PaymentVerificationError('Paystack returned an invalid verification response.', 502);
  }
  if (!gatewayResponse.ok || !gatewayBody.status || !gatewayBody.data) {
    throw new PaymentVerificationError(gatewayBody.message || 'Paystack verification failed.', 502);
  }
  if (!matchesPaymentDetails(payment, gatewayBody.data)) {
    throw new PaymentVerificationError(
      'Paystack reference, amount, or currency does not match the stored payment.',
      409,
      'PAYMENT_MISMATCH'
    );
  }

  if (gatewayBody.data.status !== 'success') {
    if (payment.status === 'paid') {
      throw new PaymentVerificationError('Paystack status does not match the stored payment.', 409, 'PAYMENT_MISMATCH');
    }
    const status: 'failed' | 'pending' = ['failed', 'abandoned'].includes(gatewayBody.data.status)
      ? 'failed'
      : 'pending';
    if (status === 'failed') {
      const { error: updateError } = await admin
        .from('payments')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('id', payment.id)
        .in('status', ['initialized', 'pending']);
      if (updateError) throw new Error(`Failed payment status could not be saved: ${updateError.message}`);
    }
    return {
      success: true as const,
      status,
      orderId: payment.order_group_id,
      reference: payment.reference,
      amountKobo: getPaystackRequestedAmount(gatewayBody.data),
    };
  }

  const { error: successError } = await admin.rpc('mark_payment_success', {
    p_reference: payment.reference,
    p_amount_kobo: getPaystackRequestedAmount(gatewayBody.data),
    p_currency: gatewayBody.data.currency,
    p_provider_event_id: `verify:${payment.reference}`,
    p_payload: gatewayBody.data,
  });
  if (successError) throw new Error(`Verified payment could not be recorded: ${successError.message}`);

  const { data: pin, error: pinError } = await admin.rpc('customer_get_delivery_pin', {
    p_order_group_id: payment.order_group_id,
    p_customer_id: customerId,
  });
  if (pinError) throw new Error(`Payment was recorded but the customer PIN could not be issued: ${pinError.message}`);

  return {
    success: true as const,
    status: 'paid' as const,
    orderId: payment.order_group_id,
    reference: payment.reference,
    amountKobo: getPaystackRequestedAmount(gatewayBody.data),
    paidAt: gatewayBody.data.paid_at,
    deliveryPin: pin,
    message: 'Payment verified and recorded.',
  };
}
