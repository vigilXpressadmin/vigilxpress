'use client';

import { useCallback, useEffect, useState } from 'react';
import { Activity, Bike, Clock3, RefreshCw, ShoppingBag, Wallet } from 'lucide-react';
import { formatKobo } from '@/lib/shared/money';
import { createClient } from '@/lib/supabase/client';

interface AdminOverview {
  stats: {
    ordersToday: number;
    paidRevenueKobo: number;
    deliveryFeesKobo: number;
    serviceFeesKobo: number;
    ordersNeedingAttention: number;
  };
  orders: Array<{
    id: string;
    orderGroupId: string;
    customer: string;
    restaurant: string;
    rider: string;
    orderStatus: string;
    paymentStatus: string;
    amountKobo: number;
    createdAt: string;
    needsAttention: boolean;
  }>;
  riders: Array<{ id: string; name: string; lastSeenAt: string | null }>;
}

const EMPTY_OVERVIEW: AdminOverview = {
  stats: {
    ordersToday: 0,
    paidRevenueKobo: 0,
    deliveryFeesKobo: 0,
    serviceFeesKobo: 0,
    ordersNeedingAttention: 0,
  },
  orders: [],
  riders: [],
};

function lastSeenLabel(lastSeenAt: string | null, now: number) {
  if (!lastSeenAt) return 'No location update yet';
  const parsed = Date.parse(lastSeenAt);
  if (!Number.isFinite(parsed)) return 'Last seen time unavailable';
  return `Last seen ${Math.max(0, Math.floor((now - parsed) / 1000))} sec ago`;
}

function readableStatus(value: string) {
  return value.replaceAll('_', ' ');
}

export function AdminOperationsDashboard() {
  const [overview, setOverview] = useState<AdminOverview>(EMPTY_OVERVIEW);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [clock, setClock] = useState(() => Date.now());

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const response = await fetch('/api/admin/overview', { cache: 'no-store' });
      const payload = await response.json() as AdminOverview & { error?: string };
      if (!response.ok) throw new Error(payload.error || 'Could not load the admin dashboard.');
      setOverview(payload);
      setError(null);
      setNotice(null);
      setUpdatedAt(Date.now());
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : 'Could not load the admin dashboard.';
      if (silent) setNotice(`${message} Showing the last loaded data.`);
      else setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, 15_000);
    const clockTimer = window.setInterval(() => setClock(Date.now()), 10_000);
    const handleOnline = () => {
      setOnline(true);
      void load(true);
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setOnline(navigator.onLine);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clockTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [load]);

  useEffect(() => {
    let client: ReturnType<typeof createClient>;
    try {
      client = createClient();
    } catch (clientError) {
      console.error('Unable to connect admin dashboard updates:', clientError);
      setNotice('Live updates unavailable. The dashboard will refresh every 15 seconds.');
      return;
    }
    const channel = client
      .channel('admin-overview-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => void load(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => void load(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'riders' }, () => void load(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_jobs' }, () => void load(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_assignments' }, () => void load(true))
      .subscribe((state) => {
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') {
          setNotice('Live updates disconnected. The dashboard will refresh every 15 seconds.');
        }
      });
    return () => {
      void client.removeChannel(channel);
    };
  }, [load]);

  const cards = [
    { label: 'Orders today', value: String(overview.stats.ordersToday), icon: ShoppingBag },
    { label: 'Paid revenue', value: formatKobo(overview.stats.paidRevenueKobo), icon: Wallet },
    { label: 'Delivery fees', value: formatKobo(overview.stats.deliveryFeesKobo), icon: Bike },
    { label: 'Service fees', value: formatKobo(overview.stats.serviceFeesKobo), icon: Activity },
  ];

  return (
    <div className="min-w-0 space-y-6 pb-24">
      <header className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Admin operations</h1>
        <p className="mt-1 text-sm text-neutral-600">Live orders, payments, rider availability and attention items.</p>
      </header>

      {!online && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="status">
          You are offline. Showing the most recently loaded dashboard data.
        </p>
      )}
      {notice && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="status">{notice}</p>}
      {error && (
        <section className="rounded-2xl border border-red-200 bg-red-50 p-4" role="alert">
          <h2 className="font-bold text-red-950">Dashboard unavailable</h2>
          <p className="mt-1 break-words text-sm text-red-900">{error}</p>
          <button type="button" className="btn-secondary mt-3 min-h-12" onClick={() => void load()}>Try again</button>
        </section>
      )}

      <section className="grid min-w-0 grid-cols-2 gap-4 xl:grid-cols-4" aria-label="Today's platform stats">
        {cards.map(({ label, value, icon: Icon }) => (
          <article
            key={label}
            className="min-w-0 rounded-2xl border border-line bg-white p-4 shadow-sm supports-[backdrop-filter:blur(12px)]:bg-white/90 supports-[backdrop-filter:blur(12px)]:backdrop-blur-md"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 text-xs font-bold uppercase tracking-wide text-neutral-600">{label}</p>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500/10 text-brand-700"><Icon size={18} /></span>
            </div>
            <p className="mt-3 break-words text-lg font-extrabold leading-6 text-ink sm:text-xl">{loading ? '...' : value}</p>
          </article>
        ))}
      </section>

      {loading ? (
        <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]" aria-label="Loading admin data">
          <div className="h-80 animate-pulse rounded-2xl bg-soft" />
          <div className="h-64 animate-pulse rounded-2xl bg-soft" />
        </div>
      ) : (
        <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="min-w-0 overflow-hidden rounded-2xl border border-line bg-white">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
              <div className="min-w-0">
                <h2 className="font-extrabold text-ink">All orders</h2>
                <p className="mt-1 text-xs text-neutral-600">
                  {overview.stats.ordersNeedingAttention} needing attention · {overview.orders.length} orders
                </p>
              </div>
              <span className="inline-flex min-h-10 items-center gap-2 rounded-full bg-amber-50 px-3 text-xs font-bold text-amber-950">
                <Clock3 size={15} /> Attention: {overview.stats.ordersNeedingAttention}
              </span>
            </header>

            {overview.orders.length === 0 ? (
              <div className="p-6 text-center">
                <ShoppingBag className="mx-auto text-neutral-500" size={26} />
                <h3 className="mt-3 font-bold text-ink">No live orders</h3>
                <p className="mt-1 text-sm text-neutral-600">Non-demo orders will appear here.</p>
              </div>
            ) : (
              <>
                <div className="hidden min-w-0 md:block">
                  <table className="w-full table-fixed text-left text-xs">
                    <thead className="bg-soft/70 text-[11px] uppercase tracking-wide text-neutral-600">
                      <tr>
                        <th className="w-[16%] px-2 py-3">Customer</th>
                        <th className="w-[17%] px-2 py-3">Restaurant</th>
                        <th className="w-[15%] px-2 py-3">Rider</th>
                        <th className="w-[18%] px-2 py-3">Order status</th>
                        <th className="w-[16%] px-2 py-3">Payment</th>
                        <th className="w-[18%] px-2 py-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {overview.orders.map((order) => (
                        <tr key={order.id} className={order.needsAttention ? 'bg-amber-50/70' : ''}>
                          <td className="break-words px-2 py-3 font-semibold text-ink">{order.customer}</td>
                          <td className="break-words px-2 py-3 text-neutral-700">{order.restaurant}</td>
                          <td className="break-words px-2 py-3 text-neutral-700">{order.rider}</td>
                          <td className="break-words px-2 py-3">
                            <span className="capitalize text-ink">{readableStatus(order.orderStatus)}</span>
                            {order.needsAttention && <span className="mt-1 block font-bold text-amber-900">Needs attention</span>}
                          </td>
                          <td className="break-words px-2 py-3 capitalize text-neutral-700">{readableStatus(order.paymentStatus)}</td>
                          <td className="break-words px-2 py-3 text-right font-bold text-ink">{formatKobo(order.amountKobo)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="divide-y divide-line md:hidden">
                  {overview.orders.map((order) => (
                    <li key={order.id} className={`min-w-0 space-y-3 p-4 ${order.needsAttention ? 'bg-amber-50/70' : ''}`}>
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="break-words font-bold text-ink">{order.customer}</p>
                          <p className="mt-1 break-words text-sm text-neutral-700">{order.restaurant}</p>
                        </div>
                        <p className="shrink-0 text-right text-sm font-extrabold text-ink">{formatKobo(order.amountKobo)}</p>
                      </div>
                      <dl className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 text-xs">
                        <div className="min-w-0"><dt className="text-neutral-500">Rider</dt><dd className="break-words font-semibold text-ink">{order.rider}</dd></div>
                        <div className="min-w-0"><dt className="text-neutral-500">Order status</dt><dd className="break-words font-semibold capitalize text-ink">{readableStatus(order.orderStatus)}</dd></div>
                        <div className="min-w-0"><dt className="text-neutral-500">Payment</dt><dd className="break-words font-semibold capitalize text-ink">{readableStatus(order.paymentStatus)}</dd></div>
                        {order.needsAttention && <div className="col-span-2 font-bold text-amber-900">Needs attention</div>}
                      </dl>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <aside className="min-w-0 rounded-2xl border border-line bg-white">
            <header className="border-b border-line p-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-extrabold text-ink">Riders online</h2>
                <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-extrabold text-green-900">{overview.riders.length}</span>
              </div>
              <p className="mt-1 text-xs text-neutral-600">Approved riders currently marked online.</p>
            </header>
            {overview.riders.length === 0 ? (
              <div className="p-4 text-sm text-neutral-600">No approved riders are online right now.</div>
            ) : (
              <ul className="divide-y divide-line">
                {overview.riders.map((rider) => (
                  <li key={rider.id} className="flex min-w-0 items-start gap-3 p-4">
                    <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-green-600" aria-label="Online" />
                    <div className="min-w-0">
                      <p className="break-words text-sm font-bold text-ink">{rider.name}</p>
                      <p className="mt-1 text-xs text-neutral-600">{lastSeenLabel(rider.lastSeenAt, clock)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/80 bg-white p-2 shadow-lg supports-[backdrop-filter:blur(12px)]:bg-white/90 supports-[backdrop-filter:blur(12px)]:backdrop-blur-md">
          <p className="min-w-0 truncate px-2 text-xs text-neutral-600">
            {updatedAt ? `Updated ${new Intl.DateTimeFormat('en-NG', { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(updatedAt)}` : 'Waiting for dashboard data'}
          </p>
          <button type="button" className="btn-secondary min-h-12 shrink-0" disabled={refreshing} onClick={() => void load(true)}>
            <RefreshCw size={17} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>
    </div>
  );
}
