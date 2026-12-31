'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Calendar, Lock, TrendingUp, Wallet } from 'lucide-react';
import { formatKobo } from '@/lib/shared/money';
import { Button, Card, EmptyState, ErrorState, Skeleton, StatusChip } from '@/components/ui/design-system';

interface PeriodSummary {
  grossKobo: number;
  commissionKobo: number;
  netKobo: number;
  orderCount: number;
}

interface SettlementRow {
  id: string;
  amount_kobo: number;
  currency: string;
  status: string;
  provider_reference: string | null;
  failure_reason: string | null;
  created_at: string;
}

interface EarningsPayload {
  merchant: { id: string; business_name: string; is_demo: boolean };
  summary: {
    today: PeriodSummary;
    week: PeriodSummary;
    month: PeriodSummary;
    netPayableKobo: number;
    deliveredOrderCount: number;
  };
  settlements: SettlementRow[];
}

function PeriodCard({ label, data }: { label: string; data: PeriodSummary }) {
  return (
    <Card className="p-5 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-neutral-500">{label}</span>
        <Calendar size={16} className="text-brand-600" />
      </div>
      <div>
        <p className="text-2xl font-extrabold text-ink">{formatKobo(data.netKobo)}</p>
        <p className="text-xs text-neutral-500">{data.orderCount} delivered {data.orderCount === 1 ? 'order' : 'orders'}</p>
      </div>
      <div className="border-t border-line pt-2.5 text-xs space-y-1">
        <div className="flex justify-between text-neutral-600">
          <span>Sales</span>
          <span className="font-semibold text-ink">{formatKobo(data.grossKobo)}</span>
        </div>
        <div className="flex justify-between text-neutral-600">
          <span>Commission</span>
          <span className="font-semibold text-red-700">-{formatKobo(data.commissionKobo)}</span>
        </div>
      </div>
    </Card>
  );
}

export function MerchantWalletCard() {
  const [data, setData] = useState<EarningsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadEarnings = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const res = await fetch('/api/merchant/earnings', { cache: 'no-store' });
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not load earnings.');
        return;
      }
      setData(json);
    } catch {
      setError('Could not reach the server. Check your internet and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEarnings();
  }, [loadEarnings]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (forbidden) {
    return (
      <Card className="mx-auto max-w-lg p-6 sm:p-8 text-center space-y-3">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-amber-100 text-amber-800">
          <Lock size={22} />
        </div>
        <h2 className="text-xl font-extrabold text-ink">Owner access only</h2>
        <p className="text-sm text-neutral-600">
          Staff accounts can manage orders and sold-out switches, but cannot view earnings or bank details.
        </p>
        <div className="pt-2">
          <Link href="/merchant/orders" className="no-underline">
            <Button type="button">Back to Orders</Button>
          </Link>
        </div>
      </Card>
    );
  }

  if (error || !data) {
    return (
      <ErrorState
        title="Earnings unavailable"
        description={error || 'Please try again.'}
        onRetry={loadEarnings}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Net payable highlight */}
      <Card className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 !bg-ink !text-white !border-ink">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Wallet size={18} className="text-brand-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-white/70">Net payable balance</span>
            {data.merchant.is_demo && (
              <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 border border-amber-400/30">
                Demo store
              </span>
            )}
          </div>
          <p className="text-3xl sm:text-4xl font-extrabold tracking-tight">
            {formatKobo(data.summary.netPayableKobo)}
          </p>
          <p className="text-xs text-white/70">
            Calculated from ledger entries and delivered orders only.
          </p>
        </div>

        <div className="rounded-xl bg-white/10 px-4 py-3 text-xs text-white/85 flex items-start gap-2 max-w-xs">
          <TrendingUp size={16} className="text-brand-400 shrink-0 mt-0.5" />
          <span>{data.summary.deliveredOrderCount} delivered orders counted toward your balance.</span>
        </div>
      </Card>

      {/* Today / Week / Month */}
      <div className="grid gap-4 sm:grid-cols-3">
        <PeriodCard label="Today" data={data.summary.today} />
        <PeriodCard label="This week" data={data.summary.week} />
        <PeriodCard label="This month" data={data.summary.month} />
      </div>

      {/* Settlements */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-ink">Recent settlements</h2>
          <p className="text-xs text-neutral-500">
            Payout transfers recorded to your verified bank account.
          </p>
        </div>

        {data.settlements.length === 0 ? (
          <EmptyState
            title="No settlements yet"
            description="Completed bank payouts will appear here once your delivered orders are settled."
          />
        ) : (
          <div className="divide-y divide-line">
            {data.settlements.map((s) => (
              <div key={s.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3.5">
                <div>
                  <p className="text-sm font-extrabold text-ink">{formatKobo(s.amount_kobo)}</p>
                  <p className="text-xs text-neutral-500">
                    {new Date(s.created_at).toLocaleDateString('en-NG', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                    {s.provider_reference ? ` · Ref: ${s.provider_reference}` : ''}
                  </p>
                  {s.failure_reason && (
                    <p className="text-xs text-red-700 mt-0.5">{s.failure_reason}</p>
                  )}
                </div>
                <StatusChip status={s.status} />
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
        <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-700" />
        <p>
          Automatic bank payouts remain paused until settlement schedules are approved. Your net payable balance is tracked safely in the ledger.
        </p>
      </div>
    </div>
  );
}
