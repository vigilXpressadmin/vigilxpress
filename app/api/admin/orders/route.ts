import { NextResponse, type NextRequest } from 'next/server';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

type GroupRow = { id: string; customer_id: string; delivery_address: Record<string, unknown> | null };
type MerchantRow = { id: string; business_name: string; town: string | null };
type ProfileRow = { id: string; full_name: string; phone: string | null };
type RiderRow = { id: string; user_id: string; approval_status: string; is_online: boolean; last_seen_at: string | null };

export async function GET(request: NextRequest) {
  try {
    const { supabase } = await requireRole('admin');
    const status = request.nextUrl.searchParams.get('status');
    const attentionOnly = request.nextUrl.searchParams.get('attention') === 'true';
    let orderQuery = supabase
      .from('orders')
      .select('id, order_group_id, merchant_id, status, subtotal_kobo, needs_attention, paid_at, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (status && status !== 'all') orderQuery = orderQuery.eq('status', status);
    if (attentionOnly) orderQuery = orderQuery.eq('needs_attention', true);
    const { data: orders, error: ordersError } = await orderQuery;
    if (ordersError) throw ordersError;

    const orderGroupIds = [...new Set((orders || []).map((order) => order.order_group_id))];
    const merchantIds = [...new Set((orders || []).map((order) => order.merchant_id))];
    const [{ data: groups, error: groupsError }, { data: merchants, error: merchantsError }, { data: events, error: eventsError }] = await Promise.all([
      orderGroupIds.length
        ? supabase.from('order_groups').select('id, customer_id, delivery_address').in('id', orderGroupIds)
        : Promise.resolve({ data: [], error: null }),
      merchantIds.length
        ? supabase.from('merchants').select('id, business_name, town').in('id', merchantIds)
        : Promise.resolve({ data: [], error: null }),
      (orders || []).length
        ? supabase.from('order_events').select('id, order_id, from_status, to_status, actor_id, metadata, created_at').in('order_id', (orders || []).map((order) => order.id)).order('created_at', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (groupsError || merchantsError || eventsError) throw groupsError || merchantsError || eventsError;

    const groupRows = (groups || []) as GroupRow[];
    const merchantRows = (merchants || []) as MerchantRow[];
    const eventRows = events || [];
    const customerIds = [...new Set(groupRows.map((group) => group.customer_id))];
    const [{ data: profiles, error: profilesError }, { data: jobs, error: jobsError }] = await Promise.all([
      customerIds.length
        ? supabase.from('profiles').select('id, full_name, phone').in('id', customerIds)
        : Promise.resolve({ data: [], error: null }),
      orderGroupIds.length
        ? supabase.from('delivery_jobs').select('id, order_group_id, status, delivery_fee_kobo, delivery_zone_id').in('order_group_id', orderGroupIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (profilesError || jobsError) throw profilesError || jobsError;

    const profileRows = (profiles || []) as ProfileRow[];
    const jobRows = jobs || [];
    const zoneIds = [...new Set(jobRows.map((job) => job.delivery_zone_id).filter(Boolean))] as string[];
    const { data: zones, error: zonesError } = zoneIds.length
      ? await supabase.from('delivery_zones').select('id, service_area_id, distance_band').in('id', zoneIds)
      : { data: [], error: null };
    if (zonesError) throw zonesError;

    const jobIds = jobRows.map((job) => job.id);
    const { data: assignments, error: assignmentsError } = jobIds.length
      ? await supabase.from('delivery_assignments').select('delivery_job_id, rider_id, status').in('delivery_job_id', jobIds)
      : { data: [], error: null };
    if (assignmentsError) throw assignmentsError;
    const riderIds = [...new Set((assignments || []).map((assignment) => assignment.rider_id))];
    const { data: riders, error: ridersError } = riderIds.length
      ? await supabase.from('riders').select('id, user_id, approval_status, is_online, last_seen_at').in('id', riderIds)
      : { data: [], error: null };
    if (ridersError) throw ridersError;
    const riderRows = (riders || []) as RiderRow[];
    const riderUserIds = [...new Set(riderRows.map((rider) => rider.user_id))];
    const { data: riderProfiles, error: riderProfilesError } = riderUserIds.length
      ? await supabase.from('profiles').select('id, full_name, phone').in('id', riderUserIds)
      : { data: [], error: null };
    if (riderProfilesError) throw riderProfilesError;

    const riderProfileRows = (riderProfiles || []) as ProfileRow[];
    const withRecord = <T extends { id: string }>(rows: readonly T[], id: string | null | undefined) =>
      rows?.find((row) => row.id === id) || null;
    const result = (orders || []).map((order) => {
      const group = withRecord(groupRows, order.order_group_id);
      const job = jobRows.find((entry) => entry.order_group_id === order.order_group_id) || null;
      const assignment = job ? assignments?.find((entry) => entry.delivery_job_id === job.id && entry.status === 'accepted') : null;
      const rider = withRecord(riderRows, assignment?.rider_id);
      return {
        ...order,
        merchant: withRecord(merchantRows, order.merchant_id),
        customer: withRecord(profileRows, group?.customer_id),
        deliveryAddress: group?.delivery_address || null,
        deliveryJob: job,
        deliveryZone: job ? zones?.find((zone) => zone.id === job.delivery_zone_id) || null : null,
        rider: rider ? {
          ...rider,
          profile: withRecord(riderProfileRows, rider.user_id),
        } : null,
        timeline: eventRows.filter((event) => event.order_id === order.id),
      };
    });

    return NextResponse.json({ orders: result });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin orders GET error:', error);
    return NextResponse.json({ error: 'Could not load orders.' }, { status: 500 });
  }
}
