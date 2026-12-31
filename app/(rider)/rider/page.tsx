'use client';

import React, { useEffect, useState } from 'react';
import { ShieldAlert, Clock3, Bike } from 'lucide-react';
import { useUserSession } from '@/lib/auth/use-user-session';
import { useApplyModal } from '@/lib/partner-applications/apply-modal-context';
import { SITE } from '@/lib/site';
import { RiderAvailabilityCard } from '@/components/rider/rider-availability-card';
import { Skeleton } from '@/components/ui/design-system';

interface RiderAccessState {
  canGoOnline: boolean;
  approvalStatus: string | null;
}

export default function RiderDashboard() {
  const { user } = useUserSession();
  const { openApplyModal } = useApplyModal();
  const [access, setAccess] = useState<RiderAccessState | null>(null);
  const [loadingAccess, setLoadingAccess] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadAccess() {
      try {
        const response = await fetch('/api/rider/availability', { cache: 'no-store' });
        const result = await response.json();
        if (active && response.ok) {
          setAccess({
            canGoOnline: result.canGoOnline === true,
            approvalStatus: typeof result.approvalStatus === 'string' ? result.approvalStatus : null,
          });
        }
      } finally {
        if (active) setLoadingAccess(false);
      }
    }
    if (user) void loadAccess();
    return () => {
      active = false;
    };
  }, [user]);

  if (!user) {
    return null;
  }

  if (loadingAccess) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
    );
  }

  if (!access?.canGoOnline) {
    const status = access?.approvalStatus;
    const isPending = status === 'pending' || status === 'contacted';
    const isRejected = status === 'rejected';
    const isSuspendedRole = status === 'approved' && !user.roles.includes('rider');
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="card space-y-4 p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-500/10 text-brand-600">
              <Bike size={22} />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">Rider access</p>
              <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink">
                {isPending ? 'Your rider application is in review' : isRejected ? 'Your rider application needs an update' : isSuspendedRole ? 'Rider access is inactive' : 'Apply to deliver'}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-neutral-600">
                {isPending
                  ? `Your application is linked to this account and is awaiting review from ${SITE.name}. You can still order as a customer.`
                  : isRejected
                    ? 'Your application was not approved. You can submit a new request from this account.'
                    : isSuspendedRole
                      ? 'Your customer access is unchanged. Contact support if you believe rider access should be restored.'
                      : 'Use your customer account to apply. Approval adds rider access without creating another account.'}
              </p>
            </div>
          </div>
          {(isRejected || (!status && !isSuspendedRole)) && (
            <button type="button" onClick={() => openApplyModal('rider')} className="min-h-12 w-full rounded-xl bg-brand-500 px-5 py-3 font-bold text-ink hover:bg-brand-400 sm:w-auto">
              {isRejected ? 'Apply again' : 'Start rider application'}
            </button>
          )}
          <div className="flex items-start gap-3 rounded-xl border border-line bg-soft/60 p-4 text-sm text-neutral-600">
            <Clock3 size={18} className="mt-0.5 shrink-0 text-brand-500" />
            <span>{isPending ? 'You will be notified after the application review.' : isSuspendedRole ? 'You can switch to Customer from the account menu and keep ordering.' : 'You can keep ordering as a customer while your rider application is reviewed.'}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
          Rider dashboard
        </h1>
        <p className="mt-1 text-sm text-neutral-600">
          Your rider access is active. Manage availability here; dispatch and earnings tools will appear when those workflows are connected.
        </p>
      </div>

      <RiderAvailabilityCard />

      <div className="card p-6">
        <p className="text-sm text-neutral-600">
          No rider job or payout data is available yet. This rider account is active, but the remaining rider workflow is not connected to live platform data.
        </p>
      </div>
    </div>
  );
}
