'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { CreditCard, CheckCircle2, ShieldCheck } from 'lucide-react';
import { triggerPaystackPayment, type PaystackTransactionResult } from '@/lib/payments/paystack-client';
import { useToast } from '@/components/ui/toast';
import { LiquidWaveSpinner } from '@/components/ui/spinner-10';

interface PaystackCheckoutButtonProps {
  orderGroupId: string;
  accessCode?: string;
  reference?: string;
  onPaid?: () => void;
}

export function PaystackCheckoutButton({
  orderGroupId,
  accessCode: propAccessCode,
  reference: propReference,
  onPaid,
}: PaystackCheckoutButtonProps) {
  const isTestMode = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY?.startsWith('pk_test_') ?? false;
  const [accessCode, setAccessCode] = useState(propAccessCode || '');
  const [reference, setReference] = useState(propReference || '');
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [initializing, setInitializing] = useState(!propAccessCode);
  const [initializationError, setInitializationError] = useState<'EMAIL_INVALID' | 'INITIALIZATION_FAILED' | null>(null);
  const [message, setMessage] = useState('');
  const [paid, setPaid] = useState(false);
  const [deliveryPin, setDeliveryPin] = useState<string | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    if (propAccessCode) {
      setAccessCode(propAccessCode);
      setInitializationError(null);
    }
    if (propReference) setReference(propReference);
  }, [propAccessCode, propReference]);

  // If no accessCode is supplied, initialize with our backend API
  useEffect(() => {
    if (accessCode || !orderGroupId) return;

    let isMounted = true;
    async function initPayment() {
      setInitializing(true);
      setInitializationError(null);
      try {
        const res = await fetch('/api/payments/initialize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderGroupId }),
        });
        const data = await res.json();
        if (!res.ok || !data.success || typeof data.accessCode !== 'string') {
          if (isMounted) {
            setInitializationError(data.code === 'EMAIL_INVALID' ? 'EMAIL_INVALID' : 'INITIALIZATION_FAILED');
          }
        } else if (isMounted) {
          setAccessCode(data.accessCode);
          setReference(data.reference);
        }
      } catch {
        if (isMounted) setInitializationError('INITIALIZATION_FAILED');
      } finally {
        if (isMounted) setInitializing(false);
      }
    }

    initPayment();
    return () => {
      isMounted = false;
    };
  }, [accessCode, orderGroupId]);

  const verifyPayment = async (txnReference: string) => {
    setVerifying(true);
    setMessage('Verifying payment with Paystack servers…');

    try {
      const res = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: txnReference,
          orderGroupId,
        }),
      });

      const data = await res.json();

      if (data.success && data.status === 'paid') {
        setPaid(true);
        setDeliveryPin(typeof data.deliveryPin === 'string' ? data.deliveryPin : null);
        setMessage('Payment confirmed! Order status updated to Paid.');
        showToast('Payment successful! Order confirmed.', 'success');
        onPaid?.();
      } else {
        setMessage(data.message || 'Payment verification pending. Please check order status.');
        showToast('Payment status: ' + (data.status || 'pending'), 'info');
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Error verifying transaction';
      setMessage(errMsg);
      showToast(errMsg, 'error');
    } finally {
      setVerifying(false);
      setLoading(false);
    }
  };

  const handlePay = async () => {
    if (!accessCode) return;
    setLoading(true);
    setMessage('Opening Paystack checkout modal…');

    try {
      await triggerPaystackPayment({
        accessCode,
        reference: reference || undefined,
        onSuccess: (result: PaystackTransactionResult) => {
          verifyPayment(result.reference || reference);
        },
        onCancel: () => {
          setLoading(false);
          setMessage('Transaction cancelled by user.');
        },
        onError: (err: unknown) => {
          setLoading(false);
          const errMsg = err instanceof Error ? err.message : 'Paystack modal error';
          setMessage(errMsg);
          showToast(errMsg, 'error');
        },
      });
    } catch (err: unknown) {
      setLoading(false);
      const errMsg = err instanceof Error ? err.message : 'Unable to launch Paystack popup';
      setMessage(errMsg);
      showToast(errMsg, 'error');
    }
  };

  if (paid) {
    return (
      <div className="p-4 rounded-2xl bg-ok/10 border border-ok/30 text-ok text-center space-y-1">
        <CheckCircle2 size={24} className="mx-auto text-ok" />
        <p className="text-sm font-extrabold">Payment Complete</p>
        <p className="text-xs text-neutral-600">Your order is now being processed.</p>
        {deliveryPin && (
          <p className="text-sm font-bold">
            Delivery PIN: <span className="font-mono tracking-widest">{deliveryPin}</span>
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2.5">
      <button
        type="button"
        disabled={loading || verifying || initializing || !accessCode}
        onClick={handlePay}
        className="btn-primary w-full py-3.5 shadow-md shadow-brand-500/20 flex items-center justify-center gap-2 text-sm font-black disabled:opacity-50"
      >
        {loading || verifying || initializing ? (
          <>
            <LiquidWaveSpinner size="sm" hideText />
            <span>
              {verifying ? 'Verifying payment…' : initializing ? 'Preparing secure payment…' : 'Connecting to Paystack…'}
            </span>
          </>
        ) : (
          <>
            <CreditCard size={16} />
            <span>Pay with Paystack</span>
            {isTestMode && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                Test mode
              </span>
            )}
          </>
        )}
      </button>

      <div className="flex items-center justify-center gap-1.5 text-[11px] text-neutral-500">
        <ShieldCheck size={13} className="text-ok" />
        <span>Secured 256-bit payment by Paystack</span>
      </div>

      {message && (
        <p className="text-center text-xs text-neutral-600 bg-neutral-100 p-2 rounded-lg">
          {message}
        </p>
      )}
      {initializationError && (
        <p role="alert" className="text-center text-xs text-neutral-600 bg-neutral-100 p-2 rounded-lg">
          {initializationError === 'EMAIL_INVALID' ? (
            <>
              Your account needs a valid email before you can pay{' '}
              <Link href="/account" className="font-bold underline">Go to your profile</Link>
            </>
          ) : (
            "We couldn't initialize your payment. Please try again later."
          )}
        </p>
      )}
    </div>
  );
}
