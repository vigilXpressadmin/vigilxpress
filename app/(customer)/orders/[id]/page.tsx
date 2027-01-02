import { notFound } from 'next/navigation';
import { PackageSearch } from 'lucide-react';
import { OrderPaymentStatus, type CustomerOrderItem } from '@/components/customer/order-payment-status';
import type { PreparationOrder } from '@/lib/orders/preparation-eta';
import { ORDER_STATES } from '@/lib/constants';
import { formatKobo } from '@/lib/shared/money';
import { requirePageRole } from '@/lib/auth/require-role';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  PaymentVerificationError,
  verifyStoredPayment,
} from '@/lib/payments/paystack-verification';

export const metadata = {
  title: 'Order Status Timeline',
};

type PaymentStatus = 'paid' | 'pending' | 'failed';

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ reference?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { supabase, user } = await requirePageRole('customer', `/orders/${id}`);
  const { data: group, error: groupError } = await supabase
    .from('order_groups')
    .select('id, status, payable_kobo, currency, created_at')
    .eq('id', id)
    .eq('customer_id', user.id)
    .maybeSingle();
  if (groupError) throw new Error(`Unable to load order: ${groupError.message}`);
  if (!group) notFound();

  const [{ data: orders, error: ordersError }, { data: payments, error: paymentsError }] = await Promise.all([
    supabase
      .from('orders')
      .select('id, status, accepted_at, prep_time_minutes, created_at')
      .eq('order_group_id', group.id)
      .order('created_at', { ascending: true }),
    supabase
      .from('payments')
      .select('reference, status, created_at')
      .eq('order_group_id', group.id)
      .order('created_at', { ascending: false }),
  ]);
  if (ordersError) throw new Error(`Unable to load order timeline: ${ordersError.message}`);
  if (paymentsError) throw new Error(`Unable to load payment status: ${paymentsError.message}`);

  const orderIds = (orders || []).map((order) => order.id);
  let items: CustomerOrderItem[] = [];
  if (orderIds.length) {
    const { data: itemRows, error: itemsError } = await supabase
      .from('order_items')
      .select('id, order_id, name_snapshot, quantity, total_kobo')
      .in('order_id', orderIds)
      .order('created_at', { ascending: true });
    if (itemsError) throw new Error(`Unable to load order items: ${itemsError.message}`);
    items = itemRows || [];
  }

  const reference = typeof query.reference === 'string' ? query.reference : undefined;
  let paymentStatus: PaymentStatus = group.status === 'paid'
    || payments?.some((payment) => payment.status === 'paid')
    ? 'paid'
    : payments?.[0]?.status === 'failed'
      ? 'failed'
      : 'pending';
  let deliveryPin: string | null = null;

  if (reference) {
    try {
      const result = await verifyStoredPayment(reference, user.id, group.id);
      paymentStatus = result.status;
      deliveryPin = result.status === 'paid' ? result.deliveryPin || null : null;
    } catch (error) {
      paymentStatus = error instanceof PaymentVerificationError
        && (error.status === 404 || error.status === 409)
        ? 'failed'
        : 'pending';
    }
  }

  if (paymentStatus === 'paid' && !deliveryPin) {
    const admin = createAdminClient();
    const { data: pin, error: pinError } = await admin.rpc('customer_get_delivery_pin', {
      p_order_group_id: group.id,
      p_customer_id: user.id,
    });
    if (pinError) throw new Error(`Unable to load the delivery PIN: ${pinError.message}`);
    deliveryPin = pin;
  }

  const currentStatus = orders?.[0]?.status || group.status;
  const orderStatus = ORDER_STATES.find((state) => state === currentStatus);
  const terminalOrderStatuses = new Set(['delivered', 'cancelled', 'refunded', 'exception']);
  const chatClosed = !['paid', 'partially_refunded'].includes(group.status)
    || !orders?.length
    || orders.every((order) => terminalOrderStatuses.has(order.status));

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex min-w-0 items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500/10 text-brand-600">
          <PackageSearch size={20} />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            Order #{group.id.slice(0, 8)}
          </h1>
          <p className="mt-0.5 text-xs text-neutral-500">Payment and delivery updates</p>
        </div>
        <p className="ml-auto shrink-0 text-sm font-extrabold text-ink">
          {formatKobo(group.payable_kobo)}
        </p>
      </header>

      <OrderPaymentStatus
        orderId={group.id}
        userId={user.id}
        initialStatus={paymentStatus}
        reference={reference}
        deliveryPin={deliveryPin}
        orderStatus={orderStatus || (paymentStatus === 'paid' ? 'paid' : 'payment_pending')}
        preparationOrders={(orders || []).map((order) => ({
          id: order.id,
          status: order.status,
          accepted_at: order.accepted_at,
          prep_time_minutes: order.prep_time_minutes,
        })) satisfies PreparationOrder[]}
        items={items}
        chatClosed={chatClosed}
      />
    </div>
  );
}
