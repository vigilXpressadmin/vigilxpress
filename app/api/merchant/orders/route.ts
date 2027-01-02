import { NextResponse } from 'next/server';
import { getFirstName, getMerchantContext } from '@/lib/merchant/server';
import { roleErrorResponse } from '@/lib/auth/require-role';
import { createAdminClient } from '@/lib/supabase/admin';

interface OrderRow {
  id: string;
  order_group_id: string;
  merchant_id: string;
  store_id: string;
  status: string;
  subtotal_kobo: number;
  merchant_allocation_kobo: number;
  is_demo: boolean;
  paid_at: string | null;
  accepted_at: string | null;
  prep_time_minutes: number | null;
  rejected_reason: string | null;
  needs_attention: boolean;
  attention_flagged_at: string | null;
  created_at: string;
  updated_at: string;
}

export async function GET() {
  try {
    const ctx = await getMerchantContext();

    // 1. Fetch orders strictly through caller's authenticated Supabase client (RLS enforced)
    const { data: ordersData, error: ordersError } = await ctx.supabase
      .from('orders')
      .select(
        'id, order_group_id, merchant_id, store_id, status, subtotal_kobo, merchant_allocation_kobo, is_demo, paid_at, accepted_at, prep_time_minutes, rejected_reason, needs_attention, attention_flagged_at, created_at, updated_at'
      )
      .eq('merchant_id', ctx.merchant.id)
      .order('created_at', { ascending: false })
      .limit(100);

    if (ordersError) {
      throw new Error(`Unable to load orders: ${ordersError.message}`);
    }

    const orders = (ordersData || []) as OrderRow[];
    if (orders.length === 0) {
      return NextResponse.json({
        userId: ctx.user.id,
        orders: [],
        merchant: ctx.merchant,
        store: ctx.store,
        memberRole: ctx.memberRole,
      });
    }

    const orderIds = orders.map((o) => o.id);
    const groupIds = [...new Set(orders.map((o) => o.order_group_id))];

    // 2. Fetch order_items and order_groups via RLS-scoped caller client
    const [itemsRes, groupsRes] = await Promise.all([
      ctx.supabase
        .from('order_items')
        .select('id, order_id, product_id, name_snapshot, unit_price_kobo, quantity, total_kobo')
        .in('order_id', orderIds),
      ctx.supabase
        .from('order_groups')
        .select('id, customer_id, delivery_address, payable_kobo, status')
        .in('id', groupIds),
    ]);

    const itemsByOrder = new Map<string, Array<{
      id: string;
      product_id: string;
      name_snapshot: string;
      unit_price_kobo: number;
      quantity: number;
      total_kobo: number;
    }>>();

    for (const item of itemsRes.data || []) {
      const list = itemsByOrder.get(item.order_id) || [];
      list.push(item);
      itemsByOrder.set(item.order_id, list);
    }

    const groupById = new Map<string, {
      id: string;
      customer_id: string;
      delivery_address: { area?: string; city?: string } | null;
      payable_kobo: number;
      status: string;
    }>();
    const customerIds: string[] = [];

    for (const group of groupsRes.data || []) {
      groupById.set(group.id, group);
      if (group.customer_id) customerIds.push(group.customer_id);
    }

    // 3. Best-effort enrichment of customer FIRST NAME ONLY and assigned rider NAME + STATUS
    // (never leaks customer email, phone, full address line, or delivery PIN hash)
    const customerFirstNameMap = new Map<string, string>();
    const riderByGroupMap = new Map<string, { name: string; status: string }>();

    const hasAdminCreds = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    );

    if (hasAdminCreds) {
      try {
        const admin = createAdminClient();
        const uniqueCustomerIds = [...new Set(customerIds)];
        if (uniqueCustomerIds.length > 0) {
          const { data: customerProfiles } = await admin
            .from('profiles')
            .select('id, full_name')
            .in('id', uniqueCustomerIds);
          for (const profile of (customerProfiles || []) as Array<{ id: string; full_name: string | null }>) {
            customerFirstNameMap.set(profile.id, getFirstName(profile.full_name));
          }
        }

        const { data: jobs } = await admin
          .from('delivery_jobs')
          .select('id, order_group_id, status')
          .in('order_group_id', groupIds);

        const jobList = (jobs || []) as Array<{ id: string; order_group_id: string; status: string }>;
        if (jobList.length > 0) {
          const jobIds = jobList.map((j) => j.id);
          const { data: assignments } = await admin
            .from('delivery_assignments')
            .select('delivery_job_id, rider_id, status')
            .in('delivery_job_id', jobIds)
            .in('status', ['accepted', 'completed']);

          const assignmentList = (assignments || []) as Array<{
            delivery_job_id: string;
            rider_id: string;
            status: string;
          }>;
          const riderIds = [...new Set(assignmentList.map((a) => a.rider_id))];
          const riderUserMap = new Map<string, string>();
          if (riderIds.length > 0) {
            const { data: riders } = await admin
              .from('riders')
              .select('id, user_id')
              .in('id', riderIds);
            const riderRows = (riders || []) as Array<{ id: string; user_id: string }>;
            const riderUserIds = [...new Set(riderRows.map((r) => r.user_id))];
            const riderNameByUserId = new Map<string, string>();
            if (riderUserIds.length > 0) {
              const { data: riderProfiles } = await admin
                .from('profiles')
                .select('id, full_name')
                .in('id', riderUserIds);
              for (const rp of (riderProfiles || []) as Array<{ id: string; full_name: string | null }>) {
                riderNameByUserId.set(rp.id, (rp.full_name || '').trim() || 'Rider');
              }
            }
            for (const r of riderRows) {
              riderUserMap.set(r.id, riderNameByUserId.get(r.user_id) || 'Rider');
            }
          }

          const jobById = new Map(jobList.map((j) => [j.id, j]));
          for (const a of assignmentList) {
            const job = jobById.get(a.delivery_job_id);
            if (!job) continue;
            riderByGroupMap.set(job.order_group_id, {
              name: riderUserMap.get(a.rider_id) || 'Assigned rider',
              status: job.status || a.status,
            });
          }
        }
      } catch (enrichError) {
        console.warn('Order enrichment skipped:', enrichError);
      }
    }

    const enriched = orders.map((order) => {
      const group = groupById.get(order.order_group_id);
      const addr = group?.delivery_address || {};
      return {
        ...order,
        items: itemsByOrder.get(order.id) || [],
        customer_first_name: group?.customer_id
          ? customerFirstNameMap.get(group.customer_id) || 'Customer'
          : 'Customer',
        delivery_area: addr.area || addr.city || 'Ogun State',
        delivery_city: addr.city || '',
        assigned_rider: riderByGroupMap.get(order.order_group_id) || null,
      };
    });

    return NextResponse.json({
      userId: ctx.user.id,
      orders: enriched,
      merchant: ctx.merchant,
      store: ctx.store,
      memberRole: ctx.memberRole,
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Merchant orders GET error:', error);
    return NextResponse.json(
      { error: 'Unable to load orders right now. Please try again.' },
      { status: 500 }
    );
  }
}
