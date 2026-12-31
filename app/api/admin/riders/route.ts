import { NextResponse } from 'next/server';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

export async function GET() {
  try {
    const { supabase } = await requireRole('admin');
    const { data: riders, error: ridersError } = await supabase
      .from('riders')
      .select('id, user_id, approval_status, is_online, last_seen_at, plate_number, service_area_id, created_at')
      .order('created_at', { ascending: false });
    if (ridersError) throw ridersError;

    const userIds = [...new Set((riders || []).map((rider) => rider.user_id))];
    const areaIds = [...new Set((riders || []).map((rider) => rider.service_area_id).filter(Boolean))] as string[];
    const [{ data: profiles, error: profilesError }, { data: areas, error: areasError }] = await Promise.all([
      userIds.length
        ? supabase.from('profiles').select('id, full_name, phone').in('id', userIds)
        : Promise.resolve({ data: [], error: null }),
      areaIds.length
        ? supabase.from('service_areas').select('id, city, state').in('id', areaIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (profilesError || areasError) throw profilesError || areasError;

    return NextResponse.json({
      riders: (riders || []).map((rider) => ({
        ...rider,
        profile: profiles?.find((profile) => profile.id === rider.user_id) || null,
        serviceArea: areas?.find((area) => area.id === rider.service_area_id) || null,
      })),
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin riders GET error:', error);
    return NextResponse.json({ error: 'Could not load riders.' }, { status: 500 });
  }
}
