'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/toast';
import type { UserProfileData } from '@/components/layout/user-profile-menu';
import { getPrimaryUserRole, normalizeUserRoles } from './roles';
import { invalidateRoleDashboardData } from '@/lib/dashboard/use-role-dashboard-data';

// Module-level cache so navigating between pages causes ZERO duplicate network requests
let cachedUser: UserProfileData | null = null;
let hasInitialLoaded = false;
let isSigningOut = false;
const listeners = new Set<(user: UserProfileData | null) => void>();

type QueryRead<T> = { ok: true; data: T } | { ok: false };

async function readSessionQuery<T>(
  requestName: 'usable roles' | 'profiles',
  request: PromiseLike<{ data: T; error: unknown }>
): Promise<QueryRead<T>> {
  const startedAt = Date.now();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  try {
    const result = await Promise.race([
      Promise.resolve(request),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          timedOut = true;
          reject(new Error('timeout'));
        }, 8000);
      }),
    ]);
    if (result.error) {
      const details = typeof result.error === 'object' && result.error !== null
        ? result.error as { code?: unknown; message?: unknown }
        : {};
      console.warn(`Session ${requestName} read failed or timed out`, {
        cause: 'supabase_error',
        durationMs: Date.now() - startedAt,
        ...(typeof details.code === 'string' ? { code: details.code } : {}),
        ...(typeof details.message === 'string' ? { message: details.message } : {}),
      });
      return { ok: false };
    }
    return { ok: true, data: result.data };
  } catch (error) {
    const details = error instanceof Error ? error.message : undefined;
    console.warn(`Session ${requestName} read failed or timed out`, {
      cause: timedOut ? 'timeout' : 'request_error',
      durationMs: Date.now() - startedAt,
      ...(details ? { message: details } : {}),
    });
    return { ok: false };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function notifyListeners(user: UserProfileData | null) {
  cachedUser = user;
  listeners.forEach((listener) => listener(user));
}

/**
 * Updates the shared in-memory session user's display name without triggering
 * redundant network queries. Only call after database persistence has confirmed success.
 */
export function updateSessionUserName(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return;
  if (cachedUser) {
    notifyListeners({
      ...cachedUser,
      name: trimmed,
    });
  }
}

/**
 * Extracts normalized UserProfileData from Supabase User and database profile
 */
async function buildUserProfile(supabase: NonNullable<ReturnType<typeof createClient>>, authUser: {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
}): Promise<UserProfileData> {
  const metadata = authUser.user_metadata || {};
  const metaName =
    ((metadata.full_name as string) ||
     (metadata.name as string) ||
     '').trim();
  let avatarUrl = (metadata.avatar_url as string) || undefined;

  const [roleResult, profileResult] = await Promise.all([
    readSessionQuery(
      'usable roles',
      supabase.rpc('current_user_usable_roles')
    ),
    readSessionQuery(
      'profiles',
      supabase
        .from('profiles')
        .select('full_name, avatar_url, requested_role, approval_status')
        .eq('id', authUser.id)
        .maybeSingle()
    ),
  ]);

  if (!roleResult.ok || !profileResult.ok) {
    return {
      id: authUser.id,
      name: metaName || authUser.email?.split('@')[0] || 'User',
      email: authUser.email || '',
      role: null,
      roles: [],
      rolesResolved: false,
      requestedRole: 'customer',
      approvalStatus: 'active',
      avatarUrl,
      online: true,
    };
  }

  const roles = normalizeUserRoles(roleResult.data || []);
  const profile = profileResult.data;
  const profileName = (profile?.full_name as string || '').trim();
  if (profile?.avatar_url) avatarUrl = profile.avatar_url;
  const name = profileName || metaName || authUser.email?.split('@')[0] || 'User';

  return {
    id: authUser.id,
    name,
    email: authUser.email || '',
    role: roles.length > 0 ? getPrimaryUserRole(roles) : null,
    roles,
    rolesResolved: true,
    requestedRole: profile?.requested_role === 'rider' || profile?.requested_role === 'merchant'
      ? profile.requested_role
      : 'customer',
    approvalStatus: profile?.approval_status === 'pending' || profile?.approval_status === 'approved' || profile?.approval_status === 'rejected'
      ? profile.approval_status
      : 'active',
    avatarUrl,
    online: true,
  };
}

export interface UseUserSessionReturn {
  user: UserProfileData | null;
  loading: boolean;
  signOut: () => Promise<boolean>;
  refreshUser: () => Promise<void>;
}

/**
 * Shared live authentication hook for FloatingNavbar, ProfileDropdown, and Page Views.
 * - Reuses existing createClient() from @/lib/supabase/client
 * - Reuses existing useToast() from @/components/ui/toast
 * - In-memory module caching across client navigations
 * - Real-time onAuthStateChange subscription
 * - Safe error resilience (never throws, never crashes layout)
 */
export function useUserSession(): UseUserSessionReturn {
  const [user, setUser] = useState<UserProfileData | null>(cachedUser);
  const [loading, setLoading] = useState<boolean>(!hasInitialLoaded);
  const router = useRouter();
  const { showToast } = useToast();
  const mountedRef = useRef(true);

  // Sync with module listener set
  useEffect(() => {
    mountedRef.current = true;
    const handleUpdate = (nextUser: UserProfileData | null) => {
      if (mountedRef.current) {
        setUser(nextUser);
        setLoading(false);
      }
    };

    listeners.add(handleUpdate);
    return () => {
      mountedRef.current = false;
      listeners.delete(handleUpdate);
    };
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const supabase = createClient();
      if (!supabase) {
        hasInitialLoaded = true;
        notifyListeners(null);
        return;
      }
      // 1. Immediately check locally persisted session (instant zero-delay rehydration on refresh)
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        hasInitialLoaded = true;
        notifyListeners(null);
        return;
      }

      const profile = await buildUserProfile(supabase, session.user);
      hasInitialLoaded = true;
      notifyListeners(profile);
    } catch {
      hasInitialLoaded = true;
      notifyListeners(null);
    } finally {
      hasInitialLoaded = true;
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  // Initialize and subscribe
  useEffect(() => {
    const supabase = createClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    const failsafeTimeout = setTimeout(() => {
      hasInitialLoaded = true;
      if (mountedRef.current) {
        setLoading(false);
      }
    }, 8000);

    if (!hasInitialLoaded) {
      refreshUser();
    }

    // Subscribe to live auth events (SIGN_IN, SIGN_OUT, TOKEN_REFRESHED)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      try {
        if (!session?.user || event === 'SIGNED_OUT') {
          notifyListeners(null);
          invalidateRoleDashboardData();
          return;
        }

        const profile = await buildUserProfile(supabase, session.user);
        notifyListeners(profile);
      } catch {
        notifyListeners(null);
      } finally {
        clearTimeout(failsafeTimeout);
        hasInitialLoaded = true;
        if (mountedRef.current) setLoading(false);
      }
    });

    return () => {
      clearTimeout(failsafeTimeout);
      subscription.unsubscribe();
    };
  }, [refreshUser]);

  const signOut = useCallback(async (): Promise<boolean> => {
    if (isSigningOut) return false;
    isSigningOut = true;
    try {
      const supabase = createClient();
      if (supabase) {
        let remoteError: Error | null = null;
        try {
          let remoteTimeout: ReturnType<typeof setTimeout> | undefined;
          const remoteResult = await Promise.race([
            supabase.auth.signOut(),
            new Promise<never>((_, reject) => {
              remoteTimeout = setTimeout(() => reject(new Error('timeout')), 8000);
            }),
          ]).finally(() => {
            if (remoteTimeout) clearTimeout(remoteTimeout);
          });

          if (remoteResult.error) remoteError = remoteResult.error;
        } catch (error) {
          remoteError = error instanceof Error ? error : new Error('Remote sign-out failed.');
        }

        if (remoteError) {
          console.warn('Supabase remote sign-out failed; trying local sign-out');
          try {
            let localTimeout: ReturnType<typeof setTimeout> | undefined;
            const localResult = await Promise.race([
              supabase.auth.signOut({ scope: 'local' }),
              new Promise<never>((_, reject) => {
                localTimeout = setTimeout(() => reject(new Error('timeout')), 8000);
              }),
            ]).finally(() => {
              if (localTimeout) clearTimeout(localTimeout);
            });
            if (localResult.error) throw localResult.error;
          } catch (caught) {
            const error = caught instanceof Error ? caught : new Error(remoteError.message);
            showToast(error.message || 'Error signing out', 'error');
            return false;
          }
        }
      }
    } catch (caught) {
      const error = caught instanceof Error ? caught : new Error('');
      showToast(error.message || 'Error signing out', 'error');
      return false;
    } finally {
      isSigningOut = false;
    }

    hasInitialLoaded = true;
    notifyListeners(null);
    invalidateRoleDashboardData();
    showToast('Signed out successfully', 'info');
    router.push('/login');
    router.refresh();
    return true;
  }, [router, showToast]);

  return {
    user,
    loading,
    signOut,
    refreshUser,
  };
}
