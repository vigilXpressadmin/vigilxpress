import { NextResponse } from 'next/server';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

export async function GET() {
  try {
    const { supabase } = await requireRole('admin');
    const { data, error } = await supabase
      .from('partner_applications')
      .select('id, user_id, ref_code, type, status, full_name, phone, email, community, details, created_at')
      .in('type', ['rider', 'merchant'])
      .in('status', ['pending', 'contacted'])
      .order('created_at', { ascending: true });
    if (error) throw error;
    return NextResponse.json({ applications: data || [] });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin partner applications GET error:', error);
    return NextResponse.json({ error: 'Could not load partner applications.' }, { status: 500 });
  }
}
