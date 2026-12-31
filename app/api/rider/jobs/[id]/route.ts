import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const actionSchema = z.object({ action: z.enum(['accept', 'decline']) });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { supabase } = await requireRole('rider');
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid delivery job.' }, { status: 400 });
    }

    let payload: z.infer<typeof actionSchema>;
    try {
      payload = actionSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Choose Accept or Decline.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { data, error } = payload.action === 'accept'
      ? await supabase.rpc('accept_delivery_offer', { p_delivery_job_id: id })
      : await supabase.rpc('decline_delivery_offer', { p_delivery_job_id: id });
    if (error) {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 409 : 400;
      return NextResponse.json({
        error: payload.action === 'accept' && error.code === 'P0002'
          ? error.message?.toLowerCase().includes('expired')
            ? 'This offer has expired. Stay online for another job.'
            : 'This job was taken by another rider.'
          : error.message || 'Could not update this delivery offer.',
      }, { status });
    }
    return NextResponse.json({ assignment: data });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Rider job action error:', error);
    return NextResponse.json({ error: 'Could not update this delivery offer.' }, { status: 500 });
  }
}
