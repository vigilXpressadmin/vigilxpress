'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { getRoleDestination, getRoleLabel, type UserRole } from '@/lib/auth/roles';
import { useUserSession } from '@/lib/auth/use-user-session';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/toast';
import { ArrowRight, Bike, ShoppingBag, Store } from 'lucide-react';

const ROLE_ICONS: Partial<Record<UserRole, typeof ShoppingBag>> = {
  customer: ShoppingBag,
  rider: Bike,
  merchant: Store,
  merchant_staff: Store,
};

function ContinuePageContent() {
  const { user, loading, refreshUser, signOut } = useUserSession();
  const router = useRouter();
  const params = useSearchParams();
  const { showToast } = useToast();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isContinuing, setIsContinuing] = useState<UserRole | null>(null);
  const roles = user?.roles || [];
  const next = params.get('next') || '';

  const rememberedRole = useMemo(() => {
    if (!user?.id || typeof window === 'undefined') return null;
    try {
      const saved = window.localStorage.getItem(`vigilxpress:last-role:${user.id}`);
      return saved && roles.includes(saved as UserRole) ? saved as UserRole : null;
    } catch {
      return null;
    }
  }, [user?.id, roles]);

  useEffect(() => {
    if (loading || !user) return;
    if (user.rolesResolved === false) return;
    if (roles.length === 1) {
      router.replace(getRoleDestination(roles[0]));
    }
  }, [loading, roles, router, user]);

  function destinationFor(role: UserRole): string {
    if (!next.startsWith('/') || next.startsWith('//')) return getRoleDestination(role);
    const matchesRole =
      (role === 'merchant' || role === 'merchant_staff') ? next.startsWith('/merchant') :
      role === 'rider' ? next.startsWith('/rider') :
      role === 'admin' ? next.startsWith('/admin') :
      role === 'customer' ? !['/merchant', '/rider', '/admin'].some((path) => next.startsWith(path)) :
      false;
    return matchesRole ? next : getRoleDestination(role);
  }

  async function chooseRole(role: UserRole) {
    if (!user?.id || isContinuing) return;
    setIsContinuing(role);
    try {
      window.localStorage.setItem(`vigilxpress:last-role:${user.id}`, role);
    } catch {
      showToast('This device could not remember your last role.', 'info');
    }
    router.push(destinationFor(role));
    router.refresh();
  }

  async function retryRoles() {
    setIsRefreshing(true);
    await refreshUser();
    setIsRefreshing(false);
  }

  const heading = !user
    ? 'Sign in to continue'
    : user.rolesResolved === false
      ? 'We could not load your roles'
      : roles.length === 0
        ? 'No active roles'
        : 'Continue as';

  return (
    <main className="flex min-h-screen items-center justify-center bg-ink px-4 py-10 text-white">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-400">VigilXpress</p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">{heading}</h1>
        {loading ? (
          <div className="mt-6 space-y-3" aria-label="Loading account roles">
            <div className="h-14 animate-pulse rounded-xl bg-white/10" />
            <div className="h-14 animate-pulse rounded-xl bg-white/10" />
          </div>
        ) : !user ? (
          <div className="mt-5 space-y-4">
            <p className="text-sm leading-6 text-white/70">Your session has ended. Sign in to choose a role.</p>
            <button type="button" onClick={() => router.replace('/login')} className="min-h-12 w-full rounded-xl bg-brand-500 px-4 font-bold text-ink">
              Go to sign in
            </button>
          </div>
        ) : user.rolesResolved === false ? (
          <div className="mt-5 space-y-4">
            <p className="text-sm leading-6 text-white/70">Your account is safe. Retry loading its active roles.</p>
            <button type="button" onClick={retryRoles} disabled={isRefreshing} className="min-h-12 w-full rounded-xl bg-brand-500 px-4 font-bold text-ink disabled:opacity-60">
              {isRefreshing ? 'Retrying…' : 'Retry'}
            </button>
          </div>
        ) : roles.length === 0 ? (
          <div className="mt-5 space-y-4">
            <p className="text-sm leading-6 text-white/70">No role is currently active for this account. Contact support if you think this is a mistake.</p>
            <button type="button" onClick={() => void signOut()} className="min-h-12 w-full rounded-xl border border-white/15 px-4 font-semibold text-white">
              Sign out
            </button>
          </div>
        ) : (
          <>
            <p className="mt-2 text-sm leading-6 text-white/70">Choose the part of VigilXpress you want to use. Your customer account stays available either way.</p>
            <div className="mt-6 space-y-3">
              {roles.map((role) => {
                const Icon = ROLE_ICONS[role] || ArrowRight;
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => void chooseRole(role)}
                    disabled={Boolean(isContinuing)}
                    className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-white/15 bg-white/[0.04] px-4 text-left transition hover:border-brand-400/60 hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-60"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-500/15 text-brand-300"><Icon size={20} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{getRoleLabel(role)}</span>
                      {rememberedRole === role && <span className="text-xs text-white/55">Last used</span>}
                    </span>
                    <ArrowRight size={18} className="text-white/50" />
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

export default function ContinuePage() {
  return (
    <Suspense fallback={null}>
      <ContinuePageContent />
    </Suspense>
  );
}
