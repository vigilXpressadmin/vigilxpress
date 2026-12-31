import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const assignmentSchema = z.object({
  orderId: z.string().uuid(),
  riderId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  try {
    const { supabase } = await requireRole('admin');
    let payload: z.infer<typeof assignmentSchema>;
    try {
      payload = assignmentSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Choose an order and rider.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('admin_assign_rider', {
      p_order_id: payload.orderId,
      p_rider_id: payload.riderId,
    });
    if (error) {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message || 'Could not assign this rider.' }, { status });
    }
    return NextResponse.json({ assignment: data });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin rider assignment POST error:', error);
    return NextResponse.json({ error: 'Could not assign this rider.' }, { status: 500 });
  }
}
