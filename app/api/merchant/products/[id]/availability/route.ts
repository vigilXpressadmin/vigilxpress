import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getMerchantContext } from '@/lib/merchant/server';
import { roleErrorResponse } from '@/lib/auth/require-role';

const uuidSchema = z.string().uuid('Invalid product ID.');
const availabilitySchema = z.object({
  isAvailable: z.boolean(),
});

/**
 * Allowed for BOTH merchant_owner and active merchant_staff.
 * Calls set_product_availability RPC so staff can ONLY toggle sold-out status.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await getMerchantContext();
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid product ID.' }, { status: 400 });
    }

    let body: z.infer<typeof availabilitySchema>;
    try {
      body = availabilitySchema.parse(await request.json());
    } catch {
      return NextResponse.json({ error: 'Provide isAvailable (true or false).' }, { status: 400 });
    }

    const { data, error } = await ctx.supabase.rpc('set_product_availability', {
      p_product_id: id,
      p_is_available: body.isAvailable,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
      return NextResponse.json({ error: error.message || 'Could not update availability.' }, { status });
    }

    return NextResponse.json({ ok: true, product: data });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Product availability PATCH error:', error);
    return NextResponse.json({ error: 'Could not update availability right now.' }, { status: 500 });
  }
}
