'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useToast } from '@/components/ui/toast';
import { AuthCard, type AuthSubmitData } from '@/components/auth/auth-card';
import { getPrimaryUserRole, normalizeUserRoles } from '@/lib/auth/roles';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [clearPasswordSignal, setClearPasswordSignal] = useState(0);
  const [resendState, setResendState] = useState<'idle' | 'sent' | 'error'>('idle');
  const [prefilledEmail, setPrefilledEmail] = useState('');
  const [lastAttemptEmail, setLastAttemptEmail] = useState('');

  const next = params.get('next') || '';

  useEffect(() => {
    if (params.get('error') === 'no_account') {
      setInlineError('No account found for this Google email. Please sign up first.');
    }
  }, [params]);

  useEffect(() => {
    try {
      const storedEmail = window.sessionStorage.getItem('vigilxpress-login-email') || '';
      window.sessionStorage.removeItem('vigilxpress-login-email');
      setPrefilledEmail(storedEmail);
      setLastAttemptEmail(storedEmail);
    } catch {
      setPrefilledEmail('');
    }
  }, []);

  async function handleResendConfirmation(email: string) {
    if (!email) {
      setInlineError('Enter your email address to resend the confirmation link.');
      return;
    }
    const supabase = createClient();
    if (!supabase) {
      setInlineError('Authentication service is not configured.');
      return;
    }

    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
      });

      if (error) {
        setInlineError(error.message || 'Could not resend the confirmation email.');
        setResendState('error');
        return;
      }

      setResendState('sent');
      setInlineError('A new confirmation email has been sent. Check your inbox and try again.');
      setClearPasswordSignal((value) => value + 1);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not resend the confirmation email.';
      setInlineError(msg);
      setResendState('error');
    }
  }

  async function handleLogin({ email, password }: AuthSubmitData) {
    setLastAttemptEmail(email);
    const supabase = createClient();
    if (!supabase) {
      setInlineError('Authentication service is not configured.');
      return;
    }
    setLoading(true);
    setInlineError(null);
    setResendState('idle');
    try {
      const { data: authData, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        const normalized = (error.message || '').toLowerCase();

        if (normalized.includes('failed to fetch')) {
          setInlineError("We can't reach the server. Check your connection and try again.");
          return;
        }

        if (normalized.includes('email not confirmed') || normalized.includes('not confirmed')) {
          setInlineError('Please confirm your email before logging in. Check your inbox or resend the confirmation link.');
          return;
        }

        setInlineError('Invalid email or password.');
        return;
      }
      showToast('Welcome back!', 'success');

      if (next && next !== '/dashboard' && next !== '/customer-profile' && next !== '/rider-dashboard') {
        router.push(next);
      } else {
        // Resolve the user's authoritative role rows.
        const userId = authData.user?.id;
        if (userId) {
          const { data: roleRows } = await supabase
            .from('user_roles')
            .select('role')
            .eq('user_id', userId);
          const userRole = getPrimaryUserRole(normalizeUserRoles(roleRows || []));

          switch (userRole) {
            case 'admin':
              router.push('/admin');
              break;
            case 'merchant':
              router.push('/merchant');
              break;
            case 'rider':
              router.push('/rider');
              break;
            default:
              router.push((next === '/dashboard' || next === '/customer-profile') ? '/account' : '/stores');
              break;
          }
        } else {
          router.push('/stores');
        }
      }
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign in failed';
      setInlineError(msg.includes('fetch') ? "We can't reach the server. Check your connection and try again." : 'Sign in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    const supabase = createClient();
    if (!supabase) {
      showToast('Authentication service is not configured.', 'error');
      return;
    }
    setGoogleLoading(true);
    try {
      const origin = window.location.origin;
      const callbackUrl = `${origin}/auth/callback?intent=login${
        next ? `&next=${encodeURIComponent(next)}` : ''
      }`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: callbackUrl,
          queryParams: {
            access_type: 'offline',
            prompt: 'consent',
          },
        },
      });
      if (error) {
        setInlineError(error.message.includes('fetch') ? "We can't reach the server. Check your connection and try again." : 'Google sign-in failed. Please try again.');
        setGoogleLoading(false);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed';
      setInlineError(msg.includes('fetch') ? "We can't reach the server. Check your connection and try again." : msg);
      setGoogleLoading(false);
    }
  }

  const resendAction = (
    <button
      type="button"
      onClick={() => handleResendConfirmation(lastAttemptEmail || prefilledEmail)}
      disabled={(!lastAttemptEmail && !prefilledEmail) || loading}
      className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-50"
    >
      {resendState === 'sent' ? 'Confirmation email sent' : 'Resend confirmation email'}
    </button>
  );

  return (
    <AuthCard
      mode="login"
      onSubmit={handleLogin}
      loading={loading}
      onGoogleSignIn={handleGoogleSignIn}
      googleLoading={googleLoading}
      inlineError={inlineError}
      inlineErrorAction={params.get('error') === 'no_account' ? (
        <Link href="/register" className="mt-1 inline-block font-semibold text-brand-300 underline underline-offset-2">
          Go to sign up
        </Link>
      ) : null}
      onInlineErrorChange={setInlineError}
      initialEmail={prefilledEmail}
      clearPasswordSignal={clearPasswordSignal}
      customAction={inlineError?.toLowerCase().includes('confirm your email') || inlineError?.toLowerCase().includes('not confirmed') ? resendAction : null}
    />
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}