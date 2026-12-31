import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const locationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export async function POST(request: NextRequest) {
  try {
    const { supabase } = await requireRole('rider');
    let payload: z.infer<typeof locationSchema>;
    try {
      payload = locationSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Choose a valid location.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('update_rider_location', {
      p_latitude: payload.latitude,
      p_longitude: payload.longitude,
    });
    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message || 'Could not update your location.' }, { status });
    }
    return NextResponse.json({ updatedAt: data, accepted: Boolean(data) });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Rider location POST error:', error);
    return NextResponse.json({ error: 'Could not update your location.' }, { status: 500 });
  }
}
