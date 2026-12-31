import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const statusSchema = z.object({
  status: z.enum(['active', 'suspended']),
  reason: z.string().trim().min(3).max(1000),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { supabase } = await requireRole('admin');
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid rider ID.' }, { status: 400 });
    }

    let payload: z.infer<typeof statusSchema>;
    try {
      payload = statusSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Provide a status and reason.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { error } = await supabase.rpc('admin_set_rider_status', {
      p_rider_id: id,
      p_status: payload.status,
      p_reason: payload.reason,
    });
    if (error) {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message || 'Could not update rider status.' }, { status });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin rider status PATCH error:', error);
    return NextResponse.json({ error: 'Could not update rider status.' }, { status: 500 });
  }
}
