import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

// Base delivery fee per kitchen (₦800 = 80000 kobo)
const BASE_DELIVERY_FEE_KOBO = 80000;
// Fixed platform service fee (₦350 = 35000 kobo)
const PLATFORM_SERVICE_FEE_KOBO = 35000;

async function withTimeout<T>(
  operation: PromiseLike<T>,
  timeoutMs: number
): Promise<T | null> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timeoutId = setTimeout(() => resolve(null), timeoutMs);
  });

  try {
    return await Promise.race([Promise.resolve(operation), timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function POST(request: NextRequest) {
  let gatewayTimeout: AbortSignal | undefined;
  try {
    const body = await request.json();
    const { address, items, orderGroupId: existingOrderGroupId } = body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'Cart items are required' }, { status: 400 });
    }

    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll() {},
        },
      }
    );

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const customerId = user?.id || 'guest-' + crypto.randomUUID();
    const customerEmail = (user?.email || body.email || '').trim();

    if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return NextResponse.json(
        { error: 'A valid email address is required to process Paystack payment. Please sign in or provide a valid email.' },
        { status: 400 }
      );
    }

    // 1. Calculate authoritative totals
    const subtotalKobo = items.reduce(
      (sum: number, it: { priceKobo?: number; qty?: number }) =>
        sum + (it.priceKobo || 0) * (it.qty || 1),
      0
    );

    const uniqueMerchants = Array.from(
      new Set(items.map((it: { merchantId?: string }) => it.merchantId || 'default-store'))
    );
    const deliveryFeeKobo = uniqueMerchants.length * BASE_DELIVERY_FEE_KOBO;
    const serviceFeeKobo = PLATFORM_SERVICE_FEE_KOBO;
    const totalKobo = subtotalKobo + deliveryFeeKobo + serviceFeeKobo;

    const orderGroupId = existingOrderGroupId || crypto.randomUUID();
    const reference = `VX-${orderGroupId.slice(0, 8)}-${Date.now()}`;

    // 2. Call Paystack Initialize API
    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    const publicKey = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY;
    const secretMode = paystackSecret?.startsWith('sk_test_')
      ? 'test'
      : paystackSecret?.startsWith('sk_live_')
        ? 'live'
        : null;
    const publicMode = publicKey?.startsWith('pk_test_')
      ? 'test'
      : publicKey?.startsWith('pk_live_')
        ? 'live'
        : null;

    if (!paystackSecret || !publicKey || !secretMode || !publicMode || secretMode !== publicMode) {
      return NextResponse.json({ error: 'payment_configuration_error' }, { status: 500 });
    }

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
    if (!siteUrl && process.env.NODE_ENV !== 'development') {
      return NextResponse.json({ error: 'payment_configuration_error' }, { status: 500 });
    }
    const callbackUrl = `${siteUrl || 'http://localhost:3000'}/account`;

    gatewayTimeout = AbortSignal.timeout(12_000);
    const paystackResponse = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: customerEmail,
        amount: totalKobo,
        reference,
        callback_url: callbackUrl,
        metadata: {
          orderGroupId,
          customerId,
          address: address || {},
          itemsCount: items.length,
          custom_fields: [
            { display_name: 'Order Group ID', variable_name: 'order_group_id', value: orderGroupId },
            { display_name: 'Platform', variable_name: 'platform', value: 'VigilXpress' },
          ],
        },
        currency: 'NGN',
      }),
      signal: gatewayTimeout,
    });

    const paystackData = await paystackResponse.json();

    if (!paystackResponse.ok || !paystackData.status) {
      return NextResponse.json(
        { error: paystackData.message || 'Failed to initialize Paystack transaction' },
        { status: 400 }
      );
    }

    const accessCode = paystackData.data.access_code;
    const authorizationUrl = paystackData.data.authorization_url;

    // 3. Persist order in Supabase defensively (do not fail transaction if table migration is pending)
    if (user?.id) {
      try {
        const groupResult = await withTimeout(
          supabase.from('order_groups').upsert({
            id: orderGroupId,
            customer_id: user.id,
            status: 'payment_pending',
            idempotency_key: `og-${orderGroupId}-${reference}`,
            delivery_address: address || {},
            payable_kobo: totalKobo,
            currency: 'NGN',
          }),
          4000
        );

        if (!groupResult || groupResult.error) {
          console.warn('Initialize payment: order_groups upsert did not complete');
        } else {
          try {
            const paymentResult = await withTimeout(
              supabase.from('payments').upsert({
                order_group_id: orderGroupId,
                provider: 'paystack',
                reference,
                access_code: accessCode,
                amount_kobo: totalKobo,
                currency: 'NGN',
                status: 'initialized',
                idempotency_key: `pay-${orderGroupId}-${reference}`,
              }),
              4000
            );
            if (!paymentResult || paymentResult.error) {
              console.warn('Initialize payment: payments upsert did not complete');
            }
          } catch {
            console.warn('Initialize payment: payments upsert did not complete');
          }
        }
      } catch {
        console.warn('Initialize payment: order_groups upsert did not complete');
      }
    }

    return NextResponse.json({
      success: true,
      orderGroupId,
      accessCode,
      reference,
      authorizationUrl,
      amountKobo: totalKobo,
    });
  } catch (error: unknown) {
    if (gatewayTimeout?.aborted) {
      return NextResponse.json({ error: 'payment_gateway_timeout' }, { status: 504 });
    }
    const message = error instanceof Error ? error.message : 'Unexpected payment error';
    console.error('Initialize payment error:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
