import { getSupabaseAdmin, json } from '../_shared/supabase.ts';
import { paystackVerify, verifyPaystackSignature } from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const raw = await req.text();
  const signature = req.headers.get('x-paystack-signature');
  if (!(await verifyPaystackSignature(raw, signature))) return json({ error: 'Invalid signature' }, 401);
  try {
    const event = JSON.parse(raw);
    if (event.event !== 'charge.success' || event.data?.status !== 'success') return json({ received: true });
    const reference = event.data.reference;
    if (typeof reference !== 'string' || reference.length === 0) return json({ error: 'Missing payment reference' }, 400);
    const supabase = getSupabaseAdmin();
    const { data: payment, error: paymentError } = await supabase
      .from('payments')
      .select('reference, amount_kobo, currency')
      .eq('reference', reference)
      .maybeSingle();
    if (paymentError) throw paymentError;
    if (!payment) throw new Error('Signed Paystack event refers to an unknown payment');
    const verified = await paystackVerify(reference);
    if (verified.status !== 'success' || verified.reference !== payment.reference ||
        verified.amount !== payment.amount_kobo || verified.currency !== payment.currency) {
      return json({ error: 'Verified payment does not match the stored payment' }, 409);
    }
    const { error } = await supabase.rpc('mark_payment_success', {
      p_reference: payment.reference,
      p_amount_kobo: verified.amount,
      p_currency: verified.currency,
      p_provider_event_id: String(event.id ?? `edge-webhook:${reference}`),
      p_payload: event,
    });
    if (error) throw error;
    return json({ received: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Webhook processing failed' }, 500);
  }
});
