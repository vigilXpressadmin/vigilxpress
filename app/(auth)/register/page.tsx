'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { SITE } from '@/lib/site';
import { useToast } from '@/components/ui/toast';
import { AuthCard, type AuthSubmitData } from '@/components/auth/auth-card';

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [clearPasswordSignal, setClearPasswordSignal] = useState(0);
  const [lastEmail, setLastEmail] = useState('');
  const [duplicateAccountEmail, setDuplicateAccountEmail] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [successTitle, setSuccessTitle] = useState<string | null>(null);
  const [successEmail, setSuccessEmail] = useState('');
  const [resendFeedback, setResendFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  const next = params.get('next') || '';

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((seconds) => Math.max(0, seconds - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  async function resendConfirmation(email: string) {
    if (resending || resendCooldown > 0) return;
    setResendFeedback(null);
    setResending(true);
    try {
      const supabase = createClient();
      if (!supabase) {
        setResendFeedback({ type: 'error', message: 'Registration service is not configured.' });
        return;
      }

      const { error } = await supabase.auth.resend({ type: 'signup', email });
      if (error) {
        setResendFeedback({ type: 'error', message: error.message || 'Could not resend the confirmation email.' });
        return;
      }

      setResendFeedback({ type: 'success', message: 'A new confirmation email has been sent. Please check your inbox.' });
      setResendCooldown(60);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not resend the confirmation email.';
      setResendFeedback({
        type: 'error',
        message: msg.toLowerCase().includes('fetch') ? "We can't reach the server. Check your connection and try again." : 'Could not resend the confirmation email.',
      });
    } finally {
      setResending(false);
    }
  }

  async function handleRegister({ email, password, fullName }: AuthSubmitData) {
    const supabase = createClient();
    if (!supabase) {
      setInlineError('Registration service is not configured.');
      return;
    }
    setLoading(true);
    setInlineError(null);
    setLastEmail(email);
    try {
      const redirectTo = `${window.location.origin}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ''}`;
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: redirectTo,
          data: {
            full_name: fullName || '',
            phone: '',
          },
        },
      });

      if (error) {
        const normalized = (error.message || '').toLowerCase();
        if (error.code === 'user_already_exists' || normalized.includes('already registered')) {
          setDuplicateAccountEmail(email);
          setClearPasswordSignal((value) => value + 1);
        } else if (normalized.includes('failed to fetch')) {
          setInlineError("We can't reach the server. Check your connection and try again.");
        } else {
          setInlineError(error.message || 'Registration failed. Please try again.');
        }
        return;
      }

      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setDuplicateAccountEmail(email);
        setClearPasswordSignal((value) => value + 1);
        return;
      }

      if (!data.session) {
        setSuccessEmail(email);
        setResendFeedback(null);
        setSuccessTitle('Check your email');
        setSuccessMessage('Your customer account is ready. Confirm your email, then sign in to order or apply for a partner role.');
        return;
      }

      showToast(`Account created. Welcome to ${SITE.name}.`, 'success');
      router.push(next || '/stores');
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Registration failed';
      setInlineError(msg.toLowerCase().includes('fetch') ? "We can't reach the server. Check your connection and try again." : 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    const supabase = createClient();
    if (!supabase) {
      showToast('Registration service is not configured.', 'error');
      return;
    }
    setGoogleLoading(true);
    try {
      const origin = window.location.origin;
      const callbackUrl = `${origin}/auth/callback${
        next ? `?next=${encodeURIComponent(next)}` : ''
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
        setInlineError(error.message.includes('fetch') ? "We can't reach the server. Check your connection and try again." : error.message);
        setGoogleLoading(false);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed';
      setInlineError(msg.includes('fetch') ? "We can't reach the server. Check your connection and try again." : msg);
      setGoogleLoading(false);
    }
  }

  const resendAction = lastEmail ? (
    <button
      type="button"
      onClick={() => resendConfirmation(lastEmail)}
      disabled={resending || resendCooldown > 0}
      className="w-full min-h-11 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {resending ? 'Sending...' : `Resend confirmation email${resendCooldown > 0 ? ` (${resendCooldown}s)` : ''}`}
    </button>
  ) : null;

  function goToLoginWithEmail() {
    try {
      window.sessionStorage.setItem('vigilxpress-login-email', duplicateAccountEmail || '');
    } catch {
      setInlineError('Could not prepare the login form. Please enter your email there.');
      setDuplicateAccountEmail(null);
      return;
    }
    setDuplicateAccountEmail(null);
    router.push('/login');
  }

  return (
    <AuthCard
      mode="register"
      onSubmit={handleRegister}
      loading={loading}
      onGoogleSignIn={handleGoogleSignIn}
      googleLoading={googleLoading}
      inlineError={inlineError}
      onInlineErrorChange={setInlineError}
      clearPasswordSignal={clearPasswordSignal}
      initialEmail={lastEmail}
      customAction={successMessage ? resendAction : null}
      successMessage={successMessage}
      successTitle={successTitle}
      successEmail={successEmail}
      successFeedback={resendFeedback}
      duplicateAccountEmail={duplicateAccountEmail}
      onDuplicateAccountClose={() => setDuplicateAccountEmail(null)}
      onDuplicateAccountLogin={goToLoginWithEmail}
    />
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}

