'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock3, RefreshCw } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  getPreparationEstimate,
  type PreparationOrder,
} from '@/lib/orders/preparation-eta';

function isPreparationOrder(value: unknown): value is PreparationOrder {
  if (typeof value !== 'object' || value === null) return false;
  if (!('id' in value) || !('status' in value) || !('accepted_at' in value) || !('prep_time_minutes' in value)) {
    return false;
  }
  return typeof value.id === 'string'
    && typeof value.status === 'string'
    && (typeof value.accepted_at === 'string' || value.accepted_at === null)
    && (typeof value.prep_time_minutes === 'number' || value.prep_time_minutes === null);
}

function formatExpectedTime(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

export function PreparationEta({
  orderGroupId,
  initialOrders,
}: {
  orderGroupId: string;
  initialOrders: PreparationOrder[];
}) {
  const [orders, setOrders] = useState(initialOrders);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [updateIssue, setUpdateIssue] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const router = useRouter();

  useEffect(() => {
    setOrders(initialOrders);
  }, [initialOrders]);

  useEffect(() => {
    const clock = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    let client;
    try {
      client = createClient();
    } catch (error) {
      console.error('Unable to connect to live order updates:', error);
      setUpdateIssue(true);
      return;
    }
    if (!client) {
      setUpdateIssue(true);
      return;
    }

    let cancelled = false;
    let syncing = false;
    const refreshOrders = async () => {
      if (syncing || document.visibilityState !== 'visible') return;
      syncing = true;
      try {
        const { data, error } = await client
          .from('orders')
          .select('id, status, accepted_at, prep_time_minutes')
          .eq('order_group_id', orderGroupId);
        if (error) {
          setUpdateIssue(true);
          return;
        }
        if (!cancelled && data) {
          setOrders(data);
          setUpdateIssue(false);
        }
      } catch (error) {
        console.error('Unable to refresh the preparation estimate:', error);
        setUpdateIssue(true);
      } finally {
        syncing = false;
      }
    };

    const channel = client
      .channel(`customer-order-prep-${orderGroupId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `order_group_id=eq.${orderGroupId}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') return;
          const updatedOrder = payload.new;
          if (!isPreparationOrder(updatedOrder)) {
            setUpdateIssue(true);
            return;
          }
          setOrders((current) => {
            const found = current.some((order) => order.id === updatedOrder.id);
            return found
              ? current.map((order) => order.id === updatedOrder.id ? updatedOrder : order)
              : [...current, updatedOrder];
          });
          setNowMs(Date.now());
          setUpdateIssue(false);
          router.refresh();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setUpdateIssue(false);
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setUpdateIssue(true);
        }
      });

    const poll = window.setInterval(() => void refreshOrders(), 30_000);
    const refreshOnFocus = () => void refreshOrders();
    document.addEventListener('visibilitychange', refreshOnFocus);

    return () => {
      cancelled = true;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', refreshOnFocus);
      void client.removeChannel(channel);
    };
  }, [orderGroupId, router]);

  const estimate = getPreparationEstimate(orders, nowMs);
  if (estimate.kind === 'none') return null;

  const expectedTime = estimate.kind === 'waiting'
    ? null
    : formatExpectedTime(estimate.expectedAt);

  return (
    <div className="mt-4 rounded-xl border border-white/70 bg-white/75 p-3 text-ink">
      <div className="flex items-start gap-2.5">
        <Clock3 size={17} className="mt-0.5 shrink-0 text-brand-700" />
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold">Preparation estimate</h3>
          <p className="mt-1 text-sm font-semibold">
            {estimate.kind === 'waiting'
              ? 'The store is confirming your preparation time.'
              : estimate.kind === 'overdue'
                ? 'Taking a little longer'
                : `Ready in about ${estimate.minutes} min`}
          </p>
          {expectedTime && (
            <p className="mt-0.5 text-xs text-neutral-600">
              {estimate.kind === 'overdue' ? 'It was expected around' : 'Expected around'} {expectedTime}
            </p>
          )}
        </div>
      </div>
      {updateIssue && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
          <p className="text-xs text-neutral-700">Live updates are unavailable. Check again for the latest estimate.</p>
          <button
            type="button"
            onClick={() => {
              setRefreshing(true);
              router.refresh();
              window.setTimeout(() => setRefreshing(false), 700);
              setNowMs(Date.now());
            }}
            disabled={refreshing}
            className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-line bg-white px-3 text-xs font-bold text-ink disabled:opacity-60"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      )}
    </div>
  );
}
