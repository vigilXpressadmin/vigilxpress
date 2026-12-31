import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getMerchantContext } from '@/lib/merchant/server';
import { roleErrorResponse } from '@/lib/auth/require-role';

const hourSchema = z.object({
  day_of_week: z.number().int().min(0).max(6),
  opens_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  closes_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  is_closed: z.boolean().default(false),
});

const storePatchSchema = z.object({
  is_open: z.boolean().optional(),
  busy_mode: z.boolean().optional(),
  busy_extra_minutes: z.number().int().min(0).max(90).optional(),
  default_prep_minutes: z.number().int().min(5).max(90).optional(),
  address: z.string().trim().min(5).max(300).optional(),
  phone: z.string().trim().min(7).max(24).optional(),
  whatsapp_number: z.string().trim().min(7).max(24).optional(),
  hours: z.array(hourSchema).length(7).optional(),
  bankAccount: z
    .object({
      bank_name: z.string().trim().min(2).max(120),
      bank_code: z.string().trim().max(20).optional().default(''),
      account_number: z.string().trim().regex(/^[0-9]{10}$/, 'Account number must be 10 digits.'),
      account_name: z.string().trim().min(2).max(160),
    })
    .optional(),
});

export async function GET() {
  try {
    const ctx = await getMerchantContext();
    const isOwner = ctx.memberRole === 'owner';

    const [hoursRes, bankRes] = await Promise.all([
      ctx.supabase
        .from('merchant_hours')
        .select('day_of_week, opens_at, closes_at, is_closed')
        .eq('merchant_id', ctx.merchant.id)
        .order('day_of_week', { ascending: true }),
      // Strictly skip querying bank details for merchant_staff (also blocked by RLS!)
      isOwner
        ? ctx.supabase
            .from('merchant_bank_accounts')
            .select('bank_name, bank_code, account_number, account_name')
            .eq('merchant_id', ctx.merchant.id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    return NextResponse.json({
      merchant: ctx.merchant,
      store: ctx.store,
      hours: hoursRes.data || [],
      bankAccount: isOwner ? (bankRes.data || null) : null,
      memberRole: ctx.memberRole,
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Merchant store GET error:', error);
    return NextResponse.json({ error: 'Unable to load store settings.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    // Store settings & bank details edits require merchant_owner
    const ctx = await getMerchantContext({ ownerOnly: true });
    if (!ctx.store) {
      return NextResponse.json({ error: 'No store is linked to your account yet.' }, { status: 404 });
    }

    let body: z.infer<typeof storePatchSchema>;
    try {
      body = storePatchSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues[0]?.message || 'Check your store settings.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const storePatch: Record<string, unknown> = {};
    if (body.is_open !== undefined) storePatch.is_open = body.is_open;
    if (body.busy_mode !== undefined) storePatch.busy_mode = body.busy_mode;
    if (body.busy_extra_minutes !== undefined) storePatch.busy_extra_minutes = body.busy_extra_minutes;
    if (body.default_prep_minutes !== undefined) storePatch.default_prep_minutes = body.default_prep_minutes;
    if (body.address !== undefined) storePatch.address = body.address;
    if (body.phone !== undefined) storePatch.phone = body.phone;
    if (body.whatsapp_number !== undefined) storePatch.whatsapp_number = body.whatsapp_number;

    if (Object.keys(storePatch).length > 0) {
      const { error: storeError } = await ctx.supabase
        .from('stores')
        .update(storePatch)
        .eq('id', ctx.store.id)
        .eq('merchant_id', ctx.merchant.id);
      if (storeError) {
        const status = storeError.code === '42501' ? 403 : 400;
        return NextResponse.json({ error: storeError.message || 'Could not update store.' }, { status });
      }
    }

    const merchantPatch: Record<string, unknown> = {};
    if (body.address !== undefined) merchantPatch.address = body.address;
    if (body.phone !== undefined) merchantPatch.phone = body.phone;
    if (body.whatsapp_number !== undefined) merchantPatch.whatsapp_number = body.whatsapp_number;

    if (Object.keys(merchantPatch).length > 0) {
      const { error: merchantError } = await ctx.supabase
        .from('merchants')
        .update(merchantPatch)
        .eq('id', ctx.merchant.id);
      if (merchantError) {
        return NextResponse.json({ error: merchantError.message || 'Could not update store contact info.' }, { status: 400 });
      }
    }

    if (body.hours) {
      const rows = body.hours.map((h) => ({
        merchant_id: ctx.merchant.id,
        day_of_week: h.day_of_week,
        is_closed: h.is_closed,
        opens_at: h.is_closed ? null : (h.opens_at || '08:00'),
        closes_at: h.is_closed ? null : (h.closes_at || '21:00'),
      }));
      const { error: hoursError } = await ctx.supabase
        .from('merchant_hours')
        .upsert(rows, { onConflict: 'merchant_id,day_of_week' });
      if (hoursError) {
        return NextResponse.json({ error: hoursError.message || 'Could not save opening hours.' }, { status: 400 });
      }
    }

    if (body.bankAccount) {
      const { error: bankError } = await ctx.supabase
        .from('merchant_bank_accounts')
        .upsert(
          {
            merchant_id: ctx.merchant.id,
            bank_name: body.bankAccount.bank_name,
            bank_code: body.bankAccount.bank_code || null,
            account_number: body.bankAccount.account_number,
            account_name: body.bankAccount.account_name,
          },
          { onConflict: 'merchant_id' }
        );
      if (bankError) {
        return NextResponse.json({ error: bankError.message || 'Could not save bank details.' }, { status: 400 });
      }
    }

    const [updatedStoreRes, updatedHoursRes, updatedBankRes] = await Promise.all([
      ctx.supabase
        .from('stores')
        .select('id, merchant_id, slug, name, category, description, town, address, phone, whatsapp_number, is_open, is_approved, busy_mode, busy_extra_minutes, default_prep_minutes, is_demo')
        .eq('id', ctx.store.id)
        .single(),
      ctx.supabase
        .from('merchant_hours')
        .select('day_of_week, opens_at, closes_at, is_closed')
        .eq('merchant_id', ctx.merchant.id)
        .order('day_of_week', { ascending: true }),
      ctx.supabase
        .from('merchant_bank_accounts')
        .select('bank_name, bank_code, account_number, account_name')
        .eq('merchant_id', ctx.merchant.id)
        .maybeSingle(),
    ]);

    return NextResponse.json({
      ok: true,
      store: updatedStoreRes.data,
      hours: updatedHoursRes.data || [],
      bankAccount: updatedBankRes.data || null,
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Merchant store PATCH error:', error);
    return NextResponse.json({ error: 'Unable to save store settings right now.' }, { status: 500 });
  }
}
