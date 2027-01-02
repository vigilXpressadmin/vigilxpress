'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  BellOff,
  Bike,
  CheckCircle2,
  Clock,
  Flame,
  MapPin,
  PackageCheck,
  RefreshCw,
  ShoppingBag,
  TriangleAlert,
  User,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/toast';
import { OrderChat } from '@/components/customer/order-chat';
import { formatKobo } from '@/lib/shared/money';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Sheet,
  Skeleton,
  StatusChip,
} from '@/components/ui/design-system';
import { PREP_TIME_OPTIONS, REJECT_REASONS, type OrderTab } from '@/lib/merchant/constants';
import { getOrderTab, isOrderNeedsAttention } from '@/lib/merchant/order-rules';
import { OrderAlertSound, requestWakeLock } from '@/lib/merchant/sound-alert';

interface OrderItemRow {
  id: string;
  product_id: string;
  name_snapshot: string;
  unit_price_kobo: number;
  quantity: number;
  total_kobo: number;
}

interface MerchantOrder {
  id: string;
  order_group_id: string;
  merchant_id: string;
  store_id: string;
  status: string;
  subtotal_kobo: number;
  merchant_allocation_kobo: number;
  is_demo: boolean;
  paid_at: string | null;
  accepted_at: string | null;
  prep_time_minutes: number | null;
  rejected_reason: string | null;
  needs_attention: boolean;
  attention_flagged_at: string | null;
  created_at: string;
  updated_at: string;
  items: OrderItemRow[];
  customer_first_name: string;
  delivery_area: string;
  delivery_city: string;
  assigned_rider: { name: string; status: string } | null;
}

interface MerchantMeta {
  id: string;
  business_name: string;
  approval_status: string;
  is_demo: boolean;
}

interface StoreMeta {
  id: string;
  is_open: boolean;
  default_prep_minutes: number;
}

const TABS: { id: OrderTab; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'preparing', label: 'Preparing' },
  { id: 'ready', label: 'Ready' },
  { id: 'done', label: 'Done' },
];

function formatElapsed(isoString: string | null, nowMs: number): string {
  if (!isoString) return 'Just now';
  const elapsedSec = Math.max(0, Math.floor((nowMs - Date.parse(isoString)) / 1000));
  if (elapsedSec < 60) return `${elapsedSec}s ago`;
  const mins = Math.floor(elapsedSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
}

export function MerchantOrderBoard() {
  const { showToast } = useToast();
  const [orders, setOrders] = useState<MerchantOrder[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [merchant, setMerchant] = useState<MerchantMeta | null>(null);
  const [store, setStore] = useState<StoreMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<OrderTab>('new');
  const [realtimeState, setRealtimeState] = useState<'connecting' | 'live' | 'offline'>('connecting');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [acknowledgedIds, setAcknowledgedIds] = useState<Set<string>>(() => new Set());
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  // Accept / Reject modal sheets
  const [acceptOrder, setAcceptOrder] = useState<MerchantOrder | null>(null);
  const [selectedPrepMins, setSelectedPrepMins] = useState<number>(20);
  const [rejectOrder, setRejectOrder] = useState<MerchantOrder | null>(null);
  const [rejectReason, setRejectReason] = useState<string>(REJECT_REASONS[0]);
  const [rejectNote, setRejectNote] = useState('');

  const soundRef = useRef<OrderAlertSound | null>(null);
  const flaggedIdsRef = useRef<Set<string>>(new Set());
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  // Initialise Web Audio alert helper
  useEffect(() => {
    const sound = new OrderAlertSound();
    soundRef.current = sound;
    return () => {
      sound.destroy();
      soundRef.current = null;
    };
  }, []);

  // Unlock sound on first user interaction anywhere on this screen
  const handleUnlockSound = useCallback(async () => {
    if (!soundRef.current) return;
    const ok = await soundRef.current.unlock();
    setSoundEnabled(ok);
    if (ok) {
      showToast('Order alert sound is on.', 'success');
    } else {
      showToast('Your browser blocked audio. Tap the button again.', 'warning');
    }
  }, [showToast]);

  useEffect(() => {
    const onFirstTap = async () => {
      if (soundRef.current && !soundRef.current.isUnlocked()) {
        const ok = await soundRef.current.unlock();
        if (ok) setSoundEnabled(true);
      }
    };
    window.addEventListener('pointerdown', onFirstTap, { once: true });
    return () => window.removeEventListener('pointerdown', onFirstTap);
  }, []);

  // Screen Wake Lock while orders screen is open
  useEffect(() => {
    let active = true;
    const acquire = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      wakeLockRef.current = await requestWakeLock();
    };
    acquire();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, []);

  const loadOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/merchant/orders', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        const message = json?.error || 'Could not load orders right now.';
        if (!silent) setError(message);
        else showToast(message, 'error');
        return;
      }
      setOrders(json.orders || []);
      setUserId(json.userId || null);
      setMerchant(json.merchant || null);
      setStore(json.store || null);
      if (json.store?.default_prep_minutes) {
        setSelectedPrepMins(json.store.default_prep_minutes);
      }
    } catch {
      const message = 'Connection lost. Check your internet and try again.';
      if (!silent) setError(message);
      else showToast(message, 'warning');
      setRealtimeState('offline');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadOrders(false);
  }, [loadOrders]);

  // Supabase Realtime subscription for INSERT and UPDATE on public.orders
  useEffect(() => {
    const merchantId = merchant?.id;
    if (!merchantId) return;

    let supabase;
    try {
      supabase = createClient();
    } catch {
      setRealtimeState('offline');
      return;
    }
    if (!supabase) {
      setRealtimeState('offline');
      return;
    }

    setRealtimeState('connecting');
    const channel = supabase
      .channel(`merchant-orders-${merchantId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `merchant_id=eq.${merchantId}`,
        },
        (payload: { eventType: string; new: Record<string, unknown> }) => {
          if (payload.eventType === 'INSERT' && payload.new?.status === 'paid') {
            showToast('New paid order arrived!', 'info');
            setActiveTab('new');
          }
          // Re-fetch enriched order list so items, customer first name, and rider info stay accurate
          loadOrders(true);
        }
      )
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeState('live');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeState('offline');
        }
      });

    // Periodic fallback refresh when connection drops or tab wakes up
    const pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadOrders(true);
      }
    }, 30_000);

    const onOnline = () => {
      setRealtimeState('connecting');
      loadOrders(true);
    };
    const onOffline = () => setRealtimeState('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      clearInterval(pollTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      supabase.removeChannel(channel);
    };
  }, [merchant?.id, loadOrders, showToast]);

  // 1-second timer for elapsed time and 60s unacknowledged-order check
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  const newPaidOrders = useMemo(
    () => orders.filter((o) => o.status === 'paid'),
    [orders]
  );

  const unacknowledgedPaidOrders = useMemo(
    () => newPaidOrders.filter((o) => !acknowledgedIds.has(o.id)),
    [newPaidOrders, acknowledgedIds]
  );

  // Looping alert sound + vibration while any PAID order is unacknowledged
  useEffect(() => {
    const sound = soundRef.current;
    if (!sound) return;
    if (unacknowledgedPaidOrders.length > 0 && merchant?.approval_status === 'approved') {
      sound.startLoop();
    } else {
      sound.stopLoop();
    }
  }, [unacknowledgedPaidOrders.length, merchant?.approval_status, soundEnabled]);

  // 60-second unacknowledged order escalation flag
  useEffect(() => {
    for (const order of newPaidOrders) {
      if (
        !order.needs_attention &&
        !flaggedIdsRef.current.has(order.id) &&
        isOrderNeedsAttention(order, nowMs)
      ) {
        flaggedIdsRef.current.add(order.id);
        fetch(`/api/merchant/orders/${order.id}/attention`, { method: 'POST' })
          .then((res) => {
            if (res.ok) {
              setOrders((prev) =>
                prev.map((o) =>
                  o.id === order.id
                    ? { ...o, needs_attention: true, attention_flagged_at: new Date().toISOString() }
                    : o
                )
              );
            }
          })
          .catch(() => {
            flaggedIdsRef.current.delete(order.id);
          });
      }
    }
  }, [newPaidOrders, nowMs]);

  const acknowledgeBanner = () => {
    setAcknowledgedIds((prev) => {
      const next = new Set(prev);
      for (const o of newPaidOrders) next.add(o.id);
      return next;
    });
    soundRef.current?.stopLoop();
  };

  const runTransition = async (
    orderId: string,
    toStatus: 'MERCHANT_ACCEPTED' | 'REJECTED' | 'PREPARING' | 'READY_FOR_PICKUP',
    extra: { prepTimeMinutes?: number; reason?: string } = {}
  ) => {
    if (busyOrderId) return; // Double-tap protection
    setBusyOrderId(orderId);
    try {
      const res = await fetch(`/api/merchant/orders/${orderId}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toStatus, ...extra }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error || 'Could not update this order.', 'error');
        await loadOrders(true);
        return false;
      }

      const labels: Record<string, string> = {
        MERCHANT_ACCEPTED: 'Order accepted. Start cooking when ready.',
        REJECTED: 'Order rejected and queued for refund.',
        PREPARING: 'Order moved to Preparing.',
        READY_FOR_PICKUP: 'Order marked ready for rider pickup.',
      };
      showToast(labels[toStatus] || 'Order updated.', toStatus === 'REJECTED' ? 'warning' : 'success');
      if (toStatus === 'MERCHANT_ACCEPTED' || toStatus === 'REJECTED') {
        setAcknowledgedIds((prev) => new Set(prev).add(orderId));
      }
      await loadOrders(true);
      return true;
    } catch {
      showToast('Lost connection. Please try again.', 'error');
      return false;
    } finally {
      setBusyOrderId(null);
    }
  };

  const counts = useMemo(() => {
    const c = { new: 0, preparing: 0, ready: 0, done: 0 };
    for (const o of orders) {
      const tab = getOrderTab(o.status) as OrderTab;
      c[tab] += 1;
    }
    return c;
  }, [orders]);

  const visibleOrders = useMemo(
    () => orders.filter((o) => getOrderTab(o.status) === activeTab),
    [orders, activeTab]
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-full rounded-xl" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-56 rounded-2xl" />
          <Skeleton className="h-56 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return <ErrorState title="Orders unavailable" description={error} onRetry={() => loadOrders(false)} />;
  }

  if (merchant && merchant.approval_status !== 'approved') {
    return (
      <EmptyState
        title="Pending approval"
        description="Your store cannot receive or accept orders until our team approves your account."
        action={
          <Link href="/merchant" className="no-underline">
            <Button type="button">View application status</Button>
          </Link>
        }
      />
    );
  }

  const emptyCopy: Record<OrderTab, { title: string; desc: string }> = {
    new: {
      title: 'No new orders right now',
      desc: store?.is_open
        ? 'Keep this screen open. New paid orders will chime and flash right here.'
        : 'Your store is closed right now. Open your store to start receiving orders.',
    },
    preparing: {
      title: 'Nothing cooking right now',
      desc: 'Accepted orders appear here until you mark them ready for pickup.',
    },
    ready: {
      title: 'No orders waiting for pickup',
      desc: 'Orders marked ready stay here until the assigned rider picks them up.',
    },
    done: {
      title: 'No completed orders yet',
      desc: 'Delivered, rejected, and cancelled orders are listed here.',
    },
  };

  return (
    <div className="space-y-4">
      {/* Status bar: Realtime connection + Sound unlock prompt */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold border ${
              realtimeState === 'live'
                ? 'bg-green-50 text-green-800 border-green-200'
                : realtimeState === 'connecting'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-red-50 text-red-800 border-red-200'
            }`}
          >
            {realtimeState === 'live' ? <Wifi size={14} /> : <WifiOff size={14} />}
            {realtimeState === 'live' ? 'Live' : realtimeState === 'connecting' ? 'Connecting…' : 'Offline — retrying'}
          </span>

          <Button
            type="button"
            variant="secondary"
            className="!min-h-9 !px-3 text-xs"
            onClick={() => loadOrders(true)}
            aria-label="Refresh orders"
          >
            <RefreshCw size={14} />
            Refresh
          </Button>
        </div>

        <button
          type="button"
          onClick={handleUnlockSound}
          className={`inline-flex min-h-12 items-center gap-2 rounded-xl px-4 text-xs font-bold border transition ${
            soundEnabled
              ? 'border-green-200 bg-green-50 text-green-800'
              : 'border-amber-300 bg-amber-100 text-amber-950 animate-pulse'
          }`}
        >
          {soundEnabled ? <Bell size={16} /> : <BellOff size={16} />}
          {soundEnabled ? 'Sound on' : 'Turn on sound'}
        </button>
      </div>

      {/* Flashing banner for unacknowledged PAID orders */}
      {unacknowledgedPaidOrders.length > 0 && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border-2 border-red-500 bg-red-600 p-4 text-white shadow-lg animate-pulse"
        >
          <div className="flex items-center gap-3">
            <TriangleAlert size={24} className="shrink-0" />
            <div>
              <p className="font-extrabold text-base">
                {unacknowledgedPaidOrders.length}{' '}
                {unacknowledgedPaidOrders.length === 1 ? 'new paid order waiting!' : 'new paid orders waiting!'}
              </p>
              <p className="text-xs text-red-100">
                Accept or reject within 60 seconds so customers are not kept waiting.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="!bg-white !text-red-700 !border-white shrink-0"
            onClick={acknowledgeBanner}
          >
            Silence alert
          </Button>
        </div>
      )}

      {/* 4 Tabs: New, Preparing, Ready, Done */}
      <div
        role="tablist"
        aria-label="Order stages"
        className="grid grid-cols-4 gap-1.5 rounded-2xl border border-line bg-white p-1.5 shadow-sm"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const count = counts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-12 flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-xl px-2 text-xs sm:text-sm font-bold transition ${
                isActive
                  ? 'bg-ink text-white shadow-sm'
                  : 'text-neutral-600 hover:bg-soft'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                  isActive
                    ? 'bg-brand-500 text-ink'
                    : tab.id === 'new' && count > 0
                      ? 'bg-red-100 text-red-800'
                      : 'bg-neutral-100 text-neutral-700'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Empty state */}
      {visibleOrders.length === 0 ? (
        <EmptyState
          title={emptyCopy[activeTab].title}
          description={emptyCopy[activeTab].desc}
          action={
            activeTab === 'new' && !store?.is_open ? (
              <Link href="/merchant/settings" className="no-underline">
                <Button type="button">Open my store</Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleOrders.map((order) => {
            const isBusy = busyOrderId === order.id;
            const attention = order.status === 'paid' && (order.needs_attention || isOrderNeedsAttention(order, nowMs));
            const arrivalTime = order.paid_at || order.created_at;
            const chatAvailable = Boolean(userId) && [
              'paid',
              'accepted',
              'preparing',
              'ready_for_pickup',
              'rider_assigned',
              'picked_up',
              'in_transit',
            ].includes(order.status);

            return (
              <Card
                key={order.id}
                className={`p-5 space-y-4 transition ${
                  attention
                    ? 'border-2 border-red-500 ring-2 ring-red-200'
                    : order.status === 'paid'
                      ? 'border-2 border-brand-500'
                      : ''
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500/10 text-brand-700">
                      <ShoppingBag size={18} />
                    </div>
                    <div className="min-w-0">
                      <strong className="block truncate text-base font-extrabold text-ink">
                        #{order.id.slice(0, 8).toUpperCase()}
                      </strong>
                      <span className="flex items-center gap-1 text-xs font-semibold text-neutral-500">
                        <Clock size={12} />
                        {formatElapsed(arrivalTime, nowMs)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <StatusChip status={order.status} />
                    {attention && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-extrabold text-red-800">
                        <TriangleAlert size={12} />
                        Needs attention
                      </span>
                    )}
                  </div>
                </div>

                {/* Customer first name & area */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl bg-soft/70 px-3 py-2.5 text-sm border border-line/70">
                  <span className="inline-flex items-center gap-1.5 font-bold text-ink">
                    <User size={14} className="text-brand-600" />
                    {order.customer_first_name}
                  </span>
                  <span className="inline-flex items-center gap-1 text-neutral-600">
                    <MapPin size={14} className="text-neutral-500" />
                    {order.delivery_area}
                  </span>
                </div>

                {/* Items */}
                <ul className="space-y-1.5 list-none p-0 m-0 text-sm">
                  {order.items.length === 0 ? (
                    <li className="text-neutral-500 text-xs">No item details recorded.</li>
                  ) : (
                    order.items.map((item) => (
                      <li key={item.id} className="flex items-start justify-between gap-3">
                        <span className="text-ink">
                          <strong className="font-extrabold">{item.quantity}×</strong> {item.name_snapshot}
                        </span>
                        <span className="shrink-0 font-semibold text-neutral-600">
                          {formatKobo(item.total_kobo)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>

                {/* Total + prep time */}
                <div className="flex items-center justify-between border-t border-line pt-3">
                  <div>
                    <span className="text-xs font-semibold text-neutral-500 block">Order total</span>
                    <span className="text-lg font-extrabold text-ink">{formatKobo(order.subtotal_kobo)}</span>
                  </div>
                  {order.prep_time_minutes && (
                    <span className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-bold text-amber-900">
                      Prep: {order.prep_time_minutes} min
                    </span>
                  )}
                </div>

                {/* Assigned rider info */}
                {order.assigned_rider && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-xs font-semibold text-indigo-950">
                    <span className="inline-flex items-center gap-1.5">
                      <Bike size={15} className="text-indigo-700" />
                      Rider: {order.assigned_rider.name}
                    </span>
                    <span className="capitalize">{order.assigned_rider.status.replaceAll('_', ' ')}</span>
                  </div>
                )}

                {order.rejected_reason && (
                  <p className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-900">
                    <strong>Rejected:</strong> {order.rejected_reason}
                  </p>
                )}

                {/* Action buttons (48px tap targets, disabled while pending) */}
                {order.status === 'paid' && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <Button
                      type="button"
                      disabled={isBusy}
                      className="w-full !bg-green-700 !text-white hover:!bg-green-800"
                      onClick={() => {
                        setSelectedPrepMins(store?.default_prep_minutes || 20);
                        setAcceptOrder(order);
                      }}
                    >
                      <CheckCircle2 size={18} />
                      Accept
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      disabled={isBusy}
                      className="w-full"
                      onClick={() => {
                        setRejectReason(REJECT_REASONS[0]);
                        setRejectNote('');
                        setRejectOrder(order);
                      }}
                    >
                      <XCircle size={18} />
                      Reject
                    </Button>
                  </div>
                )}

                {order.status === 'accepted' && (
                  <Button
                    type="button"
                    disabled={isBusy}
                    className="w-full"
                    onClick={() => runTransition(order.id, 'PREPARING')}
                  >
                    <Flame size={18} />
                    {isBusy ? 'Updating…' : 'Start preparing'}
                  </Button>
                )}

                {order.status === 'preparing' && (
                  <Button
                    type="button"
                    disabled={isBusy}
                    className="w-full !bg-violet-700 !text-white hover:!bg-violet-800"
                    onClick={() => runTransition(order.id, 'READY_FOR_PICKUP')}
                  >
                    <PackageCheck size={18} />
                    {isBusy ? 'Updating…' : 'Mark ready for pickup'}
                  </Button>
                )}

                {chatAvailable && userId && (
                  <OrderChat
                    orderGroupId={order.order_group_id}
                    userId={userId}
                    initialClosed={false}
                    triggerPlacement="inline"
                  />
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Accept Sheet (pick prep time: 10, 20, 30, 45 min) */}
      <Sheet
        open={Boolean(acceptOrder)}
        title="Accept order"
        onClose={() => setAcceptOrder(null)}
      >
        <div className="space-y-5">
          <p className="text-sm text-neutral-600">
            How many minutes do you need to prepare order{' '}
            <strong>#{acceptOrder?.id.slice(0, 8).toUpperCase()}</strong>?
          </p>

          <div className="grid grid-cols-2 gap-3">
            {PREP_TIME_OPTIONS.map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setSelectedPrepMins(mins)}
                className={`min-h-14 rounded-xl border-2 text-base font-extrabold transition ${
                  selectedPrepMins === mins
                    ? 'border-brand-500 bg-brand-50 text-ink'
                    : 'border-line bg-white text-neutral-700 hover:bg-soft'
                }`}
              >
                {mins} min
              </button>
            ))}
          </div>

          <Button
            type="button"
            disabled={!acceptOrder || busyOrderId === acceptOrder.id}
            className="w-full !bg-green-700 !text-white hover:!bg-green-800"
            onClick={async () => {
              if (!acceptOrder) return;
              const ok = await runTransition(acceptOrder.id, 'MERCHANT_ACCEPTED', {
                prepTimeMinutes: selectedPrepMins,
              });
              if (ok) setAcceptOrder(null);
            }}
          >
            {busyOrderId === acceptOrder?.id
              ? 'Accepting…'
              : `Confirm & accept (${selectedPrepMins} min)`}
          </Button>
        </div>
      </Sheet>

      {/* Reject Sheet (pick reason) */}
      <Sheet
        open={Boolean(rejectOrder)}
        title="Reject order"
        onClose={() => setRejectOrder(null)}
      >
        <div className="space-y-5">
          <p className="text-sm text-neutral-600">
            Choose why you cannot accept order{' '}
            <strong>#{rejectOrder?.id.slice(0, 8).toUpperCase()}</strong>. The customer will be refunded.
          </p>

          <div className="grid grid-cols-2 gap-2.5">
            {REJECT_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                onClick={() => setRejectReason(reason)}
                className={`min-h-12 rounded-xl border-2 px-3 text-sm font-bold transition ${
                  rejectReason === reason
                    ? 'border-red-600 bg-red-50 text-red-900'
                    : 'border-line bg-white text-neutral-700 hover:bg-soft'
                }`}
              >
                {reason}
              </button>
            ))}
          </div>

          {rejectReason === 'Other' && (
            <div>
              <label htmlFor="reject-note" className="block text-xs font-bold text-neutral-700 mb-1.5">
                Short reason
              </label>
              <input
                id="reject-note"
                type="text"
                maxLength={180}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="Tell us what happened"
                className="input min-h-12 w-full"
              />
            </div>
          )}

          <Button
            type="button"
            variant="danger"
            disabled={!rejectOrder || busyOrderId === rejectOrder.id}
            className="w-full"
            onClick={async () => {
              if (!rejectOrder) return;
              const finalReason = rejectReason === 'Other' && rejectNote.trim()
                ? `Other: ${rejectNote.trim()}`
                : rejectReason;
              const ok = await runTransition(rejectOrder.id, 'REJECTED', {
                reason: finalReason,
              });
              if (ok) setRejectOrder(null);
            }}
          >
            {busyOrderId === rejectOrder?.id ? 'Rejecting…' : 'Confirm rejection'}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
