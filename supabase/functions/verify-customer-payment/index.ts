import { getSupabaseAdmin, getUserFromAuthHeader, json } from '../_shared/supabase.ts';
import { paystackVerify } from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await getUserFromAuthHeader(req);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const { orderGroupId } = await req.json();
    const supabase = getSupabaseAdmin();
    if (typeof orderGroupId !== 'string') return json({ error: 'orderGroupId is required' }, 400);
    const { data: role, error: roleError } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .eq('role', 'customer')
      .maybeSingle();
    if (roleError) throw roleError;
    if (!role) return json({ error: 'Customer role is required' }, 403);
    const { data: allowed, error: rateLimitError } = await supabase.rpc('consume_api_rate_limit', {
      p_bucket: `payments:verify:${user.id}`,
      p_limit: 10,
      p_window_seconds: 60,
    });
    if (rateLimitError) throw rateLimitError;
    if (!allowed) return json({ error: 'Too many verification attempts. Try again shortly.' }, 429);
    const { data: group, error: groupError } = await supabase
      .from('order_groups')
      .select('id')
      .eq('id', orderGroupId)
      .eq('customer_id', user.id)
      .maybeSingle();
    if (groupError) throw groupError;
    if (!group) return json({ error: 'Order group not found' }, 404);
    const { data: payment, error: paymentError } = await supabase.from('payments').select('*').eq('order_group_id', group.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (paymentError) throw paymentError;
    if (!payment) return json({ status: 'not_initialized' });
    if (payment.status === 'paid') {
      const { data: pin, error: pinError } = await supabase.rpc('customer_get_delivery_pin', {
        p_order_group_id: group.id,
        p_customer_id: user.id,
      });
      if (pinError) throw pinError;
      return json({ status: 'paid', orderGroupId: group.id, deliveryPin: pin });
    }
    const verified = await paystackVerify(payment.reference);
    if (verified.status !== 'success' || verified.amount !== payment.amount_kobo || verified.currency !== payment.currency || verified.reference !== payment.reference) {
      return json({ status: 'failed', message: 'Payment verification mismatch' }, 409);
    }
    const { error } = await supabase.rpc('mark_payment_success', {
      p_reference: payment.reference,
      p_amount_kobo: verified.amount,
      p_currency: verified.currency,
      p_provider_event_id: `edge-verify:${payment.reference}`,
      p_payload: verified,
    });
    if (error) throw error;
    const { data: pin, error: pinError } = await supabase.rpc('customer_get_delivery_pin', {
      p_order_group_id: group.id,
      p_customer_id: user.id,
    });
    if (pinError) throw pinError;
    return json({ status: 'paid', orderGroupId: group.id, deliveryPin: pin });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unexpected error' }, 500);
  }
});
