import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('picked_up') }),
  z.object({ action: z.literal('arriving') }),
  z.object({ action: z.literal('verify_pin'), pin: z.string().regex(/^\d{4}$/) }),
]);

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { supabase } = await requireRole('rider');
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid order.' }, { status: 400 });
    }

    let payload: z.infer<typeof actionSchema>;
    try {
      payload = actionSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Check your delivery update.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    if (payload.action === 'verify_pin') {
      const { data, error } = await supabase.rpc('verify_delivery_pin', {
        p_order_id: id,
        p_pin: payload.pin,
      });
      if (error) {
        const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
        return NextResponse.json({ error: error.message || 'Could not verify the delivery PIN.' }, { status });
      }
      return NextResponse.json({ result: data });
    }

    const { data, error } = await supabase.rpc('transition_order', {
      p_order_id: id,
      p_to_status: payload.action === 'picked_up' ? 'picked_up' : 'arriving',
      p_metadata: { source: 'rider_app' },
    });
    if (error) {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message || 'Could not update this delivery.' }, { status });
    }
    return NextResponse.json({ order: data });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Rider order action error:', error);
    return NextResponse.json({ error: 'Could not update this delivery.' }, { status: 500 });
  }
}
