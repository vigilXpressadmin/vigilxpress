import { NextResponse } from 'next/server';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';
import { isOrderNeedsAttention } from '@/lib/merchant/order-rules';

type OrderRow = {
  id: string;
  order_group_id: string;
  merchant_id: string;
  status: string;
  subtotal_kobo: number;
  needs_attention: boolean;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
  is_demo: boolean;
};

function todayStartInLagos() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return new Date(`${value('year')}-${value('month')}-${value('day')}T00:00:00+01:00`).toISOString();
}

function response(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export async function GET() {
  try {
    const { supabase } = await requireRole('admin');
    const allOrders: OrderRow[] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_group_id, merchant_id, status, subtotal_kobo, needs_attention, paid_at, created_at, updated_at, is_demo')
        .order('created_at', { ascending: false })
        .range(offset, offset + 499);
      if (error) throw error;
      allOrders.push(...((data || []) as OrderRow[]));
      if (!data || data.length < 500) break;
    }

    const orderGroupIds = [...new Set(allOrders.map((order) => order.order_group_id))];
    const merchantIds = [...new Set(allOrders.map((order) => order.merchant_id))];
    const [{ data: groups, error: groupsError }, { data: merchants, error: merchantsError }, { data: allRiders, error: ridersError }] = await Promise.all([
      orderGroupIds.length
        ? supabase.from('order_groups').select('id, customer_id, status, payable_kobo, delivery_fee_kobo, service_fee_kobo').in('id', orderGroupIds)
        : Promise.resolve({ data: [], error: null }),
      merchantIds.length
        ? supabase.from('merchants').select('id, business_name, is_demo').in('id', merchantIds)
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from('riders')
        .select('id, user_id, is_online, last_seen_at, approval_status, service_area_id')
        .eq('approval_status', 'approved')
        .order('last_seen_at', { ascending: false, nullsFirst: false }),
    ]);
    if (groupsError || merchantsError || ridersError) throw groupsError || merchantsError || ridersError;

    const merchantRows = merchants || [];
    const merchantById = new Map(merchantRows.map((merchant) => [merchant.id, merchant]));
    const demoGroupIds = new Set(allOrders
      .filter((order) => order.is_demo || merchantById.get(order.merchant_id)?.is_demo === true)
      .map((order) => order.order_group_id));
    const orders = allOrders.filter((order) => (
      !order.is_demo && merchantById.get(order.merchant_id)?.is_demo !== true
    ));
    const includedGroupIds = [...new Set(orders.map((order) => order.order_group_id))];
    const groupRows = (groups || []).filter((group) => includedGroupIds.includes(group.id));
    const groupById = new Map(groupRows.map((group) => [group.id, group]));
    const customerIds = [...new Set(groupRows.map((group) => group.customer_id))];
    const riderIds = [...new Set((allRiders || []).map((rider) => rider.user_id))];
    const [{ data: customers, error: customersError }, { data: riderProfiles, error: riderProfilesError }, { data: jobs, error: jobsError }, { data: payments, error: paymentsError }] = await Promise.all([
      customerIds.length
        ? supabase.from('profiles').select('id, full_name').in('id', customerIds)
        : Promise.resolve({ data: [], error: null }),
      riderIds.length
        ? supabase.from('profiles').select('id, full_name').in('id', riderIds)
        : Promise.resolve({ data: [], error: null }),
      includedGroupIds.length
        ? supabase.from('delivery_jobs').select('id, order_group_id, status, created_at').in('order_group_id', includedGroupIds).order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      includedGroupIds.length
        ? supabase.from('payments').select('order_group_id, status, created_at').in('order_group_id', includedGroupIds).order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (customersError || riderProfilesError || jobsError || paymentsError) {
      throw customersError || riderProfilesError || jobsError || paymentsError;
    }

    const jobRows = jobs || [];
    const jobIds = [...new Set(jobRows.map((job) => job.id))];
    const { data: assignments, error: assignmentsError } = jobIds.length
      ? await supabase.from('delivery_assignments').select('delivery_job_id, rider_id, status').in('delivery_job_id', jobIds)
      : { data: [], error: null };
    if (assignmentsError) throw assignmentsError;

    const profileById = new Map((customers || []).map((profile) => [profile.id, profile]));
    const riderProfileById = new Map((riderProfiles || []).map((profile) => [profile.id, profile]));
    const riderById = new Map((allRiders || []).map((rider) => [rider.id, rider]));
    const latestJobByGroup = new Map<string, (typeof jobRows)[number]>();
    for (const job of jobRows) {
      if (!latestJobByGroup.has(job.order_group_id)) latestJobByGroup.set(job.order_group_id, job);
    }
    const paymentStatusByGroup = new Map<string, string>();
    for (const payment of payments || []) {
      if (!paymentStatusByGroup.has(payment.order_group_id)) paymentStatusByGroup.set(payment.order_group_id, payment.status);
    }

    const now = Date.now();
    const tableOrders = orders.map((order) => {
      const group = groupById.get(order.order_group_id);
      const job = latestJobByGroup.get(order.order_group_id);
      const acceptedAssignment = job
        ? assignments?.find((assignment) => assignment.delivery_job_id === job.id
          && ['accepted', 'completed'].includes(assignment.status))
        : null;
      const assignedRider = acceptedAssignment ? riderById.get(acceptedAssignment.rider_id) : null;
      const paymentStatus = group?.status === 'paid' || paymentStatusByGroup.get(order.order_group_id) === 'paid'
        ? 'paid'
        : paymentStatusByGroup.get(order.order_group_id) || 'not started';
      return {
        id: order.id,
        orderGroupId: order.order_group_id,
        customer: profileById.get(group?.customer_id || '')?.full_name || 'Customer',
        restaurant: merchantById.get(order.merchant_id)?.business_name || 'Restaurant',
        rider: assignedRider ? riderProfileById.get(assignedRider.user_id)?.full_name || 'Rider' : 'Not assigned',
        orderStatus: order.status,
        paymentStatus,
        amountKobo: order.subtotal_kobo,
        createdAt: order.created_at,
        needsAttention: isOrderNeedsAttention(order, now),
      };
    });

    const todayStart = todayStartInLagos();
    const paidGroups = groupRows.filter((group) => group.status === 'paid' && !demoGroupIds.has(group.id));
    const stats = {
      ordersToday: orders.filter((order) => order.created_at >= todayStart).length,
      paidRevenueKobo: paidGroups.reduce((sum, group) => sum + group.payable_kobo, 0),
      deliveryFeesKobo: paidGroups.reduce((sum, group) => sum + group.delivery_fee_kobo, 0),
      serviceFeesKobo: paidGroups.reduce((sum, group) => sum + group.service_fee_kobo, 0),
      ordersNeedingAttention: tableOrders.filter((order) => order.needsAttention).length,
    };

    return response({
      stats,
      orders: tableOrders,
      riders: (allRiders || []).filter((rider) => rider.is_online).map((rider) => ({
        id: rider.id,
        name: riderProfileById.get(rider.user_id)?.full_name || 'Rider',
        lastSeenAt: rider.last_seen_at,
      })),
    });
  } catch (error) {
    const authResponse = roleErrorResponse(error);
    if (authResponse) return response(await authResponse.json(), authResponse.status);
    console.error('Admin overview GET error:', error);
    return response({ error: 'Could not load admin overview.' }, 500);
  }
}
