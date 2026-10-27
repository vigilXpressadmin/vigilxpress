'use client';

import React from 'react';
import { ShieldAlert, Clock3, Bike } from 'lucide-react';
import { useUserSession } from '@/lib/auth/use-user-session';

export default function RiderDashboard() {
  const { user } = useUserSession();

  if (!user) {
    return null;
  }

  const isApprovalPending = user.approvalStatus === 'pending';
  const isRejected = user.approvalStatus === 'rejected';
  const isRequestedRider = user.requestedRole === 'rider';

  if (isRequestedRider && (isApprovalPending || isRejected)) {
    return (
      <div className="space-y-6">
        <div className="card p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-600">
              <Bike size={22} />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">
                Rider access
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
                {isRejected ? 'Rider application needs review' : 'Your rider application is pending approval'}
              </h1>
              <p className="text-sm text-neutral-600">
                {isRejected
                  ? 'Your rider request was not approved on the current review cycle. Please update the required details and request approval again.'
                  : 'Your rider profile has been submitted and is awaiting verification from the VigilXpress operations team.'}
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
                  ? 'Resubmit the rider verification details and contact support to reactivate the review.'
                  : 'You will be notified once documents and vehicle checks are complete.'}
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
          Rider dashboard
        </h1>
        <p className="mt-1 text-sm text-neutral-600">
          Rider operations are not live in this environment yet. Once your account is approved, dispatch and earnings tools will appear here.
        </p>
      </div>

      <div className="card p-6">
        <p className="text-sm text-neutral-600">
          No rider job or payout data is available yet. This account is active, but the rider workflow is still not connected to the live platform data.
        </p>
      </div>
    </div>
  );
}
