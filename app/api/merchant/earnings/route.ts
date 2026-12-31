import { NextResponse } from 'next/server';
import { getMerchantContext } from '@/lib/merchant/server';
import { roleErrorResponse } from '@/lib/auth/require-role';
import { computeEarningsSummary } from '@/lib/merchant/order-rules';

/**
 * STRICTLY owner-only via requireRole('merchant_owner') inside getMerchantContext({ ownerOnly: true }).
 * merchant_staff receives 403 Forbidden.
 * Computes today, week, and month sales, commission, and net payable from ledger_entries and delivered orders only.
 */
export async function GET() {
  try {
    const ctx = await getMerchantContext({ ownerOnly: true });

    const [ordersRes, accountRes, settlementsRes] = await Promise.all([
      ctx.supabase
        .from('orders')
        .select('id, status, subtotal_kobo, merchant_allocation_kobo, is_demo, created_at, updated_at')
        .eq('merchant_id', ctx.merchant.id)
        .eq('status', 'delivered')
        .order('updated_at', { ascending: false }),
      ctx.supabase
        .from('ledger_accounts')
        .select('id')
        .eq('owner_type', 'merchant')
        .eq('owner_id', ctx.merchant.id)
        .maybeSingle(),
      ctx.supabase
        .from('merchant_settlements')
        .select('id, amount_kobo, currency, status, provider_reference, failure_reason, created_at, updated_at')
        .eq('merchant_id', ctx.merchant.id)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    let ledgerEntries: Array<{
      id: string;
      order_id: string | null;
      entry_type: string;
      direction: string;
      amount_kobo: number;
      created_at: string;
    }> = [];

    if (accountRes.data?.id) {
      const { data: entriesData } = await ctx.supabase
        .from('ledger_entries')
        .select('id, order_id, entry_type, direction, amount_kobo, created_at')
        .eq('account_id', accountRes.data.id)
        .order('created_at', { ascending: false })
        .limit(500);
      ledgerEntries = entriesData || [];
    }

    const summary = computeEarningsSummary({
      orders: (ordersRes.data || []) as never[],
      ledgerEntries: ledgerEntries as never[],
      isDemoMerchant: Boolean(ctx.merchant.is_demo || ctx.store?.is_demo),
    });

    return NextResponse.json({
      merchant: {
        id: ctx.merchant.id,
        business_name: ctx.merchant.business_name,
        is_demo: Boolean(ctx.merchant.is_demo || ctx.store?.is_demo),
      },
      summary,
      settlements: settlementsRes.data || [],
      ledgerEntryCount: ledgerEntries.length,
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Merchant earnings GET error:', error);
    return NextResponse.json(
      { error: 'Unable to load earnings right now. Please try again.' },
      { status: 500 }
    );
  }
}
