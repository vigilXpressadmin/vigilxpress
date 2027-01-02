import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  customerEmailSchema,
  parsePaystackInitialization,
} from '@/lib/payments/payment-initialize.mjs';

const requestSchema = z.object({
  orderId: z.string().uuid(),
});

function logPaymentFailure(code: string) {
  console.error(`[payments/initialize-existing-order] ${code}`);
}

function getCallbackOrigin(request: NextRequest) {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return new URL(configuredUrl || request.url).origin;
}

export async function POST(request: NextRequest) {
  let orderId: string | undefined;
  try {
    const { user } = await requireRole('customer');
    const email = typeof user.email === 'string' ? user.email.trim() : '';
    if (!customerEmailSchema.safeParse(email).success) {
      return NextResponse.json({
        error: 'Your account needs a valid email before you can pay',
        code: 'EMAIL_INVALID',
        retryable: false,
      }, { status: 400 });
    }

    let input: z.infer<typeof requestSchema>;
    try {
      input = requestSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: 'A valid order is required.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
    }
    orderId = input.orderId;

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return NextResponse.json({ error: 'Payment service is not configured.' }, { status: 500 });
    }

    const admin = createAdminClient();
    const { data: allowed, error: rateLimitError } = await admin.rpc('consume_api_rate_limit', {
      p_bucket: `payments:initialize:${user.id}`,
      p_limit: 5,
      p_window_seconds: 60,
    });
    if (rateLimitError) throw new Error(`Unable to check payment rate limit: ${rateLimitError.message}`);
    if (allowed !== true) {
      return NextResponse.json({ error: 'Too many payment attempts. Try again shortly.' }, {
        status: 429,
        headers: { 'Retry-After': '60' },
      });
    }

    const { data: group, error: groupError } = await admin
      .from('order_groups')
      .select('id, customer_id, status, payable_kobo, currency, delivery_fee_kobo, service_fee_kobo')
      .eq('id', input.orderId)
      .eq('customer_id', user.id)
      .maybeSingle();
    if (groupError) throw new Error(`Unable to load checkout order: ${groupError.message}`);
    if (!group || group.status !== 'payment_pending') {
      return NextResponse.json({ error: 'This order is not available for payment.' }, { status: 404 });
    }
    if (
      !Number.isSafeInteger(group.payable_kobo)
      || group.payable_kobo <= 0
      || group.currency !== 'NGN'
      || !Number.isSafeInteger(group.delivery_fee_kobo)
      || !Number.isSafeInteger(group.service_fee_kobo)
    ) {
      return NextResponse.json({
        error: 'The saved order total is not available for payment.',
        code: 'FEES_UNAVAILABLE',
      }, { status: 503 });
    }

    const { data: paidPayment, error: paidPaymentError } = await admin
      .from('payments')
      .select('id')
      .eq('order_group_id', group.id)
      .eq('status', 'paid')
      .limit(1)
      .maybeSingle();
    if (paidPaymentError) throw new Error(`Unable to check saved payment status: ${paidPaymentError.message}`);
    if (paidPayment) {
      return NextResponse.json({ error: 'This order has already been paid.' }, { status: 409 });
    }

    const { data: orders, error: ordersError } = await admin
      .from('orders')
      .select('id, status, store_id, subtotal_kobo')
      .eq('order_group_id', group.id);
    if (ordersError) throw new Error(`Unable to check saved order items: ${ordersError.message}`);
    if (!orders?.length || orders.some((order) => order.status !== 'payment_pending')) {
      return NextResponse.json({ error: 'This order is no longer available for payment.' }, { status: 409 });
    }

    const { data: orderItems, error: itemsError } = await admin
      .from('order_items')
      .select('order_id, product_id, unit_price_kobo, quantity, total_kobo')
      .in('order_id', orders.map((order) => order.id));
    if (itemsError) throw new Error(`Unable to check saved order items: ${itemsError.message}`);
    if (!orderItems?.length) {
      return NextResponse.json({ error: 'This order has no payable items.' }, { status: 409 });
    }

    const itemTotals = new Map<string, number>();
    for (const item of orderItems) {
      if (
        !Number.isSafeInteger(item.quantity)
        || item.quantity <= 0
        || item.total_kobo !== item.unit_price_kobo * item.quantity
      ) {
        return NextResponse.json({ error: 'Saved order totals could not be verified.' }, { status: 409 });
      }
      itemTotals.set(item.order_id, (itemTotals.get(item.order_id) || 0) + item.total_kobo);
    }
    if (
      orders.some((order) => itemTotals.get(order.id) !== order.subtotal_kobo)
      || orders.reduce((sum, order) => sum + order.subtotal_kobo, 0)
        + group.delivery_fee_kobo
        + group.service_fee_kobo !== group.payable_kobo
    ) {
      return NextResponse.json({ error: 'Saved order totals could not be verified.' }, { status: 409 });
    }

    const storeIds = [...new Set(orders.map((order) => order.store_id))];
    const productIds = [...new Set(orderItems.map((item) => item.product_id))];
    const { data: stores, error: storesError } = await admin
      .from('stores')
      .select('id, merchant_id, is_open, is_approved, is_demo')
      .in('id', storeIds);
    if (storesError) throw new Error(`Unable to re-check saved order stores: ${storesError.message}`);
    if (!stores || stores.length !== storeIds.length || stores.some((store) => !store.is_open || !store.is_approved || store.is_demo)) {
      return NextResponse.json({ error: 'A store on this order is no longer accepting orders.' }, { status: 409 });
    }

    const merchantIds = [...new Set(stores.map((store) => store.merchant_id))];
    const { data: merchants, error: merchantsError } = await admin
      .from('merchants')
      .select('id, approval_status, is_demo')
      .in('id', merchantIds);
    if (merchantsError) throw new Error(`Unable to re-check saved order merchants: ${merchantsError.message}`);
    if (
      !merchants
      || merchants.length !== merchantIds.length
      || merchants.some((merchant) => merchant.approval_status !== 'approved' || merchant.is_demo)
    ) {
      return NextResponse.json({ error: 'A store on this order is no longer available.' }, { status: 409 });
    }

    const { data: products, error: productsError } = await admin
      .from('products')
      .select('id, store_id, is_available, is_demo')
      .in('id', productIds);
    if (productsError) throw new Error(`Unable to re-check saved order products: ${productsError.message}`);
    if (
      !products
      || products.length !== productIds.length
      || products.some((product) => !product.is_available || product.is_demo)
      || orderItems.some((item) => {
        const order = orders.find((candidate) => candidate.id === item.order_id);
        const product = products.find((candidate) => candidate.id === item.product_id);
        return !order || !product || order.store_id !== product.store_id;
      })
    ) {
      return NextResponse.json({ error: 'An item on this order is no longer available.' }, { status: 409 });
    }

    const reference = `VX-${crypto.randomUUID().replaceAll('-', '').slice(0, 24).toUpperCase()}`;
    const { data: payment, error: insertError } = await admin
      .from('payments')
      .insert({
        order_group_id: group.id,
        provider: 'paystack',
        method: 'paystack',
        reference,
        amount_kobo: group.payable_kobo,
        currency: 'NGN',
        status: 'pending',
        idempotency_key: `pay:${reference}`,
      })
      .select('id')
      .single();
    if (insertError) throw new Error(`Unable to save pending payment: ${insertError.message}`);

    let response: Response;
    try {
      const origin = getCallbackOrigin(request);
      const callbackUrl = new URL(
        `/orders/${group.id}?reference=${encodeURIComponent(reference)}`,
        origin
      ).toString();
      response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email,
          amount: group.payable_kobo,
          currency: 'NGN',
          reference,
          metadata: { order_id: group.id },
          callback_url: callbackUrl,
        }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      logPaymentFailure('PAYSTACK_UNREACHABLE');
      return NextResponse.json({
        error: "We couldn't connect to Paystack. Your order is saved; try again.",
        code: 'PAYSTACK_UNREACHABLE',
        retryable: true,
        orderId: group.id,
      }, { status: 502 });
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const initialized = parsePaystackInitialization(payload, reference);
    if (!response.ok || !initialized) {
      const { error: updateError } = await admin
        .from('payments')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('id', payment.id)
        .eq('status', 'pending');
      if (updateError) throw new Error(`Paystack initialization failed and payment status could not be recorded: ${updateError.message}`);
      logPaymentFailure('PAYSTACK_REJECTED');
      return NextResponse.json({
        error: "Paystack couldn't accept the payment request. Please try again.",
        code: 'PAYSTACK_REJECTED',
        retryable: false,
        orderId: group.id,
      }, { status: 502 });
    }

    const { error: saveError } = await admin
      .from('payments')
      .update({ access_code: initialized.access_code, updated_at: new Date().toISOString() })
      .eq('id', payment.id)
      .eq('status', 'pending');
    if (saveError) throw new Error(`Paystack initialized but the payment record could not be saved: ${saveError.message}`);

    return NextResponse.json({
      success: true,
      orderId: group.id,
      reference,
      authorization_url: initialized.authorization_url,
    });
  } catch (error) {
    const authResponse = roleErrorResponse(error);
    if (authResponse) return authResponse;
    logPaymentFailure('PAYMENT_INITIALIZATION_FAILED');
    return NextResponse.json({
      error: "We couldn't start checkout. Please contact support if this continues.",
      code: 'PAYMENT_INITIALIZATION_FAILED',
      retryable: false,
      ...(orderId ? { orderId } : {}),
    }, { status: 500 });
  }
}
