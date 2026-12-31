import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const transferSchema = z.object({
  reference: z.string().trim().min(3).max(160),
  note: z.string().trim().min(3).max(1000),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { supabase } = await requireRole('admin');
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid order ID.' }, { status: 400 });
    }

    let payload: z.infer<typeof transferSchema>;
    try {
      payload = transferSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Provide the transfer reference and note.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('admin_mark_paid_by_transfer', {
      p_order_id: id,
      p_reference: payload.reference,
      p_note: payload.note,
    });
    if (error) {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message || 'Could not mark this order paid.' }, { status });
    }
    return NextResponse.json({ paymentId: data });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin transfer payment POST error:', error);
    return NextResponse.json({ error: 'Could not mark this order paid.' }, { status: 500 });
  }
}
