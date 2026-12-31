import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const statusSchema = z.object({
  target: z.enum(['account', 'role']),
  role: z.enum(['customer', 'merchant', 'merchant_staff', 'rider', 'support', 'admin', 'super_admin']).optional(),
  status: z.enum(['active', 'suspended']),
  reason: z.string().trim().min(3).max(1000),
}).refine((value) => value.target !== 'role' || Boolean(value.role), {
  message: 'Choose a role to update.',
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { supabase } = await requireRole('admin');
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid account ID.' }, { status: 400 });
    }

    let payload: z.infer<typeof statusSchema>;
    try {
      payload = statusSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Choose an account status and provide a reason.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const result = payload.target === 'account'
      ? await supabase.rpc('admin_set_account_status', {
          p_target_user: id,
          p_status: payload.status,
          p_reason: payload.reason,
        })
      : await supabase.rpc('admin_set_role_status', {
          p_target_user: id,
          p_role: payload.role!,
          p_status: payload.status,
          p_reason: payload.reason,
        });
    if (result.error) {
      const status = result.error.code === '42501' ? 403 : result.error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: result.error.message || 'Could not update account status.' }, { status });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin account status PATCH error:', error);
    return NextResponse.json({ error: 'Could not update account status.' }, { status: 500 });
  }
}
