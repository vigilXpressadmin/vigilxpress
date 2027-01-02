'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Clock3, RefreshCw } from 'lucide-react';
import type { OrderState } from '@/lib/constants';
import { OrderChat } from '@/components/customer/order-chat';
import { OrderStatusTimeline } from '@/components/customer/order-status-timeline';
import { OrderRiderMap } from '@/components/customer/order-rider-map';
import { PreparationEta } from '@/components/customer/preparation-eta';
import { PaystackCheckoutButton } from '@/components/payments/paystack-checkout-button';
import { formatKobo } from '@/lib/shared/money';
import type { PreparationOrder } from '@/lib/orders/preparation-eta';

type PaymentStatus = 'paid' | 'pending' | 'failed';

export type CustomerOrderItem = {
  id: string;
  order_id: string;
  name_snapshot: string;
  quantity: number;
  total_kobo: number;
};

interface OrderPaymentStatusProps {
  orderId: string;
  userId: string;
  initialStatus: PaymentStatus;
  reference?: string;
  deliveryPin: string | null;
  orderStatus: OrderState;
  preparationOrders: PreparationOrder[];
  items: CustomerOrderItem[];
  chatClosed: boolean;
}

export function OrderPaymentStatus({
  orderId,
  userId,
  initialStatus,
  reference,
  deliveryPin: initialPin,
  orderStatus,
  preparationOrders,
  items,
  chatClosed,
}: OrderPaymentStatusProps) {
  const [status, setStatus] = useState(initialStatus);
  const [deliveryPin, setDeliveryPin] = useState(initialPin);
  const [refreshing, setRefreshing] = useState(false);
  const [pollingComplete, setPollingComplete] = useState(false);
  const [pollingIssue, setPollingIssue] = useState(false);
  const router = useRouter();

  useEffect(() => {
    setStatus(initialStatus);
    setDeliveryPin(initialPin);
    setPollingComplete(false);
    setPollingIssue(false);
  }, [initialStatus, initialPin]);

  useEffect(() => {
    if (initialStatus !== 'pending') return;
    if (!reference) {
      setPollingComplete(true);
      return;
    }

    let cancelled = false;
    async function pollPayment() {
      const startedAt = Date.now();
      while (!cancelled && Date.now() - startedAt < 30_000) {
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        if (cancelled) return;

        try {
          const response = await fetch('/api/payments/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reference, orderId }),
          });
          const result = await response.json() as {
            status?: PaymentStatus;
            deliveryPin?: string | null;
            code?: string;
          };
          if (!response.ok || !result.status) {
            if (response.status === 409 && result.code === 'PAYMENT_MISMATCH') {
              setStatus('failed');
              return;
            }
            setPollingIssue(true);
            continue;
          }
          setStatus(result.status);
          if (result.status === 'paid') {
            setDeliveryPin(result.deliveryPin || null);
            router.refresh();
            return;
          }
          if (result.status === 'failed') return;
        } catch {
          setPollingIssue(true);
        }
      }
      if (!cancelled) setPollingComplete(true);
    }

    void pollPayment();
    return () => {
      cancelled = true;
    };
  }, [initialStatus, orderId, reference, router]);

  useEffect(() => {
    if (status !== 'paid' || !['ready_for_pickup', 'rider_assigned', 'picked_up', 'in_transit'].includes(orderStatus)) {
      return;
    }
    const refresh = window.setInterval(() => router.refresh(), 15_000);
    return () => window.clearInterval(refresh);
  }, [orderStatus, router, status]);

  async function refreshOrder() {
    setRefreshing(true);
    router.refresh();
    window.setTimeout(() => setRefreshing(false), 700);
  }

  return (
    <div className="space-y-5">
      <section
        aria-live="polite"
        className={`rounded-2xl border p-4 sm:p-5 ${
          status === 'paid'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
            : status === 'failed'
              ? 'border-rose-200 bg-rose-50 text-rose-950'
              : 'border-amber-200 bg-amber-50 text-amber-950'
        }`}
      >
        <div className="flex items-start gap-3">
          {status === 'paid' ? (
            <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-700" size={21} />
          ) : status === 'failed' ? (
            <AlertCircle className="mt-0.5 shrink-0 text-rose-700" size={21} />
          ) : (
            <Clock3 className="mt-0.5 shrink-0 text-amber-700" size={21} />
          )}
          <div className="min-w-0">
            <h2 className="font-extrabold">
              {status === 'paid' ? 'Paid' : status === 'failed' ? 'Payment failed' : 'Payment pending'}
            </h2>
            <p className="mt-1 text-sm leading-5">
              {status === 'paid'
                ? 'Your payment is confirmed. The store can now prepare your order.'
                : status === 'failed'
                  ? 'This payment was not completed. You can safely try again below.'
                  : pollingComplete
                    ? `We will update this order as soon as payment is confirmed.${pollingIssue ? ' We could not reach Paystack just now; refresh to check again.' : ''}`
                    : 'We are checking with Paystack. This may take a moment.'}
            </p>
          </div>
        </div>

        {status === 'paid' && (
          <PreparationEta orderGroupId={orderId} initialOrders={preparationOrders} />
        )}

        {status === 'paid' && deliveryPin && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-white/80 p-3">
            <p className="text-xs font-semibold text-emerald-900">Your delivery PIN</p>
            <p className="mt-1 font-mono text-2xl font-black tracking-[0.3em]">{deliveryPin}</p>
            <p className="mt-1 text-xs text-emerald-800">Share this PIN with your rider when your order arrives.</p>
          </div>
        )}

        {status === 'pending' && pollingComplete && (
          <button
            type="button"
            onClick={() => void refreshOrder()}
            disabled={refreshing}
            className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl border border-amber-300 bg-white px-3 text-sm font-bold text-amber-950 disabled:opacity-60"
          >
            <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
            Refresh order
          </button>
        )}
      </section>

      {status === 'paid' && ['rider_assigned', 'picked_up', 'in_transit'].includes(orderStatus) && (
        <OrderRiderMap orderGroupId={orderId} />
      )}

      <div className="rounded-2xl border border-line bg-white p-4 sm:p-5">
        <h2 className="mb-4 font-extrabold text-ink">Order timeline</h2>
        <OrderStatusTimeline current={status === 'paid' && orderStatus === 'payment_pending' ? 'paid' : orderStatus} />
      </div>

      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5">
        <h2 className="mb-4 font-extrabold text-ink">Items</h2>
        {items.length ? (
          <ul className="space-y-3">
            {items.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 text-sm">
                <span className="min-w-0 break-words text-ink">
                  <strong className="mr-1 font-extrabold">{item.quantity}×</strong>
                  {item.name_snapshot}
                </span>
                <span className="shrink-0 font-semibold text-neutral-600">{formatKobo(item.total_kobo)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-600">No item details recorded.</p>
        )}
      </section>

      {status !== 'paid' && <PaystackCheckoutButton orderId={orderId} />}
      {status === 'paid' && (
        <OrderChat orderGroupId={orderId} userId={userId} initialClosed={chatClosed} />
      )}
    </div>
  );
}
