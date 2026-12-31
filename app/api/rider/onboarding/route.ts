import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

const documentSchema = z.object({
  type: z.enum(['identity', 'licence', 'vehicle', 'photo']),
  path: z.string().min(1).max(512),
});

const onboardingSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(7).max(24),
  town: z.string().trim().min(2).max(120),
  plateNumber: z.string().trim().min(2).max(24),
  bankName: z.string().trim().min(2).max(120),
  bankCode: z.string().trim().max(32).nullable(),
  accountNumber: z.string().regex(/^\d{10}$/, 'Enter a 10-digit account number.'),
  accountName: z.string().trim().min(2).max(160),
  documents: z.array(documentSchema).length(4),
});

export async function GET() {
  try {
    const { supabase, user } = await requireRole('customer');
    const [{ data: rider, error: riderError }, { data: areas, error: areasError }, { data: role, error: roleError }] = await Promise.all([
      supabase
        .from('riders')
        .select('id, approval_status, is_online, plate_number, service_area_id')
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('service_areas')
        .select('id, city, state')
        .eq('is_active', true)
        .order('city'),
      supabase
        .from('user_roles')
        .select('status_reason')
        .eq('user_id', user.id)
        .eq('role', 'rider')
        .maybeSingle(),
    ]);
    if (riderError || areasError || roleError) throw riderError || areasError || roleError;

    let bank = null;
    let documents: Array<{ id: string; type: string; status: string }> = [];
    if (rider) {
      const [{ data: bankData, error: bankError }, { data: documentRows, error: documentsError }] = await Promise.all([
        supabase
          .from('rider_bank_accounts')
          .select('bank_name, bank_code, account_number, account_name')
          .eq('rider_id', rider.id)
          .maybeSingle(),
        supabase
          .from('rider_documents')
          .select('id, type, status')
          .eq('rider_id', rider.id)
          .order('created_at', { ascending: false }),
      ]);
      if (bankError || documentsError) throw bankError || documentsError;
      bank = bankData
        ? {
            bankName: bankData.bank_name,
            bankCode: bankData.bank_code,
            accountName: bankData.account_name,
            accountLast4: bankData.account_number.slice(-4),
          }
        : null;
      documents = documentRows || [];
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('full_name, phone')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError) throw profileError;

    return NextResponse.json({
      rider: rider || null,
      profile: profile || null,
      reviewReason: role?.status_reason || null,
      bank,
      documents,
      towns: areas || [],
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Rider onboarding GET error:', error);
    return NextResponse.json({ error: 'Could not load rider profile.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { supabase } = await requireRole('customer');
    let payload: z.infer<typeof onboardingSchema>;
    try {
      payload = onboardingSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: error.issues[0]?.message || 'Check your application details.' },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const types = payload.documents.map((document) => document.type);
    if (new Set(types).size !== 4) {
      return NextResponse.json({ error: 'Upload each required document once.' }, { status: 400 });
    }

    const { data, error } = await supabase.rpc('submit_rider_onboarding', {
      p_full_name: payload.fullName,
      p_phone: payload.phone,
      p_town: payload.town,
      p_plate_number: payload.plateNumber,
      p_bank_name: payload.bankName,
      p_bank_code: payload.bankCode,
      p_account_number: payload.accountNumber,
      p_account_name: payload.accountName,
      p_documents: payload.documents,
    });
    if (error) {
      const status = error.code === '42501' ? 403 : 400;
      return NextResponse.json({ error: error.message || 'Could not submit your application.' }, { status });
    }
    return NextResponse.json({ application: data });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Rider onboarding POST error:', error);
    return NextResponse.json({ error: 'Could not submit your application.' }, { status: 500 });
  }
}
