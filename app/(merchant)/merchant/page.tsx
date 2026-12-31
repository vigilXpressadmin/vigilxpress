'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock3, ShieldAlert, ShoppingBag, Store, UtensilsCrossed, Wallet, ArrowRight } from 'lucide-react';
import { Button, Card, ErrorState, Skeleton, StatusChip } from '@/components/ui/design-system';
import { MerchantOnboardingForm, type OnboardingInitialData } from '@/components/merchant/merchant-onboarding-form';
import { useUserSession } from '@/lib/auth/use-user-session';
import { SITE } from '@/lib/site';

interface DashboardState {
  loading: boolean;
  error: string | null;
  memberRole: 'owner' | 'staff';
  merchant: {
    id: string;
    business_name: string;
    approval_status: string;
    category: string | null;
    town: string | null;
    address: string | null;
    phone: string | null;
    whatsapp_number: string | null;
    rejection_reason: string | null;
    is_demo?: boolean;
  } | null;
  store: {
    is_open: boolean;
    busy_mode: boolean;
  } | null;
  onboardingInitial?: OnboardingInitialData;
  counts: { newCount: number; preparingCount: number; readyCount: number };
}

export default function MerchantDashboard() {
  const { user } = useUserSession();
  const [showEditForm, setShowEditForm] = useState(false);
  const [state, setState] = useState<DashboardState>({
    loading: true,
    error: null,
    memberRole: 'owner',
    merchant: null,
    store: null,
    counts: { newCount: 0, preparingCount: 0, readyCount: 0 },
  });

  const loadDashboard = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const ctxRes = await fetch('/api/merchant/context', { cache: 'no-store' });
      if (ctxRes.ok) {
        const ctxJson = await ctxRes.json();
        let counts = { newCount: 0, preparingCount: 0, readyCount: 0 };
        if (ctxJson.merchant?.approval_status === 'approved') {
          const ordersRes = await fetch('/api/merchant/orders', { cache: 'no-store' });
          if (ordersRes.ok) {
            const ordersJson = await ordersRes.json();
            const list = ordersJson.orders || [];
            counts = {
              newCount: list.filter((o: { status: string }) => o.status === 'paid').length,
              preparingCount: list.filter((o: { status: string }) => o.status === 'accepted' || o.status === 'preparing').length,
              readyCount: list.filter((o: { status: string }) => o.status === 'ready_for_pickup' || o.status === 'rider_assigned').length,
            };
          }
        }
        setState({
          loading: false,
          error: null,
          memberRole: ctxJson.memberRole || 'owner',
          merchant: ctxJson.merchant,
          store: ctxJson.store,
          counts,
        });
        return;
      }

      // If no approved/linked merchant yet, check onboarding endpoint
      const onbRes = await fetch('/api/merchant/onboarding', { cache: 'no-store' });
      if (!onbRes.ok) {
        const err = await onbRes.json().catch(() => ({}));
        setState((prev) => ({
          ...prev,
          loading: false,
          error: err.error || 'Could not load your store workspace.',
        }));
        return;
      }
      const onbJson = await onbRes.json();
      setState({
        loading: false,
        error: null,
        memberRole: onbJson.isStaffOnly ? 'staff' : 'owner',
        merchant: onbJson.merchant || null,
        store: null,
        onboardingInitial: onbJson.merchant
          ? {
              ...onbJson.merchant,
              hours: onbJson.hours || [],
              bankAccount: onbJson.bankAccount || null,
            }
          : undefined,
        counts: { newCount: 0, preparingCount: 0, readyCount: 0 },
      });
    } catch {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: 'Could not reach the server. Check your internet connection.',
      }));
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    loadDashboard();
  }, [user, loadDashboard]);

  if (!user) return null;

  if (state.loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-80" />
        <div className="grid gap-4 sm:grid-cols-3 pt-2">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (state.error) {
    return <ErrorState title="Could not open your store" description={state.error} onRetry={loadDashboard} />;
  }

  const approvalStatus = state.merchant?.approval_status;

  // 1) No store submitted yet (new merchant owner) -> onboarding form
  if (!state.merchant && state.memberRole === 'owner') {
    return (
      <MerchantOnboardingForm
        onSubmitted={() => {
          setShowEditForm(false);
          loadDashboard();
        }}
      />
    );
  }

  // 2) Rejected -> allow editing & resubmitting
  if ((approvalStatus === 'rejected' && showEditForm) && state.memberRole === 'owner') {
    return (
      <MerchantOnboardingForm
        initial={state.onboardingInitial || state.merchant || undefined}
        onSubmitted={() => {
          setShowEditForm(false);
          loadDashboard();
        }}
      />
    );
  }

  // 3) Pending / Rejected / Suspended approval gate
  if (approvalStatus && approvalStatus !== 'approved') {
    const isRejected = approvalStatus === 'rejected';
    return (
      <Card className="mx-auto max-w-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-start gap-4">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-500/10 text-brand-700">
            <Store size={24} />
          </div>
          <div className="space-y-2">
            <StatusChip status={approvalStatus} />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
              {isRejected ? 'Your application needs an update' : 'Pending approval'}
            </h1>
            <p className="text-sm text-neutral-600 leading-relaxed">
              {isRejected
                ? 'We could not approve your store yet. Please update your details and submit again.'
                : `We received ${state.merchant?.business_name || 'your store'}. Our team is checking your details. You cannot receive orders until approved.`}
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-soft/60 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <Clock3 size={16} className="text-brand-600" />
              Status
            </div>
            <p className="mt-1.5 text-sm text-neutral-600 capitalize">{approvalStatus.replace('_', ' ')}</p>
          </div>

          <div className="rounded-2xl border border-line bg-soft/60 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-ink">
              <ShieldAlert size={16} className="text-amber-600" />
              Need help?
            </div>
            <p className="mt-1.5 text-sm text-neutral-600">
              Email <a className="font-semibold text-brand-700 underline" href={`mailto:${SITE.email}`}>{SITE.email}</a>
            </p>
          </div>
        </div>

        {isRejected && state.memberRole === 'owner' && (
          <Button type="button" onClick={() => setShowEditForm(true)}>
            Update &amp; resubmit details
          </Button>
        )}
      </Card>
    );
  }

  // 4) Approved merchant dashboard
  const isStaff = state.memberRole === 'staff';
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <StatusChip status={state.store?.is_open ? 'approved' : 'cancelled'} />
            <span className="text-xs font-bold text-neutral-500">
              {state.store?.is_open ? 'Store Open' : 'Store Closed'}
            </span>
            {state.store?.busy_mode && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                Busy mode
              </span>
            )}
            {state.merchant?.is_demo && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-950 border border-amber-300">
                Demo store
              </span>
            )}
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
            {state.merchant?.business_name}
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            {state.merchant?.town ? `${state.merchant.town}, Ogun State` : 'Live store console'}
            {isStaff ? ' · Staff access' : ''}
          </p>
        </div>

        <Link href="/merchant/orders" className="no-underline">
          <Button type="button" className="w-full sm:w-auto">
            <ShoppingBag size={18} />
            Open Orders
            <ArrowRight size={16} />
          </Button>
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">New orders</p>
          <p className="mt-2 text-3xl font-extrabold text-ink">{state.counts.newCount}</p>
          <p className="mt-1 text-xs text-neutral-500">Waiting to be accepted</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">Preparing</p>
          <p className="mt-2 text-3xl font-extrabold text-ink">{state.counts.preparingCount}</p>
          <p className="mt-1 text-xs text-neutral-500">In your kitchen now</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-neutral-500">Ready</p>
          <p className="mt-2 text-3xl font-extrabold text-ink">{state.counts.readyCount}</p>
          <p className="mt-1 text-xs text-neutral-500">Waiting for rider pickup</p>
        </Card>
      </div>

      <div className={`grid gap-3 ${isStaff ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
        <Link href="/merchant/products" className="no-underline">
          <Card className="flex min-h-16 items-center gap-3 p-4 hover:border-brand-400 transition">
            <UtensilsCrossed size={20} className="text-brand-600" />
            <div>
              <p className="text-sm font-bold text-ink">Menu</p>
              <p className="text-xs text-neutral-500">Toggle sold out or edit items</p>
            </div>
          </Card>
        </Link>
        {!isStaff && (
          <Link href="/merchant/wallet" className="no-underline">
            <Card className="flex min-h-16 items-center gap-3 p-4 hover:border-brand-400 transition">
              <Wallet size={20} className="text-brand-600" />
              <div>
                <p className="text-sm font-bold text-ink">Earnings</p>
                <p className="text-xs text-neutral-500">Sales, fees &amp; payouts</p>
              </div>
            </Card>
          </Link>
        )}
        <Link href="/merchant/settings" className="no-underline">
          <Card className="flex min-h-16 items-center gap-3 p-4 hover:border-brand-400 transition">
            <Store size={20} className="text-brand-600" />
            <div>
              <p className="text-sm font-bold text-ink">Store</p>
              <p className="text-xs text-neutral-500">Hours, open &amp; busy mode</p>
            </div>
          </Card>
        </Link>
      </div>
    </div>
  );
}
