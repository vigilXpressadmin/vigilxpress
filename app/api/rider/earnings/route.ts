import { NextResponse } from 'next/server';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';

type RiderEarning = {
  id: string;
  order_id: string | null;
  amount_kobo: number;
  currency: string;
  created_at: string;
};

function getLagosDayStart(date: Date) {
  const lagos = new Date(date.getTime() + 60 * 60 * 1000);
  return Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate()) - 60 * 60 * 1000;
}

export async function GET() {
  try {
    const { supabase } = await requireRole('customer');
    const { data, error } = await supabase.rpc('rider_get_earnings');
    if (error) throw error;

    const now = new Date();
    const todayStart = getLagosDayStart(now);
    const lagosNow = new Date(now.getTime() + 60 * 60 * 1000);
    const daysSinceMonday = (lagosNow.getUTCDay() + 6) % 7;
    const weekStart = todayStart - daysSinceMonday * 24 * 60 * 60 * 1000;
    const monthStart = Date.UTC(lagosNow.getUTCFullYear(), lagosNow.getUTCMonth(), 1) - 60 * 60 * 1000;
    const entries: RiderEarning[] = data || [];
    const total = (since: number) => entries
      .filter((entry) => new Date(entry.created_at).getTime() >= since)
      .reduce((sum, entry) => sum + entry.amount_kobo, 0);

    return NextResponse.json({
      todayKobo: total(todayStart),
      weekKobo: total(weekStart),
      monthKobo: total(monthStart),
      entries,
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Rider earnings GET error:', error);
    return NextResponse.json({ error: 'Could not load earnings right now.' }, { status: 500 });
  }
}
