import { NextResponse } from 'next/server';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

type JsonObject = Record<string, unknown> | null;

function getAddressPart(address: JsonObject, key: string) {
  const value = address?.[key];
  return typeof value === 'string' ? value : '';
}

export async function GET() {
  try {
    const { supabase, user } = await requireRole('rider');
    const { data: rider, error: riderError } = await supabase
      .from('riders')
      .select('id, is_online, approval_status')
      .eq('user_id', user.id)
      .single();
    if (riderError) throw riderError;

    const { data: assignments, error: assignmentsError } = await supabase
      .from('delivery_assignments')
      .select('id, delivery_job_id, status, offered_at')
      .eq('rider_id', rider.id)
      .in('status', ['offered', 'accepted'])
      .order('offered_at', { ascending: false });
    if (assignmentsError) throw assignmentsError;

    const jobs = await Promise.all((assignments || []).map(async (assignment) => {
      const { data: job, error: jobError } = await supabase
        .from('delivery_jobs')
        .select('id, order_group_id, status, delivery_zone_id, delivery_fee_kobo')
        .eq('id', assignment.delivery_job_id)
        .maybeSingle();
      if (jobError) throw jobError;
      if (!job) return null;

      if (assignment.status === 'offered') {
        const { data: summary, error: summaryError } = await supabase.rpc('rider_get_delivery_offer_summary', {
          p_delivery_job_id: job.id,
        });
        if (summaryError) throw summaryError;
        return {
          assignmentId: assignment.id,
          jobId: job.id,
          orderGroupId: job.order_group_id,
          assignmentStatus: assignment.status,
          offeredAt: assignment.offered_at,
          jobStatus: job.status,
          feeKobo: summary.feeKobo,
          distance: summary.distance,
          pickup: { name: summary.pickupName, area: summary.pickupArea, address: null, phone: null, whatsapp: null },
          dropoff: { area: summary.dropoffArea, address: null },
          customer: null,
          merchants: [],
          orderIds: [],
          orderStatuses: [],
        };
      }

      const [{ data: group, error: groupError }, { data: orders, error: ordersError }, { data: zone, error: zoneError }] = await Promise.all([
        supabase
          .from('order_groups')
          .select('id, customer_id, delivery_address, created_at')
          .eq('id', job.order_group_id)
          .maybeSingle(),
        supabase
          .from('orders')
          .select('id, merchant_id, status')
          .eq('order_group_id', job.order_group_id),
        job.delivery_zone_id
          ? supabase.from('delivery_zones').select('distance_band').eq('id', job.delivery_zone_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (groupError || ordersError || zoneError) throw groupError || ordersError || zoneError;

      const merchantId = orders?.[0]?.merchant_id;
      const [{ data: merchant, error: merchantError }, { data: contacts, error: contactsError }] = await Promise.all([
        merchantId
          ? supabase
              .from('merchants')
              .select('business_name, town, address, phone, whatsapp_number')
              .eq('id', merchantId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase.rpc('rider_get_delivery_contacts', { p_delivery_job_id: job.id }),
      ]);
      if (merchantError || contactsError) throw merchantError || contactsError;

      const address = (group?.delivery_address || null) as JsonObject;
      return {
        assignmentId: assignment.id,
        jobId: job.id,
        orderGroupId: job.order_group_id,
        assignmentStatus: assignment.status,
        offeredAt: assignment.offered_at,
        jobStatus: job.status,
        feeKobo: job.delivery_fee_kobo,
        distance: zone?.distance_band || 'Distance not listed',
        pickup: {
          name: merchant?.business_name || 'Merchant',
          area: merchant?.town || merchant?.address || 'Pickup area not listed',
          address: merchant?.address || null,
          phone: merchant?.phone || null,
          whatsapp: merchant?.whatsapp_number || null,
        },
        dropoff: {
          area: [getAddressPart(address, 'area'), getAddressPart(address, 'city')].filter(Boolean).join(', ') || 'Delivery area not listed',
          address: getAddressPart(address, 'line1') || null,
        },
        customer: contacts.customer,
        merchants: contacts.merchants,
        orderIds: (orders || []).map((order) => order.id),
        orderStatuses: (orders || []).map((order) => order.status),
      };
    }));

    return NextResponse.json({
      riderId: rider.id,
      userId: user.id,
      isOnline: rider.is_online,
      jobs: jobs.filter(Boolean),
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Rider jobs GET error:', error);
    return NextResponse.json({ error: 'Could not load delivery jobs.' }, { status: 500 });
  }
}
