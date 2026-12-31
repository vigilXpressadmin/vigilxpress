import { NextResponse } from 'next/server';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

export async function GET() {
  try {
    const { supabase } = await requireRole('admin');
    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, created_at, account_status, account_status_reason')
      .order('created_at', { ascending: false })
      .limit(100);
    if (profilesError) throw profilesError;

    const ids = (profiles || []).map((profile) => profile.id);
    const rolesResult = ids.length
      ? await supabase
          .from('user_roles')
          .select('user_id, role, status, status_reason')
          .in('user_id', ids)
      : { data: [], error: null };
    if (rolesResult.error) throw rolesResult.error;

    const accounts = (profiles || []).map((profile) => ({
      ...profile,
      roles: (rolesResult.data || [])
        .filter((role) => role.user_id === profile.id)
        .map(({ role, status, status_reason }) => ({ role, status, reason: status_reason })),
    }));
    return NextResponse.json({ accounts });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin accounts GET error:', error);
    return NextResponse.json({ error: 'Could not load account directory.' }, { status: 500 });
  }
}
