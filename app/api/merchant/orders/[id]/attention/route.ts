import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getMerchantContext } from '@/lib/merchant/server';
import { roleErrorResponse } from '@/lib/auth/require-role';

const uuidSchema = z.string().uuid('Invalid order ID.');

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await getMerchantContext();
    const { id } = await context.params;
    const idCheck = uuidSchema.safeParse(id);
    if (!idCheck.success) {
      return NextResponse.json({ error: 'Invalid order ID.' }, { status: 400 });
    }

    const { data, error } = await ctx.supabase.rpc('flag_order_needs_attention', {
      p_order_id: id,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json({ ok: true, order: data });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Order attention flag error:', error);
    return NextResponse.json({ error: 'Unable to flag order.' }, { status: 500 });
  }
}
