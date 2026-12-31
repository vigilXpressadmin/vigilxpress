'use client';

import React, { useState } from 'react';
import { Store, Building2, Clock, CheckCircle2, ShieldAlert } from 'lucide-react';
import { Button, Card, StatusChip } from '@/components/ui/design-system';
import { useToast } from '@/components/ui/toast';
import {
  DAY_LABELS,
  DEFAULT_OPENING_HOURS,
  MERCHANT_CATEGORIES,
  NIGERIAN_BANKS,
  OGUN_TOWNS,
} from '@/lib/merchant/constants';

export interface OnboardingHour {
  day_of_week: number;
  opens_at: string | null;
  closes_at: string | null;
  is_closed: boolean;
}

export interface OnboardingInitialData {
  business_name?: string;
  category?: string | null;
  town?: string | null;
  address?: string | null;
  phone?: string | null;
  whatsapp_number?: string | null;
  approval_status?: string;
  rejection_reason?: string | null;
  hours?: OnboardingHour[];
  bankAccount?: {
    bank_name?: string;
    bank_code?: string | null;
    account_number?: string;
    account_name?: string;
  } | null;
}

function normalizeTime(value: string | null | undefined, fallback: string) {
  if (!value) return fallback;
  return value.slice(0, 5);
}

export function MerchantOnboardingForm({
  initial,
  onSubmitted,
}: {
  initial?: OnboardingInitialData;
  onSubmitted?: (approvalStatus: string) => void;
}) {
  const { showToast } = useToast();
  const [businessName, setBusinessName] = useState(initial?.business_name || '');
  const [category, setCategory] = useState(initial?.category || MERCHANT_CATEGORIES[0]);
  const [town, setTown] = useState<string>(initial?.town || OGUN_TOWNS[0]);
  const [address, setAddress] = useState(initial?.address || '');
  const [phone, setPhone] = useState(initial?.phone || '');
  const [whatsappNumber, setWhatsappNumber] = useState(initial?.whatsapp_number || '');
  const [hours, setHours] = useState<OnboardingHour[]>(() => {
    const existing = initial?.hours || [];
    return DEFAULT_OPENING_HOURS.map((def) => {
      const match = existing.find((h) => h.day_of_week === def.day_of_week);
      return match
        ? {
            day_of_week: def.day_of_week,
            opens_at: normalizeTime(match.opens_at, def.opens_at),
            closes_at: normalizeTime(match.closes_at, def.closes_at),
            is_closed: Boolean(match.is_closed),
          }
        : def;
    });
  });
  const [bankName, setBankName] = useState(initial?.bankAccount?.bank_name || NIGERIAN_BANKS[0].name);
  const [accountNumber, setAccountNumber] = useState(initial?.bankAccount?.account_number || '');
  const [accountName, setAccountName] = useState(initial?.bankAccount?.account_name || '');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const updateHour = (day: number, patch: Partial<OnboardingHour>) => {
    setHours((prev) => prev.map((h) => (h.day_of_week === day ? { ...h, ...patch } : h)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (!/^[0-9]{10}$/.test(accountNumber.trim())) {
      setErrorMsg('Enter a 10-digit bank account number.');
      return;
    }

    setSubmitting(true);
    try {
      const bankMeta = NIGERIAN_BANKS.find((b) => b.name === bankName);
      const res = await fetch('/api/merchant/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          business_name: businessName.trim(),
          category,
          town,
          address: address.trim(),
          phone: phone.trim(),
          whatsapp_number: whatsappNumber.trim(),
          hours: hours.map((h) => ({
            day_of_week: h.day_of_week,
            is_closed: h.is_closed,
            opens_at: h.is_closed ? null : normalizeTime(h.opens_at, '08:00'),
            closes_at: h.is_closed ? null : normalizeTime(h.closes_at, '21:00'),
          })),
          bank_name: bankName,
          bank_code: bankMeta?.code || '',
          account_number: accountNumber.trim(),
          account_name: accountName.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const message = json?.error || 'Could not submit your store application.';
        setErrorMsg(message);
        showToast(message, 'error');
        return;
      }

      showToast('Application sent. Waiting for admin approval.', 'success');
      onSubmitted?.(json?.result?.approval_status || 'pending');
    } catch {
      const message = 'Could not reach the server. Check your internet and try again.';
      setErrorMsg(message);
      showToast(message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-3xl">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <StatusChip status={initial?.approval_status === 'rejected' ? 'rejected' : 'pending'} />
          <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wider">
            Merchant onboarding
          </span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
          {initial?.approval_status === 'rejected'
            ? 'Update your store details'
            : 'Register your store'}
        </h1>
        <p className="text-sm text-neutral-600">
          Fill in your business details below. Once approved by our team, you can start accepting orders right away.
        </p>
      </div>

      {initial?.approval_status === 'rejected' && initial?.rejection_reason && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <ShieldAlert size={18} className="shrink-0 mt-0.5 text-red-700" />
          <div>
            <strong className="font-bold block">Admin note</strong>
            <p className="mt-0.5">{initial.rejection_reason}</p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-900">
          {errorMsg}
        </div>
      )}

      {/* Business details */}
      <Card className="space-y-4">
        <div className="flex items-center gap-3 pb-3 border-b border-line">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500/10 text-brand-700">
            <Store size={20} />
          </div>
          <div>
            <h2 className="font-bold text-ink">Business details</h2>
            <p className="text-xs text-neutral-500">Shown to customers after approval</p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="onb-name" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Business name
            </label>
            <input
              id="onb-name"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="e.g. Mama Tee's Kitchen"
              className="input min-h-12 w-full"
            />
          </div>

          <div>
            <label htmlFor="onb-category" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Category
            </label>
            <select
              id="onb-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input min-h-12 w-full bg-white"
            >
              {MERCHANT_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="onb-town" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Town
            </label>
            <select
              id="onb-town"
              value={town}
              onChange={(e) => setTown(e.target.value)}
              className="input min-h-12 w-full bg-white"
            >
              {OGUN_TOWNS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="onb-address" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Street address
            </label>
            <input
              id="onb-address"
              type="text"
              required
              minLength={5}
              maxLength={300}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. 14 Awolowo Road, near Roundabout"
              className="input min-h-12 w-full"
            />
          </div>

          <div>
            <label htmlFor="onb-phone" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Phone number
            </label>
            <input
              id="onb-phone"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0803 000 0000"
              className="input min-h-12 w-full"
            />
          </div>

          <div>
            <label htmlFor="onb-wa" className="block text-xs font-bold text-neutral-700 mb-1.5">
              WhatsApp number
            </label>
            <input
              id="onb-wa"
              type="tel"
              required
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              placeholder="0803 000 0000"
              className="input min-h-12 w-full"
            />
          </div>
        </div>
      </Card>

      {/* Opening hours */}
      <Card className="space-y-4">
        <div className="flex items-center gap-3 pb-3 border-b border-line">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500/10 text-brand-700">
            <Clock size={20} />
          </div>
          <div>
            <h2 className="font-bold text-ink">Opening hours</h2>
            <p className="text-xs text-neutral-500">Pick when customers can order from you</p>
          </div>
        </div>

        <div className="space-y-2.5">
          {hours.map((h) => (
            <div
              key={h.day_of_week}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-line bg-soft/40 p-3"
            >
              <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={!h.is_closed}
                  onChange={(e) => updateHour(h.day_of_week, { is_closed: !e.target.checked })}
                  className="h-5 w-5 accent-brand-500"
                />
                <span className="w-24">{DAY_LABELS[h.day_of_week]}</span>
              </label>

              {h.is_closed ? (
                <span className="text-xs font-semibold text-neutral-500 px-2">Closed</span>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    aria-label={`${DAY_LABELS[h.day_of_week]} opens at`}
                    value={normalizeTime(h.opens_at, '08:00')}
                    onChange={(e) => updateHour(h.day_of_week, { opens_at: e.target.value })}
                    className="input min-h-12 !py-1.5 text-sm"
                  />
                  <span className="text-xs text-neutral-500">to</span>
                  <input
                    type="time"
                    aria-label={`${DAY_LABELS[h.day_of_week]} closes at`}
                    value={normalizeTime(h.closes_at, '21:00')}
                    onChange={(e) => updateHour(h.day_of_week, { closes_at: e.target.value })}
                    className="input min-h-12 !py-1.5 text-sm"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Bank details (owner only) */}
      <Card className="space-y-4">
        <div className="flex items-center gap-3 pb-3 border-b border-line">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500/10 text-brand-700">
            <Building2 size={20} />
          </div>
          <div>
            <h2 className="font-bold text-ink">Bank details (owner only)</h2>
            <p className="text-xs text-neutral-500">
              Used for your payouts later. Staff accounts cannot view or edit this.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="onb-bank" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Bank name
            </label>
            <select
              id="onb-bank"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="input min-h-12 w-full bg-white"
            >
              {NIGERIAN_BANKS.map((b) => (
                <option key={b.code} value={b.name}>{b.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="onb-acct-num" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Account number (10 digits)
            </label>
            <input
              id="onb-acct-num"
              type="text"
              inputMode="numeric"
              pattern="[0-9]{10}"
              maxLength={10}
              required
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="0123456789"
              className="input min-h-12 w-full tracking-widest font-mono"
            />
          </div>

          <div>
            <label htmlFor="onb-acct-name" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Account name
            </label>
            <input
              id="onb-acct-name"
              type="text"
              required
              minLength={2}
              maxLength={160}
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="Exact name on the bank account"
              className="input min-h-12 w-full"
            />
          </div>
        </div>
      </Card>

      <Button type="submit" disabled={submitting} className="w-full sm:w-auto sm:min-w-60">
        <CheckCircle2 size={18} />
        {submitting ? 'Sending application…' : 'Submit store for approval'}
      </Button>
    </form>
  );
}
