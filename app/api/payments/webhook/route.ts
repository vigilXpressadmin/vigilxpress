import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getPaystackRequestedAmount,
  getVerifiedPaymentMismatch,
  verifyPaystackWebhookSignature,
} from '@/lib/payments/payment-security.mjs';
import type { Json } from '@/types/supabase';

const webhookSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  event: z.string(),
  data: z.object({
    id: z.union([z.string(), z.number()]).optional(),
    reference: z.string().min(1),
    status: z.string().optional(),
    amount: z.number().int().nonnegative().optional(),
    requested_amount: z.number().int().nonnegative().nullable().optional(),
    currency: z.string().optional(),
  }).passthrough(),
}).passthrough();

type PaystackVerification = {
  status: string;
  reference: string;
  amount: number;
  requested_amount?: number | null;
  currency: string;
};

type FailureDetails = {
  httpStatus?: number;
  paystackStatus?: string;
};

function logWebhookFailure(reason: string, details?: FailureDetails) {
  console.error(`[payments/webhook] ${reason}`, details || {});
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-paystack-signature');
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    logWebhookFailure('PAYSTACK_SECRET_MISSING');
    return NextResponse.json({ error: 'Payment webhook is not configured.' }, { status: 500 });
  }
  if (!verifyPaystackWebhookSignature(rawBody, signature, secret)) {
    logWebhookFailure('INVALID_SIGNATURE');
    return NextResponse.json({ error: 'Invalid Paystack signature.' }, { status: 401 });
  }

  let payload: z.infer<typeof webhookSchema>;
  try {
    payload = webhookSchema.parse(JSON.parse(rawBody));
  } catch {
    logWebhookFailure('INVALID_EVENT_PAYLOAD');
    return NextResponse.json({ error: 'Invalid Paystack event payload.' }, { status: 400 });
  }
  if (payload.event !== 'charge.success' || payload.data.status !== 'success') {
    return NextResponse.json({ received: true });
  }

  try {
    const admin = createAdminClient();
    const { data: payment, error: paymentError } = await admin
      .from('payments')
      .select('id, reference, amount_kobo, currency, status, order_group_id')
      .eq('reference', payload.data.reference)
      .maybeSingle();
    if (paymentError) {
      logWebhookFailure('PAYMENT_LOOKUP_FAILED');
      return NextResponse.json({ error: 'Unable to load the payment record.' }, { status: 500 });
    }
    if (!payment) {
      logWebhookFailure('PAYMENT_NOT_FOUND');
      return NextResponse.json({ error: 'Payment reference was not found.' }, { status: 500 });
    }

    let verificationResponse: Response;
    try {
      verificationResponse = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.reference)}`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(12_000),
        }
      );
    } catch {
      logWebhookFailure('PAYSTACK_VERIFY_UNREACHABLE');
      return NextResponse.json({ error: 'Paystack verification is temporarily unavailable.' }, { status: 502 });
    }

    let verificationBody: { status: boolean; data?: PaystackVerification };
    try {
      verificationBody = await verificationResponse.json() as typeof verificationBody;
    } catch {
      logWebhookFailure('PAYSTACK_VERIFY_INVALID_RESPONSE', { httpStatus: verificationResponse.status });
      return NextResponse.json({ error: 'Paystack returned an invalid verification response.' }, { status: 502 });
    }
    if (!verificationResponse.ok || !verificationBody.status || !verificationBody.data) {
      logWebhookFailure('PAYSTACK_VERIFY_REJECTED', {
        httpStatus: verificationResponse.status,
        paystackStatus: verificationBody.status ? 'accepted' : 'rejected',
      });
      return NextResponse.json({ error: 'Paystack could not verify this payment yet.' }, { status: 502 });
    }

    const mismatch = getVerifiedPaymentMismatch(payment, verificationBody.data);
    if (mismatch) {
      logWebhookFailure(`PAYMENT_MISMATCH_${mismatch}`);
      return NextResponse.json({ error: 'Verified payment does not match the stored payment.' }, { status: 409 });
    }

    const providerEventId = String(payload.id ?? payload.data.id ?? `charge.success:${payment.reference}`);
    const { error: successError } = await admin.rpc('mark_payment_success', {
      p_reference: payment.reference,
      p_amount_kobo: getPaystackRequestedAmount(verificationBody.data),
      p_currency: verificationBody.data.currency,
      p_provider_event_id: providerEventId,
      p_payload: JSON.parse(rawBody) as Json,
    });
    if (successError) {
      logWebhookFailure('MARK_PAYMENT_SUCCESS_FAILED');
      return NextResponse.json({ error: 'Verified payment could not be recorded.' }, { status: 500 });
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logWebhookFailure(error instanceof Error ? 'WEBHOOK_PROCESSING_FAILED' : 'WEBHOOK_UNKNOWN_FAILURE');
    return NextResponse.json({ error: 'Webhook processing failed.' }, { status: 500 });
  }
}
