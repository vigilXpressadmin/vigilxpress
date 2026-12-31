'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useUserSession } from '@/lib/auth/use-user-session';
import {
  useApplyModal,
  type PartnerApplicationType,
} from '@/lib/partner-applications/apply-modal-context';

const APPLICATION_LABELS: Record<PartnerApplicationType, string> = {
  rider: 'rider',
  merchant: 'merchant',
  partner: 'business partner',
};

const REFERENCE_CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createReferenceCode(type: PartnerApplicationType): string {
  const prefix = {
    rider: 'VX-RDR-',
    merchant: 'VX-MER-',
    partner: 'VX-PTN-',
  }[type];
  const randomValues = crypto.getRandomValues(new Uint8Array(6));
  const suffix = Array.from(
    randomValues,
    (value) => REFERENCE_CHARACTERS[value % REFERENCE_CHARACTERS.length],
  ).join('');

  return `${prefix}${suffix}`;
}

export default function ApplyModal({
  type,
}: {
  type: PartnerApplicationType;
}) {
  const { closeApplyModal } = useApplyModal();
  const router = useRouter();
  const { user, loading: sessionLoading } = useUserSession();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [community, setCommunity] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [consent, setConsent] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [referenceCode, setReferenceCode] = useState('');

  useEffect(() => {
    if (!user) return;
    setFullName((current) => current || user.name);
    setEmail(user.email);
  }, [user]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') closeApplyModal();
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeApplyModal]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage('');
    setIsSubmitting(true);

    const refCode = createReferenceCode(type);
    const details =
      type === 'rider'
        ? {}
        : { business_name: businessName.trim() };

    try {
      const supabase = createClient();
      if (!user?.id) {
        setErrorMessage('Sign in to submit an application from your customer account.');
        return;
      }
      const { error } = await supabase.from('partner_applications').insert({
        ref_code: refCode,
        type,
        user_id: user.id,
        full_name: fullName.trim(),
        phone: phone.trim(),
        email: user.email || email.trim(),
        community: community.trim() || null,
        details,
        plate_number: type === 'rider' ? plateNumber.trim().toUpperCase() || null : null,
        source: 'website',
        page_path: window.location.pathname,
      });

      if (error) {
        setErrorMessage(`Application could not be submitted: ${error.message}`);
        return;
      }

      setReferenceCode(refCode);
    } catch (error) {
      if (error instanceof Error) {
        setErrorMessage(`Application could not be submitted: ${error.message}`);
        return;
      }
      throw error;
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeApplyModal();
      }}
    >
      <section
        aria-labelledby="apply-modal-title"
        aria-modal="true"
        className="relative my-auto max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-neutral-200 bg-white p-6 text-ink shadow-2xl sm:p-8"
        role="dialog"
      >
        <button
          type="button"
          aria-label="Close application form"
          className="absolute right-4 top-4 grid min-h-11 min-w-11 place-items-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          onClick={closeApplyModal}
        >
          <span aria-hidden="true">×</span>
        </button>

        {sessionLoading ? (
          <div className="space-y-4 py-10" role="status" aria-label="Loading your account">
            <div className="h-5 w-32 animate-pulse rounded bg-neutral-200" />
            <div className="h-8 w-3/4 animate-pulse rounded bg-neutral-200" />
            <div className="h-20 animate-pulse rounded-xl bg-neutral-100" />
          </div>
        ) : !user ? (
          <div className="py-8">
            <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">Use your account</p>
            <h2 id="apply-modal-title" className="mt-2 pr-10 text-2xl font-bold">Sign in before you apply</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              Partner applications are attached to your customer account. You can use the same email to order and apply.
            </p>
            <div className="mt-6 grid gap-3">
              <Link
                href={`/login?next=${encodeURIComponent(type === 'rider' ? '/rider' : '/merchant')}`}
                onClick={closeApplyModal}
                className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand-500 px-5 py-3 font-bold text-ink hover:bg-brand-400"
              >
                Sign in to apply
              </Link>
              <Link
                href={`/register?next=${encodeURIComponent(type === 'rider' ? '/rider' : '/merchant')}`}
                onClick={closeApplyModal}
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-neutral-300 px-5 py-3 font-semibold text-ink hover:bg-neutral-50"
              >
                Create a customer account
              </Link>
            </div>
          </div>
        ) : type === 'merchant' ? (
          <div className="py-8">
            <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">Use your account</p>
            <h2 id="apply-modal-title" className="mt-2 pr-10 text-2xl font-bold">Set up your store</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              Store applications use the secure onboarding form and stay linked to {user.email}. Your customer account remains unchanged.
            </p>
            <button
              type="button"
              className="mt-6 min-h-12 w-full rounded-xl bg-brand-500 px-5 py-3 font-bold text-ink hover:bg-brand-400"
              onClick={() => {
                closeApplyModal();
                router.push('/merchant');
              }}
            >
              Continue to store setup
            </button>
          </div>
        ) : referenceCode ? (
          <div className="py-8 text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">
              Application received
            </p>
            <h2 id="apply-modal-title" className="mt-3 text-2xl font-bold">
              Thank you, {fullName.trim()}.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-neutral-600">
              We&apos;ll contact you about your {APPLICATION_LABELS[type]} application.
              Keep this reference code for your records:
            </p>
            <p className="mt-4 rounded-xl bg-neutral-100 px-4 py-3 font-mono font-semibold">
              {referenceCode}
            </p>
            <button
              type="button"
              className="mt-6 rounded-xl bg-ink px-5 py-3 font-semibold text-white hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              onClick={closeApplyModal}
            >
              Done
            </button>
          </div>
        ) : (
          <>
            <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">
              Work with VigiXpress
            </p>
            <h2 id="apply-modal-title" className="mt-2 pr-10 text-2xl font-bold">
              Apply as a {APPLICATION_LABELS[type]}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              Share your details and our team will follow up.
            </p>

            <form className="mt-6 grid gap-4" onSubmit={handleSubmit}>
              <label className="grid gap-1.5 text-sm font-medium">
                Full name
                <input
                  autoComplete="name"
                  className="min-h-11 rounded-xl border border-neutral-300 px-3 py-2.5 font-normal focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  maxLength={160}
                  onChange={(event) => setFullName(event.target.value)}
                  required
                  value={fullName}
                />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm font-medium">
                  Phone
                  <input
                    autoComplete="tel"
                    className="min-h-11 rounded-xl border border-neutral-300 px-3 py-2.5 font-normal focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                    maxLength={24}
                    onChange={(event) => setPhone(event.target.value)}
                    required
                    value={phone}
                  />
                </label>
                <label className="grid gap-1.5 text-sm font-medium">
                  Email
                  <input
                    autoComplete="email"
                    className="min-h-11 rounded-xl border border-neutral-300 px-3 py-2.5 font-normal focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                    maxLength={254}
                    required
                    readOnly
                    type="email"
                    value={email}
                  />
                </label>
              </div>
              <label className="grid gap-1.5 text-sm font-medium">
                Community
                <input
                  autoComplete="address-level2"
                  className="min-h-11 rounded-xl border border-neutral-300 px-3 py-2.5 font-normal focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  maxLength={120}
                  onChange={(event) => setCommunity(event.target.value)}
                  value={community}
                />
              </label>

              {type === 'rider' ? (
                <label className="grid gap-1.5 text-sm font-medium">
                  Motorcycle plate number
                  <input
                    autoCapitalize="characters"
                    className="min-h-11 rounded-xl border border-neutral-300 px-3 py-2.5 font-normal uppercase focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                    maxLength={10}
                    onChange={(event) => setPlateNumber(event.target.value)}
                    pattern="[A-Za-z0-9]{5,10}"
                    value={plateNumber}
                  />
                </label>
              ) : (
                <label className="grid gap-1.5 text-sm font-medium">
                  Business or organization name
                  <input
                    className="min-h-11 rounded-xl border border-neutral-300 px-3 py-2.5 font-normal focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                    maxLength={160}
                    onChange={(event) => setBusinessName(event.target.value)}
                    value={businessName}
                  />
                </label>
              )}

              <label className="flex items-start gap-2 text-sm leading-relaxed text-neutral-600">
                <input
                  checked={consent}
                  className="mt-1 h-5 w-5 shrink-0 accent-brand-500"
                  onChange={(event) => setConsent(event.target.checked)}
                  required
                  type="checkbox"
                />
                <span>I agree to be contacted about this application.</span>
              </label>

              {errorMessage && (
                <p className="text-sm text-red-700" role="alert">
                  {errorMessage}
                </p>
              )}

              <button
                className="min-h-12 rounded-xl bg-brand-500 px-5 py-3 font-bold text-ink transition hover:bg-brand-400 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                disabled={isSubmitting}
                type="submit"
              >
                {isSubmitting ? 'Submitting…' : 'Send application'}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
