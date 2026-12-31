'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Bike, Clock3, RefreshCw, ShieldCheck } from 'lucide-react';

interface RiderRow {
  id: string;
  user_id: string;
  approval_status: string;
  is_online: boolean;
  last_seen_at: string | null;
  plate_number: string | null;
  profile: { full_name: string; phone: string | null } | null;
  serviceArea: { city: string; state: string } | null;
}

export function AdminRidersPanel() {
  const [riders, setRiders] = useState<RiderRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [target, setTarget] = useState<RiderRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/admin/riders');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load riders.');
      setRiders(payload.riders || []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load riders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function saveStatus() {
    if (!target || busy) return;
    if (reason.trim().length < 3) {
      setNotice('Add a reason before changing rider access.');
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const status = target.approval_status === 'suspended' ? 'active' : 'suspended';
      const response = await fetch(`/api/admin/riders/${target.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, reason }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not update rider status.');
      setNotice(status === 'active' ? 'Rider access reinstated.' : 'Rider access suspended.');
      setTarget(null);
      setReason('');
      await load();
    } catch (saveError) {
      setNotice(saveError instanceof Error ? saveError.message : 'Could not update rider status.');
    } finally {
      setBusy(false);
    }
  }

  const onlineCount = riders.filter((rider) => rider.is_online && rider.approval_status === 'approved').length;
  const pendingCount = riders.filter((rider) => rider.approval_status === 'pending').length;
  const visibleRiders = riders.filter((rider) => [
    rider.profile?.full_name,
    rider.profile?.phone,
    rider.plate_number,
    rider.serviceArea?.city,
    rider.serviceArea?.state,
  ].some((value) => value?.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())));

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Riders</h1>
          <p className="mt-1 text-sm text-neutral-600">Monitor rider approval, availability and last-seen status.</p>
        </div>
        <button type="button" className="btn-secondary min-h-12" onClick={() => void load()}><RefreshCw size={17} /> Refresh</button>
      </header>

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Rider totals">
        {[
          { label: 'Total riders', value: riders.length, icon: Bike },
          { label: 'Online now', value: onlineCount, icon: Clock3 },
          { label: 'Pending approval', value: pendingCount, icon: ShieldCheck },
        ].map((item) => {
          const Icon = item.icon;
          return <article key={item.label} className="rounded-2xl border border-line bg-white p-4"><div className="flex items-center gap-2 text-sm font-semibold text-neutral-600"><Icon size={17} />{item.label}</div><p className="mt-2 text-2xl font-extrabold text-ink">{loading ? '...' : item.value}</p></article>;
        })}
      </section>

      <label className="block text-sm font-semibold text-ink">Search riders
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, phone, plate or town" className="input mt-1 min-h-12 w-full" />
      </label>

      {notice && <p className="rounded-xl bg-soft p-3 text-sm text-ink" role="status">{notice}</p>}
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4" role="alert"><p className="font-bold text-red-950">Riders unavailable</p><p className="mt-1 text-sm text-red-900">{error}</p><button className="btn-secondary mt-3 min-h-12" onClick={() => void load()} type="button">Retry</button></div>}
      {loading ? (
        <div className="space-y-3" aria-label="Loading riders">{[0, 1, 2].map((item) => <div key={item} className="h-28 animate-pulse rounded-2xl bg-soft" />)}</div>
      ) : !error && !visibleRiders.length ? (
        <div className="rounded-2xl border border-line bg-white p-8 text-center"><Bike className="mx-auto text-neutral-500" size={28} /><h2 className="mt-3 font-bold text-ink">{riders.length ? 'No riders match this search' : 'No riders found'}</h2><p className="mt-1 text-sm text-neutral-600">{riders.length ? 'Try another name, phone, plate or town.' : 'Approved rider profiles will appear here.'}</p></div>
      ) : (
        <div className="space-y-3">
          {visibleRiders.map((rider) => (
            <article key={rider.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-bold text-ink">{rider.profile?.full_name || 'Rider'}</h2>
                  <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${rider.approval_status === 'approved' ? 'bg-green-100 text-green-900' : rider.approval_status === 'suspended' ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-950'}`}>{rider.approval_status}</span>
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${rider.is_online ? 'bg-green-100 text-green-900' : 'bg-neutral-100 text-neutral-700'}`}>{rider.is_online ? 'Online' : 'Offline'}</span>
                </div>
                <p className="mt-1 text-sm text-neutral-700">{rider.profile?.phone || 'No phone number'} · {rider.plate_number || 'Plate not provided'}</p>
                <p className="mt-1 text-sm text-neutral-600">{rider.serviceArea ? `${rider.serviceArea.city}${rider.serviceArea.state ? `, ${rider.serviceArea.state}` : ''}` : 'Service town not set'} · Last seen {rider.last_seen_at ? new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(rider.last_seen_at)) : 'unavailable'}</p>
              </div>
              {['approved', 'suspended'].includes(rider.approval_status) && (
                <button type="button" className={`min-h-12 rounded-xl px-4 font-bold ${rider.approval_status === 'approved' ? 'border border-red-200 text-red-800 hover:bg-red-50' : 'border border-line bg-white text-ink hover:bg-soft'}`} onClick={() => { setTarget(rider); setReason(''); }}>
                  {rider.approval_status === 'approved' ? 'Suspend rider' : 'Reinstate rider'}
                </button>
              )}
            </article>
          ))}
        </div>
      )}

      {target && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="rider-status-title">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <h2 id="rider-status-title" className="text-lg font-bold text-ink">{target.approval_status === 'suspended' ? 'Reinstate rider' : 'Suspend rider'}</h2>
            <p className="mt-1 text-sm text-neutral-600">{target.profile?.full_name || 'Rider'} will be taken offline while this change is applied.</p>
            <label className="mt-4 block text-sm font-semibold text-ink">Reason
              <textarea rows={3} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} className="input mt-1 min-h-24 w-full" />
            </label>
            <div className="mt-4 flex gap-2">
              <button type="button" className="btn-secondary min-h-12 flex-1" onClick={() => setTarget(null)}>Cancel</button>
              <button type="button" className="btn-primary min-h-12 flex-1" disabled={busy} onClick={() => void saveStatus()}>{busy ? (target.approval_status === 'suspended' ? 'Reinstating rider...' : 'Suspending rider...') : 'Confirm'}</button>
            </div>
            {notice && <p className="mt-3 flex items-center gap-2 text-sm text-red-800" role="alert"><AlertCircle size={16} />{notice}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
