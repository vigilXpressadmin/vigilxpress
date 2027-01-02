import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';
import { createAdminClient } from '@/lib/supabase/admin';

const uuidSchema = z.string().uuid();

function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { supabase, user } = await requireRole('customer');
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return json({ error: 'Invalid order.' }, 400);
    }

    const { data: group, error: groupError } = await supabase
      .from('order_groups')
      .select('id')
      .eq('id', id)
      .eq('customer_id', user.id)
      .maybeSingle();
    if (groupError) throw new Error(`Unable to verify order ownership: ${groupError.message}`);
    if (!group) return json({ error: 'Order not found.' }, 404);

    const admin = createAdminClient();
    const [{ data: activeOrders, error: ordersError }, { data: jobs, error: jobsError }] = await Promise.all([
      supabase
        .from('orders')
        .select('id')
        .eq('order_group_id', group.id)
        .in('status', ['rider_assigned', 'picked_up', 'in_transit'])
        .limit(1),
      admin
        .from('delivery_jobs')
        .select('id')
        .eq('order_group_id', group.id)
        .in('status', ['assigned', 'picked_up', 'in_transit'])
        .order('created_at', { ascending: false })
        .limit(1),
    ]);
    if (ordersError) throw new Error(`Unable to check active order status: ${ordersError.message}`);
    if (jobsError) throw new Error(`Unable to check active delivery status: ${jobsError.message}`);
    if (!activeOrders?.length || !jobs?.length) return json({ location: null });

    const { data: assignment, error: assignmentError } = await admin
      .from('delivery_assignments')
      .select('rider_id')
      .eq('delivery_job_id', jobs[0].id)
      .eq('status', 'accepted')
      .maybeSingle();
    if (assignmentError) throw new Error(`Unable to check accepted rider: ${assignmentError.message}`);
    if (!assignment) return json({ location: null });

    const { data: rider, error: riderError } = await admin
      .from('riders')
      .select('last_latitude, last_longitude, last_seen_at')
      .eq('id', assignment.rider_id)
      .maybeSingle();
    if (riderError) throw new Error(`Unable to read rider location: ${riderError.message}`);
    if (
      !rider
      || typeof rider.last_latitude !== 'number'
      || typeof rider.last_longitude !== 'number'
      || typeof rider.last_seen_at !== 'string'
      || !Number.isFinite(Date.parse(rider.last_seen_at))
    ) {
      return json({ location: null });
    }

    return json({
      location: {
        latitude: rider.last_latitude,
        longitude: rider.last_longitude,
        lastSeenAt: rider.last_seen_at,
      },
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Customer rider location lookup failed:', error);
    return json({ error: 'Unable to load rider location right now.' }, 500);
  }
}
