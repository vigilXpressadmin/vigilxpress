import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { OGUN_TOWNS } from '@/lib/merchant/constants';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const hourSchema = z.object({
  day_of_week: z.number().int().min(0).max(6),
  opens_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  closes_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).nullable().optional(),
  is_closed: z.boolean().default(false),
});

const onboardingSchema = z.object({
  business_name: z.string().trim().min(2, 'Enter your business name.').max(120),
  category: z.string().trim().min(2, 'Choose a category.').max(60),
  town: z.enum(OGUN_TOWNS, { message: 'Choose a supported Ogun State town.' }),
  address: z.string().trim().min(5, 'Enter your full address.').max(300),
  phone: z.string().trim().min(7, 'Enter a valid phone number.').max(24),
  whatsapp_number: z.string().trim().min(7, 'Enter a valid WhatsApp number.').max(24),
  hours: z.array(hourSchema).length(7),
  bank_name: z.string().trim().min(2, 'Choose your bank.').max(120),
  bank_code: z.string().trim().max(20).optional().default(''),
  account_number: z.string().trim().regex(/^[0-9]{10}$/, 'Account number must be 10 digits.'),
  account_name: z.string().trim().min(2, 'Enter the account name.').max(160),
});

export async function GET() {
  try {
    const { supabase, user, roles } = await requireRole('customer');
    const isStaffOnly = roles.includes('merchant_staff') && !roles.includes('merchant') && !roles.includes('admin');

    const { data: merchant } = await supabase
      .from('merchants')
      .select('id, business_name, approval_status, category, town, address, phone, whatsapp_number, rejection_reason')
      .eq('owner_id', user.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    let hours: unknown[] = [];
    let bankAccount: unknown = null;
    if (merchant?.id) {
      const [hoursRes, bankRes] = await Promise.all([
        supabase
          .from('merchant_hours')
          .select('day_of_week, opens_at, closes_at, is_closed')
          .eq('merchant_id', merchant.id)
          .order('day_of_week', { ascending: true }),
        isStaffOnly
          ? Promise.resolve({ data: null })
          : supabase
              .from('merchant_bank_accounts')
              .select('bank_name, bank_code, account_number, account_name')
              .eq('merchant_id', merchant.id)
              .maybeSingle(),
      ]);
      hours = hoursRes.data || [];
      bankAccount = bankRes.data || null;
    }

    return NextResponse.json({
      merchant: merchant || null,
      hours,
      bankAccount: isStaffOnly ? null : bankAccount,
      isStaffOnly,
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Onboarding GET error:', error);
    return NextResponse.json({ error: 'Could not load your application right now.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { supabase, roles } = await requireRole('customer');
    if (roles.includes('merchant_staff') && !roles.includes('merchant') && !roles.includes('admin')) {
      return NextResponse.json(
        { error: 'Only a business owner can submit merchant onboarding and bank details.' },
        { status: 403 }
      );
    }

    let payload: z.infer<typeof onboardingSchema>;
    try {
      payload = onboardingSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: error.issues[0]?.message || 'Please check your store details.', details: error.issues },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('submit_merchant_onboarding', {
      p_business_name: payload.business_name,
      p_category: payload.category,
      p_town: payload.town,
      p_address: payload.address,
      p_phone: payload.phone,
      p_whatsapp_number: payload.whatsapp_number,
      p_hours: payload.hours,
      p_bank_name: payload.bank_name,
      p_bank_code: payload.bank_code || null,
      p_account_number: payload.account_number,
      p_account_name: payload.account_name,
    });

    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message || 'Could not submit application.' }, { status });
    }

    return NextResponse.json({ ok: true, result: data }, { status: 201 });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Onboarding POST error:', error);
    return NextResponse.json({ error: 'Could not save your application. Please try again.' }, { status: 500 });
  }
}
