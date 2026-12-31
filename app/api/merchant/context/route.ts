import { NextResponse } from 'next/server';
import { getMerchantContext } from '@/lib/merchant/server';
import { roleErrorResponse, RoleAuthorizationError } from '@/lib/auth/require-role';

export async function GET() {
  try {
    const ctx = await getMerchantContext();
    return NextResponse.json({
      merchant: ctx.merchant,
      store: ctx.store,
      memberRole: ctx.memberRole,
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    if (error instanceof RoleAuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Merchant context error:', error);
    return NextResponse.json({ error: 'Unable to load store details right now.' }, { status: 500 });
  }
}
