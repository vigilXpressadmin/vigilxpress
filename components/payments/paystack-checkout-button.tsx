'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CreditCard, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/toast';
import { LiquidWaveSpinner } from '@/components/ui/spinner-10';

interface PaystackCheckoutButtonProps {
  orderId: string;
}

export function PaystackCheckoutButton({ orderId }: PaystackCheckoutButtonProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestInFlight = useRef(false);
  const { showToast } = useToast();

  async function handlePay() {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setLoading(true);
    setError('');

    try {
      const response = await fetch('/api/payments/initialize-existing-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      const data = await response.json() as {
        authorization_url?: string;
        error?: string;
        code?: string;
      };
      if (!response.ok || typeof data.authorization_url !== 'string') {
        throw new Error(data.error || "We couldn't start your payment. Please try again.");
      }
      window.location.assign(data.authorization_url);
    } catch (caught) {
      const message = caught instanceof Error
        ? caught.message
        : "We couldn't start your payment. Please try again.";
      setError(message);
      setLoading(false);
      requestInFlight.current = false;
      showToast(message, 'error');
    }
  }

  return (
    <div className="space-y-3">
      {error && (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-5 text-amber-950">
          <p>{error}</p>
          {error.includes('valid email') && (
            <Link href="/account" className="mt-1 inline-block font-bold underline">
              Update your account
            </Link>
          )}
        </div>
      )}
      <button
        type="button"
        disabled={loading}
        onClick={() => void handlePay()}
        className="btn-primary flex min-h-12 w-full items-center justify-center gap-2 py-3.5 text-sm font-black shadow-md shadow-brand-500/20 disabled:opacity-60"
      >
        {loading ? (
          <>
            <LiquidWaveSpinner size="sm" hideText />
            <span>Taking you to Paystack...</span>
          </>
        ) : (
          <>
            <CreditCard size={16} />
            <span>Pay now</span>
          </>
        )}
      </button>
      <div className="flex items-center justify-center gap-1.5 text-[11px] text-neutral-500">
        <ShieldCheck size={13} className="text-ok" />
        <span>Secure checkout hosted by Paystack</span>
      </div>
    </div>
  );
}
