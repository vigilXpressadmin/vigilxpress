import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getMerchantContext } from '@/lib/merchant/server';
import { roleErrorResponse } from '@/lib/auth/require-role';
import { nairaToKobo } from '@/lib/merchant/order-rules';

const uuidSchema = z.string().uuid('Invalid product ID.');

const updateProductSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  priceNaira: z.union([z.number(), z.string()]).optional(),
  categoryId: z.string().uuid().nullable().optional(),
  imagePath: z.string().trim().max(500).nullable().optional(),
  isAvailable: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await getMerchantContext({ ownerOnly: true });
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid product ID.' }, { status: 400 });
    }

    let body: z.infer<typeof updateProductSchema>;
    try {
      body = updateProductSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Check product details.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.description !== undefined) patch.description = body.description;
    if (body.categoryId !== undefined) patch.category_id = body.categoryId;
    if (body.isAvailable !== undefined) patch.is_available = body.isAvailable;
    if (body.priceNaira !== undefined) {
      try {
        patch.price_kobo = nairaToKobo(body.priceNaira);
      } catch (e) {
        return NextResponse.json(
          { error: e instanceof Error ? e.message : 'Enter a valid price in naira.' },
          { status: 400 }
        );
      }
    }
    if (body.imagePath !== undefined) {
      if (body.imagePath && !body.imagePath.startsWith(`${ctx.merchant.id}/`)) {
        return NextResponse.json(
          { error: 'Product image path must belong to your store folder.' },
          { status: 403 }
        );
      }
      patch.image_path = body.imagePath;
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: 'No changes provided.' }, { status: 400 });
    }

    // Existing order_items keep their own unit_price_kobo and name_snapshot — untouched by product updates!
    const { data, error } = await ctx.supabase
      .from('products')
      .update(patch)
      .eq('id', id)
      .eq('merchant_id', ctx.merchant.id)
      .select('id, store_id, merchant_id, category_id, name, description, price_kobo, image_path, is_available, is_approved, is_demo, created_at, updated_at')
      .maybeSingle();

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message || 'Could not update product.' }, { status });
    }
    if (!data) {
      return NextResponse.json({ error: 'Product not found for your store.' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, product: data });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Merchant product PATCH error:', error);
    return NextResponse.json({ error: 'Could not update product right now.' }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await getMerchantContext({ ownerOnly: true });
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid product ID.' }, { status: 400 });
    }

    const { error } = await ctx.supabase
      .from('products')
      .delete()
      .eq('id', id)
      .eq('merchant_id', ctx.merchant.id);

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message || 'Could not delete product.' }, { status });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Merchant product DELETE error:', error);
    return NextResponse.json({ error: 'Could not delete product right now.' }, { status: 500 });
  }
}
