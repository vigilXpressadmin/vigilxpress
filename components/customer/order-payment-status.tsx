'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle2, Clock3, RefreshCw } from 'lucide-react';
import type { OrderState } from '@/lib/constants';
import { OrderStatusTimeline } from '@/components/customer/order-status-timeline';
import { OrderRiderMap } from '@/components/customer/order-rider-map';
import { PreparationEta } from '@/components/customer/preparation-eta';
import { PaystackCheckoutButton } from '@/components/payments/paystack-checkout-button';
import type { PreparationOrder } from '@/lib/orders/preparation-eta';

type PaymentStatus = 'paid' | 'pending' | 'failed';

interface OrderPaymentStatusProps {
  orderId: string;
  initialStatus: PaymentStatus;
  reference?: string;
  deliveryPin: string | null;
  orderStatus: OrderState;
  preparationOrders: PreparationOrder[];
}

export function OrderPaymentStatus({
  orderId,
  initialStatus,
  reference,
  deliveryPin: initialPin,
  orderStatus,
  preparationOrders,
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

      {(orderStatus === 'picked_up' || orderStatus === 'in_transit') && (
        <OrderRiderMap orderGroupId={orderId} />
      )}

      <div className="rounded-2xl border border-line bg-white p-4 sm:p-5">
        <h2 className="mb-4 font-extrabold text-ink">Order timeline</h2>
        <OrderStatusTimeline current={status === 'paid' && orderStatus === 'payment_pending' ? 'paid' : orderStatus} />
      </div>

      {status !== 'paid' && <PaystackCheckoutButton orderId={orderId} />}
    </div>
  );
}
