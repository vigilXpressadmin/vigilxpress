'use client';

import React from 'react';
import { ShieldAlert, Clock3, Store } from 'lucide-react';
import { useUserSession } from '@/lib/auth/use-user-session';

export default function MerchantDashboard() {
  const { user } = useUserSession();

  if (!user) {
    return null;
  }

  const isApprovalPending = user.approvalStatus === 'pending';
  const isRejected = user.approvalStatus === 'rejected';
  const isRequestedMerchant = user.requestedRole === 'merchant';

  if (isRequestedMerchant && (isApprovalPending || isRejected)) {
    return (
      <div className="space-y-6">
        <div className="card p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-600">
              <Store size={22} />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">
                Merchant access
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
                {isRejected ? 'Merchant application needs attention' : 'Your merchant application is under review'}
              </h1>
              <p className="text-sm text-neutral-600">
                {isRejected
                  ? 'Your merchant request was not approved on the current review. Please review the rejection notes and re-submit the required details when ready.'
                  : 'Your storefront request has been received and is waiting for approval from the VigilXpress operations team.'}
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-line bg-soft/60 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Clock3 size={16} className="text-brand-500" />
                Status
              </div>
              <p className="mt-2 text-sm text-neutral-600">
                {isRejected ? 'Rejected' : 'Pending review'}
              </p>
            </div>

            <div className="rounded-2xl border border-line bg-soft/60 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <ShieldAlert size={16} className="text-amber-600" />
                Next step
              </div>
              <p className="mt-2 text-sm text-neutral-600">
                {isRejected
                  ? 'Update your details and contact support before requesting merchant access again.'
                  : 'You will be notified once the merchant verification team completes the review.'}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
          Merchant dashboard
        </h1>
        <p className="mt-1 text-sm text-neutral-600">
          Merchant controls are not connected yet in this environment. Once the storefront profile is approved, the live operational tools will appear here.
        </p>
      </div>

      <div className="card p-6">
        <p className="text-sm text-neutral-600">
          No merchant operations data is available yet. This account is active, but the store workflow is still pending connection to the live platform data.
        </p>
      </div>
    </div>
  );
}
