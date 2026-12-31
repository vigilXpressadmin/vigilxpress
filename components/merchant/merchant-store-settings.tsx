'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Clock, Flame, Save, ShieldAlert, Store } from 'lucide-react';
import { Button, Card, ErrorState, Skeleton, Toggle } from '@/components/ui/design-system';
import { useToast } from '@/components/ui/toast';
import {
  DAY_LABELS,
  DEFAULT_OPENING_HOURS,
  NIGERIAN_BANKS,
  PREP_TIME_OPTIONS,
  formatEtaLabel,
} from '@/lib/merchant/constants';

interface HourRow {
  day_of_week: number;
  opens_at: string | null;
  closes_at: string | null;
  is_closed: boolean;
}

function normalizeTime(value: string | null | undefined, fallback: string) {
  if (!value) return fallback;
  return value.slice(0, 5);
}

export function MerchantStoreSettings() {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memberRole, setMemberRole] = useState<'owner' | 'staff'>('owner');
  const [storeName, setStoreName] = useState('');
  const [town, setTown] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [busyMode, setBusyMode] = useState(false);
  const [busyExtraMinutes, setBusyExtraMinutes] = useState(15);
  const [defaultPrepMinutes, setDefaultPrepMinutes] = useState(20);
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [hours, setHours] = useState<HourRow[]>(DEFAULT_OPENING_HOURS);

  // Bank details (owner only; never fetched or rendered for merchant_staff)
  const [bankName, setBankName] = useState<string>(NIGERIAN_BANKS[0].name);
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');

  const isOwner = memberRole === 'owner';

  const loadStore = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/merchant/store', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || 'Could not load store settings.');
        return;
      }
      setMemberRole(json.memberRole || 'owner');
      setStoreName(json.store?.name || json.merchant?.business_name || '');
      setTown(json.store?.town || json.merchant?.town || '');
      setIsOpen(Boolean(json.store?.is_open));
      setBusyMode(Boolean(json.store?.busy_mode));
      setBusyExtraMinutes(Number(json.store?.busy_extra_minutes) || 15);
      setDefaultPrepMinutes(Number(json.store?.default_prep_minutes) || 20);
      setAddress(json.store?.address || json.merchant?.address || '');
      setPhone(json.store?.phone || json.merchant?.phone || '');
      setWhatsappNumber(json.store?.whatsapp_number || json.merchant?.whatsapp_number || '');

      const existingHours: HourRow[] = json.hours || [];
      setHours(
        DEFAULT_OPENING_HOURS.map((def) => {
          const match = existingHours.find((h) => h.day_of_week === def.day_of_week);
          return match
            ? {
                day_of_week: def.day_of_week,
                opens_at: normalizeTime(match.opens_at, def.opens_at),
                closes_at: normalizeTime(match.closes_at, def.closes_at),
                is_closed: Boolean(match.is_closed),
              }
            : def;
        })
      );

      if (json.memberRole === 'owner' && json.bankAccount) {
        setBankName(json.bankAccount.bank_name || NIGERIAN_BANKS[0].name);
        setAccountNumber(json.bankAccount.account_number || '');
        setAccountName(json.bankAccount.account_name || '');
      }
    } catch {
      setError('Could not reach the server. Check your internet and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStore();
  }, [loadStore]);

  const updateHour = (day: number, patch: Partial<HourRow>) => {
    setHours((prev) => prev.map((h) => (h.day_of_week === day ? { ...h, ...patch } : h)));
  };

  const quickToggle = async (field: 'is_open' | 'busy_mode', nextValue: boolean) => {
    if (!isOwner || saving) return;
    if (field === 'is_open') setIsOpen(nextValue);
    if (field === 'busy_mode') setBusyMode(nextValue);
    try {
      const res = await fetch('/api/merchant/store', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: nextValue }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (field === 'is_open') setIsOpen(!nextValue);
        if (field === 'busy_mode') setBusyMode(!nextValue);
        showToast(json?.error || 'Could not update store status.', 'error');
        return;
      }
      showToast(
        field === 'is_open'
          ? nextValue
            ? 'Your store is now open.'
            : 'Your store is now closed.'
          : nextValue
            ? 'Busy mode turned on.'
            : 'Busy mode turned off.',
        'success'
      );
    } catch {
      if (field === 'is_open') setIsOpen(!nextValue);
      if (field === 'busy_mode') setBusyMode(!nextValue);
      showToast('Lost connection. Change was not saved.', 'error');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || saving) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        is_open: isOpen,
        busy_mode: busyMode,
        busy_extra_minutes: busyExtraMinutes,
        default_prep_minutes: defaultPrepMinutes,
        address: address.trim(),
        phone: phone.trim(),
        whatsapp_number: whatsappNumber.trim(),
        hours: hours.map((h) => ({
          day_of_week: h.day_of_week,
          is_closed: h.is_closed,
          opens_at: h.is_closed ? null : normalizeTime(h.opens_at, '08:00'),
          closes_at: h.is_closed ? null : normalizeTime(h.closes_at, '21:00'),
        })),
      };

      if (accountNumber.trim() && accountName.trim()) {
        if (!/^[0-9]{10}$/.test(accountNumber.trim())) {
          showToast('Bank account number must be 10 digits.', 'error');
          setSaving(false);
          return;
        }
        const bankMeta = NIGERIAN_BANKS.find((b) => b.name === bankName);
        payload.bankAccount = {
          bank_name: bankName,
          bank_code: bankMeta?.code || '',
          account_number: accountNumber.trim(),
          account_name: accountName.trim(),
        };
      }

      const res = await fetch('/api/merchant/store', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json?.error || 'Could not save settings.', 'error');
        return;
      }
      showToast('Store settings saved.', 'success');
    } catch {
      showToast('Lost connection. Settings were not saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 max-w-3xl">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (error) {
    return <ErrorState title="Store settings unavailable" description={error} onRetry={loadStore} />;
  }

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">Store</h1>
        <p className="mt-1 text-sm text-neutral-600">
          {storeName}{town ? ` · ${town}, Ogun State` : ''}
        </p>
      </div>

      {!isOwner && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <ShieldAlert size={20} className="shrink-0 mt-0.5 text-amber-700" />
          <p>
            Staff view: only the store owner can change store settings, opening hours, or bank details.
          </p>
        </div>
      )}

      {/* Open / Closed + Busy mode */}
      <Card className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500/10 text-brand-700">
              <Store size={20} />
            </div>
            <div>
              <h2 className="font-bold text-ink">Store open</h2>
              <p className="text-xs text-neutral-500">
                {isOpen ? 'Customers can place orders right now' : 'Closed — no new orders allowed'}
              </p>
            </div>
          </div>
          <Toggle
            checked={isOpen}
            disabled={!isOwner}
            onChange={(next) => quickToggle('is_open', next)}
            label="Store open switch"
          />
        </div>

        <div className="border-t border-line pt-4 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/10 text-amber-700">
                <Flame size={20} />
              </div>
              <div>
                <h2 className="font-bold text-ink">Busy mode</h2>
                <p className="text-xs text-neutral-500">
                  Adds extra minutes to the time shown to customers ({formatEtaLabel(defaultPrepMinutes, busyMode, busyExtraMinutes)})
                </p>
              </div>
            </div>
            <Toggle
              checked={busyMode}
              disabled={!isOwner}
              onChange={(next) => quickToggle('busy_mode', next)}
              label="Busy mode switch"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="store-prep" className="block text-xs font-bold text-neutral-700 mb-1.5">
                Default prep time
              </label>
              <select
                id="store-prep"
                disabled={!isOwner}
                value={defaultPrepMinutes}
                onChange={(e) => setDefaultPrepMinutes(Number(e.target.value))}
                className="input min-h-12 w-full bg-white disabled:bg-neutral-100"
              >
                {PREP_TIME_OPTIONS.map((mins) => (
                  <option key={mins} value={mins}>{mins} minutes</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="store-extra" className="block text-xs font-bold text-neutral-700 mb-1.5">
                Extra minutes when busy
              </label>
              <select
                id="store-extra"
                disabled={!isOwner}
                value={busyExtraMinutes}
                onChange={(e) => setBusyExtraMinutes(Number(e.target.value))}
                className="input min-h-12 w-full bg-white disabled:bg-neutral-100"
              >
                {[10, 15, 20, 30, 45].map((mins) => (
                  <option key={mins} value={mins}>+{mins} minutes</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </Card>

      {/* Contact & address */}
      <Card className="space-y-4">
        <h2 className="font-bold text-ink">Contact &amp; address</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="store-address" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Address
            </label>
            <input
              id="store-address"
              type="text"
              disabled={!isOwner}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="input min-h-12 w-full disabled:bg-neutral-100"
            />
          </div>
          <div>
            <label htmlFor="store-phone" className="block text-xs font-bold text-neutral-700 mb-1.5">
              Phone
            </label>
            <input
              id="store-phone"
              type="tel"
              disabled={!isOwner}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="input min-h-12 w-full disabled:bg-neutral-100"
            />
          </div>
          <div>
            <label htmlFor="store-wa" className="block text-xs font-bold text-neutral-700 mb-1.5">
              WhatsApp number
            </label>
            <input
              id="store-wa"
              type="tel"
              disabled={!isOwner}
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              className="input min-h-12 w-full disabled:bg-neutral-100"
            />
          </div>
        </div>
      </Card>

      {/* Opening hours */}
      <Card className="space-y-4">
        <div className="flex items-center gap-3 pb-2 border-b border-line">
          <Clock size={18} className="text-brand-600" />
          <h2 className="font-bold text-ink">Opening hours</h2>
        </div>

        <div className="space-y-2">
          {hours.map((h) => (
            <div
              key={h.day_of_week}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-line bg-soft/40 p-3"
            >
              <label className="flex min-h-12 items-center gap-3 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  disabled={!isOwner}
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
                    disabled={!isOwner}
                    aria-label={`${DAY_LABELS[h.day_of_week]} opens at`}
                    value={normalizeTime(h.opens_at, '08:00')}
                    onChange={(e) => updateHour(h.day_of_week, { opens_at: e.target.value })}
                    className="input min-h-12 !py-1.5 text-sm disabled:bg-neutral-100"
                  />
                  <span className="text-xs text-neutral-500">to</span>
                  <input
                    type="time"
                    disabled={!isOwner}
                    aria-label={`${DAY_LABELS[h.day_of_week]} closes at`}
                    value={normalizeTime(h.closes_at, '21:00')}
                    onChange={(e) => updateHour(h.day_of_week, { closes_at: e.target.value })}
                    className="input min-h-12 !py-1.5 text-sm disabled:bg-neutral-100"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Bank details — OWNER ONLY (never returned or rendered for merchant_staff) */}
      {isOwner && (
        <Card className="space-y-4">
          <div className="flex items-center gap-3 pb-2 border-b border-line">
            <Building2 size={18} className="text-brand-600" />
            <div>
              <h2 className="font-bold text-ink">Bank details (owner only)</h2>
              <p className="text-xs text-neutral-500">Hidden from staff accounts.</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="store-bank" className="block text-xs font-bold text-neutral-700 mb-1.5">
                Bank name
              </label>
              <select
                id="store-bank"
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
              <label htmlFor="store-acct-num" className="block text-xs font-bold text-neutral-700 mb-1.5">
                Account number (10 digits)
              </label>
              <input
                id="store-acct-num"
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="0123456789"
                className="input min-h-12 w-full font-mono tracking-widest"
              />
            </div>
            <div>
              <label htmlFor="store-acct-name" className="block text-xs font-bold text-neutral-700 mb-1.5">
                Account name
              </label>
              <input
                id="store-acct-name"
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="Account holder name"
                className="input min-h-12 w-full"
              />
            </div>
          </div>
        </Card>
      )}

      {isOwner && (
        <Button type="submit" disabled={saving} className="w-full sm:w-auto sm:min-w-56">
          <Save size={18} />
          {saving ? 'Saving…' : 'Save store settings'}
        </Button>
      )}
    </form>
  );
}
