import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse, RoleAuthorizationError } from '@/lib/auth/require-role';

const availabilitySchema = z.object({
  online: z.boolean(),
});

export async function GET() {
  try {
    const { supabase, user, roles } = await requireRole('customer');
    const [{ data: rider, error: riderError }, { data: application, error: applicationError }] = await Promise.all([
      supabase
        .from('riders')
        .select('approval_status, is_online')
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('partner_applications')
        .select('status')
        .eq('user_id', user.id)
        .eq('type', 'rider')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (riderError || applicationError) {
      throw new RoleAuthorizationError('Unable to load rider access status.', 500);
    }

    const roleActive = roles.includes('rider');
    return NextResponse.json({
      canGoOnline: roleActive && rider?.approval_status === 'approved',
      isOnline: rider?.is_online ?? false,
      approvalStatus: rider?.approval_status || application?.status || null,
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Rider availability GET error:', error);
    return NextResponse.json({ error: 'Could not load rider access status.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { supabase } = await requireRole('rider');
    let body: z.infer<typeof availabilitySchema>;
    try {
      body = availabilitySchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Choose a valid availability status.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('set_rider_availability', { p_is_online: body.online });
    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message || 'Could not update availability.' }, { status });
    }
    return NextResponse.json({ isOnline: data });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Rider availability POST error:', error);
    return NextResponse.json({ error: 'Could not update availability right now.' }, { status: 500 });
  }
}
