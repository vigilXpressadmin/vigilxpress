'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ShieldCheck,
  MapPin,
  CreditCard,
  ArrowLeft,
  AlertTriangle,
} from 'lucide-react';
import { useCart } from '@/lib/cart/use-cart';
import { formatKobo } from '@/lib/shared/money';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/toast';
import { LiquidWaveSpinner } from '@/components/ui/spinner-10';
import { GlassButton } from '@/components/ui/glass';
import { SITE } from '@/lib/site';

export default function CheckoutPage() {
  const router = useRouter();
  const {
    items,
    subtotalKobo,
    estimatedDeliveryFeeKobo,
    serviceFeeKobo,
    totalKobo,
    merchantGroups,
    pricingLoading,
    pricingError,
    retryPricing,
    clear,
  } = useCart();

  const { showToast } = useToast();

  const [address, setAddress] = useState({
    label: 'Home',
    line1: '',
    area: '',
    city: '',
    instructions: '',
  });

  const [loadingAuth, setLoadingAuth] = useState(true);
  const [retryOrderGroupId, setRetryOrderGroupId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [submissionError, setSubmissionError] = useState<{
    code: string;
    message: string;
    retryable: boolean;
  } | null>(null);
  const submissionInFlight = useRef(false);

  // Auth guard: redirect unauthenticated users to /login with return URL
  useEffect(() => {
    let isMounted = true;

    // Failsafe timeout: strictly dismiss loader after 3s so screen never gets stuck
    const failsafeTimer = setTimeout(() => {
      if (isMounted) {
        setLoadingAuth(false);
      }
    }, 3000);

    async function loadUserAndAddress() {
      try {
        const supabase = createClient();
        if (!supabase) {
          if (isMounted) {
            router.replace('/login?next=' + encodeURIComponent('/checkout'));
          }
          return;
        }

        const {
          data: { user: currentAuthUser },
        } = await supabase.auth.getUser();

        if (!currentAuthUser) {
          // Not logged in → redirect to login with return-to-checkout
          if (isMounted) {
            router.replace('/login?next=' + encodeURIComponent('/checkout'));
          }
          return;
        }

        // Attempt loading default saved address
        const { data: savedAddresses } = await supabase
          .from('customer_addresses')
          .select('*')
          .eq('customer_id', currentAuthUser.id)
          .order('is_default', { ascending: false })
          .limit(1);

        if (savedAddresses && savedAddresses.length > 0 && isMounted) {
          const def = savedAddresses[0];
          setAddress({
            label: def.label || 'Home',
            line1: def.line1 || '',
            area: def.area || '',
            city: def.city || '',
            instructions: def.instructions || '',
          });
        }
      } catch (err) {
        console.warn('Checkout: error loading saved address', err);
      } finally {
        if (isMounted) {
          clearTimeout(failsafeTimer);
          setLoadingAuth(false);
        }
      }
    }

    loadUserAndAddress();

    return () => {
      isMounted = false;
      clearTimeout(failsafeTimer);
    };
  }, [router]);

  async function handleCreateOrder() {
    if (submissionInFlight.current) return;

    if (!address.line1.trim()) {
      showToast('Please enter your street address for delivery', 'error');
      return;
    }
    if (!address.area.trim()) {
      showToast('Please enter your area or neighbourhood.', 'error');
      return;
    }
    if (!SITE.deliveryAreas.includes(address.city as (typeof SITE.deliveryAreas)[number])) {
      showToast(`Choose a current ${SITE.name} delivery area.`, 'error');
      return;
    }

    submissionInFlight.current = true;
    setSubmitting(true);
    setMessage('');
    setSubmissionError(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15_000);
    let phase: 'auth' | 'gateway' = 'auth';
    let redirecting = false;

    try {
      const supabase = createClient();
      const authResult = await Promise.race([
        supabase.auth.getUser(),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => reject(new DOMException('Checkout timed out', 'TimeoutError')),
            { once: true }
          );
        }),
      ]);
      const {
        data: { user: currentUser },
        error: authError,
      } = authResult;

      if (authError || !currentUser) {
        setSubmissionError({
          code: 'SIGN_IN_REQUIRED',
          message: 'We could not confirm your sign-in. Refresh the page and try again.',
          retryable: false,
        });
        return;
      }

      phase = 'gateway';

      const isRetry = Boolean(retryOrderGroupId);
      const res = await fetch(
        isRetry ? '/api/payments/initialize-existing-order' : '/api/payments/initialize',
        {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isRetry ? { orderId: retryOrderGroupId } : {
          address,
          items: items.map((item) => ({
            productId: item.productId,
            qty: item.qty,
          })),
        }),
        signal: controller.signal,
        }
      );

      const data = await res.json();

      if (!res.ok || !data.success || typeof data.orderId !== 'string' || typeof data.authorization_url !== 'string') {
        const retryable = data.retryable === true && data.code === 'PAYSTACK_UNREACHABLE';
        if (typeof data.orderId === 'string') {
          setRetryOrderGroupId(data.orderId);
        }
        setSubmissionError({
          code: typeof data.code === 'string' ? data.code : 'PAYMENT_INITIALIZATION_FAILED',
          message: typeof data.error === 'string'
            ? data.error
            : "We couldn't start checkout. Please contact support if this continues.",
          retryable,
        });
        return;
      }

      clear();
      setRetryOrderGroupId(data.orderId);
      setMessage('Taking you to Paystack...');
      redirecting = true;
      window.location.assign(data.authorization_url);
    } catch (err: unknown) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'TimeoutError')) {
        setSubmissionError({
          code: 'PAYMENT_INITIALIZATION_FAILED',
          message: 'Payment setup took too long. Check your account before trying again to avoid a duplicate order.',
          retryable: false,
        });
      } else if (phase === 'auth') {
        setSubmissionError({
          code: 'SIGN_IN_REQUIRED',
          message: 'We could not confirm your sign-in. Refresh the page and try again.',
          retryable: false,
        });
      } else {
        setSubmissionError({
          code: 'PAYMENT_INITIALIZATION_FAILED',
          message: "We couldn't start checkout. Please contact support if this continues.",
          retryable: false,
        });
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (!redirecting) {
        submissionInFlight.current = false;
        setSubmitting(false);
      }
    }
  }

  // Show full-screen loader while auth is resolving
  if (loadingAuth) {
    return (
      <div className="container-x pt-32 pb-20">
        <div className="card p-12 text-center max-w-md mx-auto bg-white shadow-xl flex flex-col items-center justify-center min-h-[220px]">
          <LiquidWaveSpinner size="md" words={['Verifying your session…']} />
        </div>
      </div>
    );
  }

  return (
    <div className="container-x px-4 pt-28 pb-20 sm:px-5">
      <div className="mb-6">
        <Link
          href="/cart"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-neutral-500 hover:text-ink transition-colors no-underline"
        >
          <ArrowLeft size={14} />
          <span>Back to Cart</span>
        </Link>
      </div>

      <div className="pb-6 border-b border-line/80">
        <span className="eb">Secure Checkout</span>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-ink tracking-tight">
          Delivery Address &amp; Payment
        </h1>
        <p className="mt-1 text-sm text-neutral-600">
          Orders are confirmed only after secure online payment via Paystack. Hand over your PIN once the food arrives.
        </p>
      </div>

      {items.length === 0 ? (
        <div className="card mt-10 p-10 text-center max-w-md mx-auto">
          <p className="text-sm text-neutral-500">Your cart is empty.</p>
          <Link href="/stores" className="btn-primary mt-4 inline-block no-underline">
            Browse stores
          </Link>
        </div>
      ) : (
        <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_400px]">
          {/* Left Form: Delivery Address */}
          <div className="space-y-6">
            <section className="card p-6 shadow-sm border border-line bg-white">
              <div className="flex items-center gap-2 mb-4 pb-3 border-b border-line/60">
                <MapPin size={18} className="text-brand-500" />
                <h2 className="font-extrabold text-lg text-ink">Delivery Address</h2>
              </div>



              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-neutral-600 mb-1">
                    Address Label
                  </label>
                  <input
                    className="input text-sm"
                    placeholder="e.g. Home, Office, Hostel"
                    value={address.label}
                    onChange={(e) => setAddress({ ...address, label: e.target.value })}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-600 mb-1">
                    Area / Neighborhood
                  </label>
                  <input
                    className="input text-sm"
                    placeholder="Enter your area"
                    value={address.area}
                    onChange={(e) => setAddress({ ...address, area: e.target.value })}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-neutral-600 mb-1">
                    Street Address / Landmark
                  </label>
                  <input
                    className="input text-sm"
                    placeholder="e.g. 14 Lalubu Street, opposite First Bank"
                    value={address.line1}
                    onChange={(e) => setAddress({ ...address, line1: e.target.value })}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-600 mb-1">City</label>
                  <select
                    className="input text-sm"
                    value={address.city}
                    onChange={(e) => setAddress({ ...address, city: e.target.value })}
                    required
                  >
                    <option value="">Choose a town</option>
                    {SITE.deliveryAreas.map((town) => <option key={town} value={town}>{town}</option>)}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-neutral-600 mb-1">
                    Rider Delivery Instructions (Optional)
                  </label>
                  <textarea
                    rows={2}
                    className="input text-sm"
                    placeholder="e.g. Call upon arrival at the security gate, black gate."
                    value={address.instructions}
                    onChange={(e) => setAddress({ ...address, instructions: e.target.value })}
                  />
                </div>
              </div>
            </section>

            {/* Handover Safety Notice */}
            <div className="p-4 rounded-2xl bg-soft border border-line flex items-center gap-3 text-xs text-neutral-600">
              <ShieldCheck size={20} className="text-brand-500 shrink-0" />
              <span>
                <strong>Secure PIN handover:</strong> You will receive a unique 4-digit PIN on confirmation. Riders do not carry cash; payment is digital and delivery is confirmed with your PIN.
              </span>
            </div>
          </div>

          {/* Right Column: Order Summary & Paystack Action */}
          <aside className="card h-fit p-4 shadow-md border border-line bg-white space-y-5 sm:p-6">
            <div className="flex items-center gap-2 pb-3 border-b border-line">
              <CreditCard size={18} className="text-brand-500" />
              <h3 className="font-extrabold text-lg text-ink">Order Items</h3>
            </div>

            {/* Kitchen breakdown */}
            <div className="space-y-4 max-h-60 overflow-y-auto pr-1">
              {merchantGroups.map((group) => (
                <div key={group.merchantId} className="space-y-1.5 text-xs">
                  <div className="font-black text-ink">{group.merchantName}</div>
                  {group.items.map((item) => (
                    <div
                      key={item.productId}
                      className="flex justify-between text-neutral-600 py-0.5"
                    >
                      <span className="truncate pr-2">
                        {item.qty} × {item.name}
                      </span>
                      <span className="font-semibold shrink-0">
                        {formatKobo(item.priceKobo * item.qty)}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="space-y-2.5 text-xs text-neutral-600 border-t border-line pt-4">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <strong className="text-ink">{formatKobo(subtotalKobo)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Estimated Delivery Fee</span>
                <strong className="text-right text-ink">
                  {pricingLoading ? 'Loading…' : pricingError ? 'Fees are shown at checkout' : formatKobo(estimatedDeliveryFeeKobo)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span>Platform Service Fee</span>
                <strong className="text-right text-ink">
                  {pricingLoading ? 'Loading…' : pricingError ? 'Fees are shown at checkout' : formatKobo(serviceFeeKobo)}
                </strong>
              </div>
              {pricingError && (
                <div role="alert" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                  <p>Checkout is paused until current fees can be loaded. {pricingError}</p>
                  <GlassButton
                    variant="ghost"
                    className="min-h-[44px] w-full"
                    disabled={pricingLoading}
                    onClick={retryPricing}
                  >
                    Retry
                  </GlassButton>
                </div>
              )}
              <div className="flex justify-between items-baseline text-base font-black text-ink pt-2 border-t border-line/60">
                <span>Total to Pay</span>
                <span className="text-right text-xl text-brand-600">
                  {pricingLoading ? 'Loading…' : pricingError ? 'Fees are shown at checkout' : formatKobo(totalKobo)}
                </span>
              </div>
            </div>

            {/* Payment Trigger Buttons */}
            <div>
              {submissionError && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="mb-3 rounded-xl border border-line bg-warn/10 p-3 font-sans text-sm leading-5 text-ink"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      size={16}
                      className="mt-0.5 shrink-0 text-amber-900"
                      aria-hidden="true"
                    />
                    <div>
                      <p>{submissionError.message}</p>
                      {submissionError.code === 'EMAIL_INVALID' && (
                        <Link href="/account" className="mt-1 inline-block font-bold underline">
                          Go to your profile
                        </Link>
                      )}
                    </div>
                  </div>
                  {submissionError.retryable && (
                    <GlassButton
                      variant="ghost"
                      className="mt-2 min-h-[44px] w-full"
                      disabled={submitting || pricingLoading || Boolean(pricingError)}
                      onClick={handleCreateOrder}
                    >
                      Try again
                    </GlassButton>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => void handleCreateOrder()}
                disabled={submitting || (!retryOrderGroupId && !items.length) || pricingLoading || Boolean(pricingError)}
                className="btn-primary flex min-h-12 w-full items-center justify-center gap-2 py-3.5 shadow-md shadow-brand-500/20 disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <LiquidWaveSpinner size="sm" hideText />
                    <span>Taking you to Paystack...</span>
                  </>
                ) : (
                  <span>{retryOrderGroupId ? 'Try payment again' : 'Pay securely with Paystack'}</span>
                )}
              </button>
              {retryOrderGroupId && (
                <Link
                  href={`/orders/${retryOrderGroupId}`}
                  className="mt-3 block text-center text-xs font-bold text-brand-700 underline"
                >
                  Open your saved order
                </Link>
              )}

              {message && <p className="mt-3 text-xs text-neutral-500 text-center">{message}</p>}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
