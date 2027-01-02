'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/toast';
import type { UserProfileData } from '@/components/layout/user-profile-menu';
import { getPrimaryUserRole, normalizeUserRoles } from './roles';
import { invalidateRoleDashboardData } from '@/lib/dashboard/use-role-dashboard-data';
import type { Session } from '@supabase/supabase-js';

type ActiveSupabaseClient = NonNullable<ReturnType<typeof createClient>>;

interface AuthContextValue {
  user: UserProfileData | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<boolean>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

type QueryRead<T> = { ok: true; data: T } | { ok: false };

async function readAuthQuery<T>(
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
      console.warn(`Auth ${requestName} read failed or timed out`, {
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
    console.warn(`Auth ${requestName} read failed or timed out`, {
      cause: timedOut ? 'timeout' : 'request_error',
      durationMs: Date.now() - startedAt,
      ...(details ? { message: details } : {}),
    });
    return { ok: false };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function resolveUserProfile(
  supabase: ActiveSupabaseClient,
  authUser: {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
  }
): Promise<UserProfileData> {
  const metadata = authUser.user_metadata || {};
  const metaName =
    ((metadata.full_name as string) ||
     (metadata.name as string) ||
     '').trim();
  let avatarUrl = (metadata.avatar_url as string) || undefined;

  const [roleResult, profileResult] = await Promise.all([
    readAuthQuery(
      'usable roles',
      supabase.rpc('current_user_usable_roles')
    ),
    readAuthQuery(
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Server render and initial client hydration start with identical state (loading: true)
  // to avoid hydration mismatch and prevent flashes of logged-out UI.
  const [user, setUser] = useState<UserProfileData | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const { showToast } = useToast();
  const isSigningOutRef = useRef(false);

  const refreshUser = useCallback(async () => {
    const supabase = createClient();
    if (!supabase) {
      setSession(null);
      setUser(null);
      setLoading(false);
      return;
    }

    try {
      const { data: { session: currentSession }, error } = await supabase.auth.getSession();
      if (error || !currentSession?.user) {
        setSession(null);
        setUser(null);
        setLoading(false);
        return;
      }

      setSession(currentSession);
      const profile = await resolveUserProfile(supabase, currentSession.user);
      setUser(profile);
    } catch (err) {
      console.warn('AuthProvider: refreshUser error', err);
      setSession(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial session hydration and listener setup executed exclusively on the client
  useEffect(() => {
    let isMounted = true;
    const supabase = createClient();

    if (!supabase) {
      setLoading(false);
      return;
    }

    // Keep hydration bounded if the local session read stalls.
    const failsafeTimeout = setTimeout(() => {
      if (isMounted) {
        setLoading(false);
      }
    }, 8000);

    // 1. Initial hydration from persistent session
    supabase.auth.getSession().then(async ({ data: { session: initSession }, error }) => {
      if (!isMounted) return;
      try {
        if (error || !initSession?.user) {
          setSession(null);
          setUser(null);
          return;
        }

        setSession(initSession);
        const profile = await resolveUserProfile(supabase, initSession.user);
        if (isMounted) setUser(profile);
      } finally {
        clearTimeout(failsafeTimeout);
        if (isMounted) setLoading(false);
      }
    }).catch(() => {
      clearTimeout(failsafeTimeout);
      if (isMounted) {
        setSession(null);
        setUser(null);
        setLoading(false);
      }
    });

    // 2. Real-time auth state subscription
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, newSession) => {
      if (!isMounted) return;

      try {
        if (!newSession?.user || event === 'SIGNED_OUT') {
          setSession(null);
          setUser(null);
          return;
        }

        setSession(newSession);
        const profile = await resolveUserProfile(supabase, newSession.user);
        if (isMounted) setUser(profile);
      } finally {
        if (isMounted) setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      clearTimeout(failsafeTimeout);
      subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async (): Promise<boolean> => {
    if (isSigningOutRef.current) return false;
    isSigningOutRef.current = true;
    const supabase = createClient();
    if (!supabase) {
      setUser(null);
      setSession(null);
      isSigningOutRef.current = false;
      return true;
    }

    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        showToast(error.message || 'Error signing out', 'error');
        return false;
      }

      setUser(null);
      setSession(null);
      invalidateRoleDashboardData();
      showToast('Signed out successfully', 'info');
      router.push('/login');
      router.refresh();
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error signing out';
      showToast(msg, 'error');
      return false;
    } finally {
      isSigningOutRef.current = false;
    }
  }, [router, showToast]);

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an <AuthProvider>');
  }
  return ctx;
}
