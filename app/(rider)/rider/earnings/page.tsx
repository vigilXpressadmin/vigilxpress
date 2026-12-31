'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CalendarDays, CircleDollarSign } from 'lucide-react';
import { formatKobo } from '@/lib/shared/money';

interface RiderEarnings {
  todayKobo: number;
  weekKobo: number;
  monthKobo: number;
  entries: Array<{
    id: string;
    order_id: string | null;
    amount_kobo: number;
    currency: string;
    created_at: string;
  }>;
}

export default function RiderEarningsPage() {
  const [data, setData] = useState<RiderEarnings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEarnings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/rider/earnings');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load earnings right now.');
      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load earnings right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEarnings();
  }, [loadEarnings]);

  return (
    <div className="space-y-6 pb-24">
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Earnings</h1>
        <p className="mt-1 text-sm text-neutral-600">Your delivery earnings from completed orders.</p>
        <button type="button" className="btn-secondary mt-3 min-h-12" disabled={loading} onClick={() => void loadEarnings()}>
          Refresh earnings
        </button>
      </header>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 flex-none text-red-700" size={20} />
            <div className="flex-1">
              <p className="font-bold text-red-950">Earnings unavailable</p>
              <p className="mt-1 text-sm text-red-900">{error}</p>
              <button type="button" className="btn-secondary mt-3 min-h-12" onClick={() => void loadEarnings()}>
                Retry
              </button>
            </div>
          </div>
        </div>
      ) : loading ? (
        <div className="grid gap-3 sm:grid-cols-3" aria-label="Loading earnings">
          {[0, 1, 2].map((item) => <div key={item} className="h-28 animate-pulse rounded-2xl bg-soft" />)}
        </div>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3" aria-label="Earnings totals">
            {[
              { label: 'Today', value: data?.todayKobo ?? 0 },
              { label: 'This week', value: data?.weekKobo ?? 0 },
              { label: 'This month', value: data?.monthKobo ?? 0 },
            ].map((item) => (
              <article key={item.label} className="rounded-2xl border border-line bg-white p-4 shadow-sm">
                <p className="text-sm font-semibold text-neutral-600">{item.label}</p>
                <p className="mt-2 text-2xl font-extrabold text-ink">{formatKobo(item.value)}</p>
              </article>
            ))}
          </section>

          <section className="rounded-2xl border border-line bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
              <CalendarDays size={19} /> Delivery earnings
            </h2>
            {!data?.entries.length ? (
              <div className="py-8 text-center">
                <CircleDollarSign className="mx-auto text-neutral-500" size={28} />
                <p className="mt-3 font-semibold text-ink">No delivery earnings yet</p>
                <p className="mt-1 text-sm text-neutral-600">Your completed deliveries will appear here.</p>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {data.entries.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">Delivery {entry.order_id?.slice(0, 8) || 'completed'}</p>
                      <p className="text-sm text-neutral-600">
                        {new Intl.DateTimeFormat('en-NG', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                          timeZone: 'Africa/Lagos',
                        }).format(new Date(entry.created_at))}
                      </p>
                    </div>
                    <p className="flex-none font-bold text-ink">{formatKobo(entry.amount_kobo)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
