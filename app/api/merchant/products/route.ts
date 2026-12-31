import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getMerchantContext } from '@/lib/merchant/server';
import { roleErrorResponse } from '@/lib/auth/require-role';
import { nairaToKobo } from '@/lib/merchant/order-rules';

const createProductSchema = z.object({
  name: z.string().trim().min(2, 'Enter a product name.').max(120),
  description: z.string().trim().max(500).optional().default(''),
  priceNaira: z.union([z.number(), z.string()]),
  categoryId: z.string().uuid().nullable().optional(),
  categoryName: z.string().trim().max(80).optional(),
  imagePath: z.string().trim().max(500).nullable().optional(),
  isAvailable: z.boolean().optional().default(true),
});

export async function GET() {
  try {
    const ctx = await getMerchantContext();
    if (!ctx.store) {
      return NextResponse.json({ categories: [], products: [], merchant: ctx.merchant, store: null, memberRole: ctx.memberRole });
    }

    const [categoriesRes, productsRes] = await Promise.all([
      ctx.supabase
        .from('categories')
        .select('id, name, slug')
        .order('name', { ascending: true }),
      ctx.supabase
        .from('products')
        .select('id, store_id, merchant_id, category_id, name, description, price_kobo, image_path, is_available, is_approved, is_demo, created_at, updated_at')
        .eq('store_id', ctx.store.id)
        .eq('merchant_id', ctx.merchant.id)
        .order('created_at', { ascending: false }),
    ]);

    if (productsRes.error) {
      throw new Error(productsRes.error.message);
    }

    return NextResponse.json({
      categories: categoriesRes.data || [],
      products: productsRes.data || [],
      merchant: ctx.merchant,
      store: ctx.store,
      memberRole: ctx.memberRole,
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Merchant products GET error:', error);
    return NextResponse.json({ error: 'Could not load your menu right now.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await getMerchantContext({ ownerOnly: true });
    if (!ctx.store) {
      return NextResponse.json({ error: 'Set up your store before adding menu items.' }, { status: 400 });
    }

    let body: z.infer<typeof createProductSchema>;
    try {
      body = createProductSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: error.issues[0]?.message || 'Check product details.' },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    let priceKobo: number;
    try {
      priceKobo = nairaToKobo(body.priceNaira);
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : 'Enter a valid price in naira.' },
        { status: 400 }
      );
    }

    if (body.imagePath && !body.imagePath.startsWith(`${ctx.merchant.id}/`)) {
      return NextResponse.json(
        { error: 'Product image path must belong to your store folder.' },
        { status: 403 }
      );
    }

    const { data, error } = await ctx.supabase
      .from('products')
      .insert({
        store_id: ctx.store.id,
        merchant_id: ctx.merchant.id,
        category_id: body.categoryId || null,
        name: body.name,
        description: body.description,
        price_kobo: priceKobo,
        image_path: body.imagePath || null,
        is_available: body.isAvailable,
      })
      .select('id, store_id, merchant_id, category_id, name, description, price_kobo, image_path, is_available, is_approved, is_demo, created_at, updated_at')
      .single();

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message || 'Could not add product.' }, { status });
    }

    return NextResponse.json({ ok: true, product: data }, { status: 201 });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Merchant products POST error:', error);
    return NextResponse.json({ error: 'Could not add product right now.' }, { status: 500 });
  }
}
