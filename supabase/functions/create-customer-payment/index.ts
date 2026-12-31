import { getSupabaseAdmin, getUserFromAuthHeader, json } from '../_shared/supabase.ts';
import { paystackInitialize } from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await getUserFromAuthHeader(req);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const { orderGroupId } = await req.json();
    if (!orderGroupId) return json({ error: 'orderGroupId is required' }, 400);
    const supabase = getSupabaseAdmin();
    const { data: role, error: roleError } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .eq('role', 'customer')
      .maybeSingle();
    if (roleError) throw roleError;
    if (!role) return json({ error: 'Customer role is required' }, 403);
    const { data: allowed, error: rateLimitError } = await supabase.rpc('consume_api_rate_limit', {
      p_bucket: `payments:initialize:${user.id}`,
      p_limit: 5,
      p_window_seconds: 60,
    });
    if (rateLimitError) throw rateLimitError;
    if (!allowed) return json({ error: 'Too many payment attempts. Try again shortly.' }, 429);
    const { data: group, error: groupError } = await supabase
      .from('order_groups')
      .select('id, customer_id, status, payable_kobo, currency')
      .eq('id', orderGroupId)
      .eq('customer_id', user.id)
      .maybeSingle();
    if (groupError) throw groupError;
    if (!group) return json({ error: 'Order group not found' }, 404);
    if (group.status !== 'payment_pending') return json({ error: 'Order is not payable' }, 409);
    const reference = `VX-${crypto.randomUUID()}`;
    const email = user.email ?? `${user.id}@customers.vigilxpress.local`;
    const { data: payment, error: paymentError } = await supabase
      .from('payments')
      .insert({
        order_group_id: group.id,
        provider: 'paystack',
        method: 'paystack',
        reference,
        amount_kobo: group.payable_kobo,
        currency: group.currency,
        status: 'initialized',
        idempotency_key: `pay:${reference}`,
      })
      .select('id, reference')
      .single();
    if (paymentError) throw paymentError;

    let initialized;
    try {
      initialized = await paystackInitialize({
        email,
        amountKobo: group.payable_kobo,
        reference,
        callbackUrl: `${Deno.env.get('NEXT_PUBLIC_SITE_URL')}/orders/${group.id}`,
        metadata: { orderGroupId: group.id, customerId: user.id },
      });
    } catch (error) {
      const { error: updateError } = await supabase
        .from('payments')
        .update({ status: 'failed' })
        .eq('id', payment.id)
        .eq('status', 'initialized');
      if (updateError) throw new Error(`Paystack initialization failed and payment status could not be recorded: ${updateError.message}`);
      throw error;
    }

    const { error: updateError } = await supabase
      .from('payments')
      .update({ access_code: initialized.access_code, status: 'pending' })
      .eq('id', payment.id)
      .eq('status', 'initialized');
    if (updateError) throw new Error(`Paystack initialized but the payment record could not be saved: ${updateError.message}`);
    return json({ paymentId: payment.id, reference: payment.reference, accessCode: initialized.access_code });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unexpected error' }, 500);
  }
});
