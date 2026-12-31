import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const reviewSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().trim().min(3).max(1000),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { supabase } = await requireRole('admin');
    const { id } = await context.params;
    const parsedId = z.string().uuid().safeParse(id);
    if (!parsedId.success) return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 });

    let payload: z.infer<typeof reviewSchema>;
    try {
      payload = reviewSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Choose a decision and provide a review reason.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { error } = await supabase.rpc('admin_review_partner_application', {
      p_application_id: id,
      p_decision: payload.decision,
      p_reason: payload.reason,
    });
    if (error) {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message || 'Could not review this application.' }, { status });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin partner application review error:', error);
    return NextResponse.json({ error: 'Could not review this application.' }, { status: 500 });
  }
}
