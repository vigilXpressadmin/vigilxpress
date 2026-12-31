import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { matchesVerifiedPayment, verifyPaystackWebhookSignature } from '@/lib/payments/payment-security.mjs';
import type { Json } from '@/types/supabase';

const webhookSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  event: z.string(),
  data: z.object({
    id: z.union([z.string(), z.number()]).optional(),
    reference: z.string().min(1),
    status: z.string().optional(),
    amount: z.number().int().nonnegative().optional(),
    currency: z.string().optional(),
  }).passthrough(),
}).passthrough();

type PaystackVerification = {
  status: string;
  reference: string;
  amount: number;
  currency: string;
};

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-paystack-signature');
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    return NextResponse.json({ error: 'Payment webhook is not configured.' }, { status: 500 });
  }
  if (!verifyPaystackWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: 'Invalid Paystack signature.' }, { status: 401 });
  }

  let payload: z.infer<typeof webhookSchema>;
  try {
    payload = webhookSchema.parse(JSON.parse(rawBody));
  } catch {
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
    if (paymentError) throw new Error(`Unable to load webhook payment: ${paymentError.message}`);
    if (!payment) throw new Error('Signed Paystack event refers to an unknown payment.');

    const verificationResponse = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.reference)}`,
      {
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(12_000),
      }
    );
    const verificationBody = await verificationResponse.json() as {
      status: boolean;
      message?: string;
      data?: PaystackVerification;
    };
    if (!verificationResponse.ok || !verificationBody.status || !verificationBody.data) {
      throw new Error(verificationBody.message || 'Could not verify the signed event with Paystack.');
    }
    if (!matchesVerifiedPayment(payment, verificationBody.data)) {
      return NextResponse.json({ error: 'Verified payment does not match the stored amount or currency.' }, { status: 409 });
    }

    const providerEventId = String(payload.id ?? payload.data.id ?? `charge.success:${payment.reference}`);
    const { error: successError } = await admin.rpc('mark_payment_success', {
      p_reference: payment.reference,
      p_amount_kobo: verificationBody.data.amount,
      p_currency: verificationBody.data.currency,
      p_provider_event_id: providerEventId,
      p_payload: JSON.parse(rawBody) as Json,
    });
    if (successError) throw new Error(`Verified webhook could not be recorded: ${successError.message}`);

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Paystack webhook processing failed:', error);
    const message = error instanceof Error ? error.message : 'Unexpected webhook processing failure.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
