'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, ChevronDown, MapPin, Phone, ShieldCheck, Navigation } from 'lucide-react';
import { OrderChat } from '@/components/customer/order-chat';
import { createClient } from '@/lib/supabase/client';

interface RiderActiveJob {
  assignmentId: string;
  jobId: string;
  orderGroupId: string;
  assignmentStatus: string;
  jobStatus: string;
  pickup: { name: string; area: string; address: string | null; phone: string | null; whatsapp: string | null };
  dropoff: { area: string; address: string | null };
  customer: { name: string | null; phone: string | null };
  merchants: Array<{ name: string; phone: string | null; whatsapp: string | null }>;
  orderIds: string[];
  orderStatuses: string[];
}

interface JobsResponse {
  riderId: string;
  userId: string;
  isOnline: boolean;
  jobs: RiderActiveJob[];
}

function mapsUrl(address: string | null, area: string) {
  const query = address ? `${address}, ${area}` : area;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function whatsappUrl(phone: string | null) {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits}`;
}

export function RiderActivePanel() {
  const router = useRouter();
  const watchId = useRef<number | null>(null);
  const lastLocationSent = useRef(0);
  const [data, setData] = useState<JobsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pinOrderId, setPinOrderId] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [pinNotice, setPinNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/rider/jobs');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load active delivery.');
      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load active delivery.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void fetch('/api/rider/availability')
        .then(async (response) => {
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error || 'Could not refresh availability.');
          setData((current) => current ? { ...current, isOnline: payload.isOnline } : current);
        })
        .catch((availabilityError: unknown) => {
          setActionError(availabilityError instanceof Error ? availabilityError.message : 'Could not refresh availability.');
        });
    }, 15000);
    return () => window.clearInterval(interval);
  }, []);

  const activeJobs = data?.jobs.filter((job) => job.assignmentStatus === 'accepted') || [];
  const hasActiveDelivery = activeJobs.some((job) => job.jobStatus !== 'delivered');

  useEffect(() => {
    if (!data?.isOnline || !hasActiveDelivery || !navigator.geolocation) {
      if (watchId.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId.current);
        watchId.current = null;
      }
      return;
    }

    watchId.current = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        if (now - lastLocationSent.current < 12000) return;
        lastLocationSent.current = now;
        void fetch('/api/rider/location', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          }),
        }).then(async (response) => {
          if (!response.ok) {
            const payload = await response.json();
            setActionError(payload.error || 'Location could not be updated.');
          }
        }).catch(() => setActionError('Location update failed. Check your connection.'));
      },
      () => setActionError('Location access was denied. Allow it in your phone settings to share your live position.'),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );

    return () => {
      if (watchId.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId.current);
        watchId.current = null;
      }
    };
  }, [data?.isOnline, hasActiveDelivery]);

  useEffect(() => {
    if (!data?.riderId) return;
    const client = createClient();
    const channel = client
      .channel(`rider-active-${data.riderId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'delivery_assignments',
        filter: `rider_id=eq.${data.riderId}`,
      }, () => void load())
      .subscribe((status: string) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setActionError('Live delivery updates disconnected. Retry to refresh.');
        }
      });
    return () => {
      void client.removeChannel(channel);
    };
  }, [data?.riderId, load]);

  async function updateOrder(orderId: string, action: 'picked_up' | 'arriving' | 'verify_pin') {
    setBusy(true);
    setActionError(null);
    setPinNotice(null);
    try {
      const response = await fetch(`/api/rider/orders/${orderId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'verify_pin' ? { action, pin } : { action }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not update this delivery.');

      if (action === 'verify_pin') {
        const result = payload.result as { status?: string; attempts_remaining?: number; locked_until?: string };
        if (result.status === 'invalid_pin') {
          setPinNotice(`That PIN is incorrect. ${result.attempts_remaining ?? 0} attempts remaining.`);
          setPin('');
          return;
        }
        if (result.status === 'locked') {
          setPinNotice('PIN entry is locked for 15 minutes after too many incorrect attempts.');
          return;
        }
        if (result.status === 'delivered' || result.status === 'already_delivered') {
          setPinNotice('Delivery completed. Your earnings have been updated.');
          setPinOrderId(null);
          setPin('');
        }
      } else if (action === 'picked_up') {
        setPinNotice('Pickup confirmed. Head to the customer.');
      }
      await load();
    } catch (updateError) {
      setActionError(updateError instanceof Error ? updateError.message : 'Could not update this delivery.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <div className="space-y-4" aria-label="Loading your active delivery"><p className="text-sm text-neutral-600">Loading your active delivery...</p><div className="h-24 animate-pulse rounded-2xl bg-soft" /><div className="h-56 animate-pulse rounded-2xl bg-soft" /></div>;
  }

  return (
    <div className="space-y-5 pb-24">
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Active</h1>
        <p className="mt-1 text-sm text-neutral-600">Follow the delivery steps and confirm drop-off with the customer PIN.</p>
      </header>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4" role="alert">
          <p className="font-bold text-red-950">Active delivery unavailable</p>
          <p className="mt-1 text-sm text-red-900">{error}</p>
          <button type="button" className="btn-secondary mt-3 min-h-12" onClick={() => void load()}>Retry</button>
        </div>
      )}
      {actionError && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="alert">{actionError}</p>}
      {pinNotice && <p className="rounded-xl border border-line bg-soft p-3 text-sm text-ink" role="status">{pinNotice}</p>}

      {!activeJobs.length && (
        <div className="rounded-2xl border border-line bg-white p-6 text-center">
          <Navigation className="mx-auto text-neutral-500" size={28} />
          <h2 className="mt-3 font-bold text-ink">No active delivery</h2>
          <p className="mt-1 text-sm text-neutral-600">Accepted jobs will appear here.</p>
          <button type="button" className="btn-primary mt-4 min-h-12" onClick={() => router.push('/rider/jobs')}>View Jobs</button>
        </div>
      )}

      {activeJobs.map((job) => {
        const orderStatus = job.orderStatuses[0] || '';
        const orderId = job.orderIds[0];
        const delivered = job.jobStatus === 'delivered';
        const pickedUp = ['picked_up', 'in_transit', 'delivered'].includes(orderStatus);
        const arriving = ['in_transit', 'delivered'].includes(orderStatus);
        const customerWhatsapp = whatsappUrl(job.customer.phone);
        const merchant = job.merchants[0] || { name: job.pickup.name, phone: job.pickup.phone, whatsapp: job.pickup.whatsapp };
        const merchantWhatsapp = whatsappUrl(merchant.whatsapp);

        return (
          <article key={job.jobId} className="space-y-4 rounded-2xl border border-line bg-white p-4 shadow-sm">
            <header>
              <p className="text-xs font-bold uppercase tracking-wide text-neutral-600">Delivery in progress</p>
              <h2 className="mt-1 text-lg font-bold text-ink">{job.pickup.name}</h2>
            </header>

            <ol className="space-y-3" aria-label="Delivery steps">
              {[
                { label: 'Go to pickup', done: pickedUp },
                { label: 'Picked up', done: pickedUp },
                { label: 'Arriving', done: arriving },
                { label: 'Enter PIN', done: delivered },
              ].map((step, index) => (
                <li key={step.label} className="flex items-center gap-3">
                  <span className={`grid h-8 w-8 flex-none place-items-center rounded-full text-sm font-bold ${step.done ? 'bg-green-100 text-green-900' : 'bg-soft text-neutral-700'}`}>{step.done ? '✓' : index + 1}</span>
                  <span className={`font-semibold ${step.done ? 'text-green-900' : 'text-ink'}`}>{step.label}</span>
                </li>
              ))}
            </ol>

            <section className="space-y-3 rounded-xl border border-line bg-soft/50 p-3" aria-label="Pickup and drop-off">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">Pickup</p>
                <p className="mt-1 break-words text-sm font-semibold text-ink">{job.pickup.address || job.pickup.area}</p>
              </div>
              <div className="border-t border-line pt-3">
                <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">Drop-off</p>
                <p className="mt-1 break-words text-sm font-semibold text-ink">{job.dropoff.address || job.dropoff.area}</p>
              </div>
            </section>

            {!delivered && (
              <div className="grid grid-cols-2 gap-3">
                {!pickedUp && (
                  <>
                    <a className="btn-secondary min-h-12" href={mapsUrl(job.pickup.address, job.pickup.area)} target="_blank" rel="noreferrer"><Navigation size={17} /> Navigate</a>
                    {merchant.phone ? (
                      <a className="btn-secondary min-h-12" href={`tel:${merchant.phone}`}><Phone size={16} /> Call merchant</a>
                    ) : <span />}
                    <button type="button" className="btn-primary min-h-12 col-span-2" disabled={busy} onClick={() => orderId && void updateOrder(orderId, 'picked_up')}>Confirm pickup</button>
                  </>
                )}
                {pickedUp && !arriving && (
                  <>
                    <a className="btn-secondary min-h-12" href={mapsUrl(job.dropoff.address, job.dropoff.area)} target="_blank" rel="noreferrer"><Navigation size={17} /> Navigate</a>
                    {job.customer.phone ? (
                      <a className="btn-secondary min-h-12" href={`tel:${job.customer.phone}`}><Phone size={16} /> Call customer</a>
                    ) : <span />}
                  </>
                )}
                {pickedUp && !arriving && (
                  <button type="button" className="btn-primary min-h-12 col-span-2" disabled={busy} onClick={() => orderId && void updateOrder(orderId, 'arriving')}>Mark as arriving</button>
                )}
                {arriving && (
                  <button type="button" className="btn-primary min-h-12 col-span-2" onClick={() => { setPinOrderId(orderId || null); setPin(''); setPinNotice(null); }}>Enter PIN</button>
                )}
              </div>
            )}

            {pinOrderId === orderId && (
              <section className="rounded-xl border border-line bg-soft/50 p-3">
                <h3 className="flex items-center gap-2 font-bold text-ink"><ShieldCheck size={18} /> Enter delivery PIN</h3>
                <p className="mt-1 text-sm text-neutral-600">Ask the customer for their 4-digit PIN. Do not mark the delivery complete without it.</p>
                <div className="mt-3 flex items-center justify-between rounded-xl bg-white px-4 py-3">
                  <span className="text-sm text-neutral-600">PIN</span>
                  <span className="text-xl font-extrabold tracking-[0.3em] text-ink" aria-live="polite">{pin.padEnd(4, '•')}</span>
                  <button type="button" className="min-h-12 min-w-12 rounded-lg font-semibold text-neutral-700" onClick={() => setPin('')}>Clear</button>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((digit) => (
                    <button key={digit} type="button" disabled={pin.length >= 4} className="min-h-12 rounded-xl border border-line bg-white text-lg font-bold text-ink disabled:opacity-50" onClick={() => setPin((current) => current.length < 4 ? current + digit : current)} aria-label={`Add digit ${digit}`}>{digit}</button>
                  ))}
                </div>
                <button type="button" className="btn-primary mt-3 min-h-12 w-full" disabled={busy || pin.length !== 4} onClick={() => void updateOrder(orderId, 'verify_pin')}>Verify PIN</button>
              </section>
            )}

            <details className="rounded-xl border border-line p-3">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-ink">
                Order summary <ChevronDown size={18} />
              </summary>
              <div className="mt-2 space-y-3 text-sm text-neutral-700">
                <p className="flex items-start gap-2"><MapPin size={16} className="mt-0.5 flex-none" />Pickup: {job.pickup.address || job.pickup.area}</p>
                <p className="flex items-start gap-2"><MapPin size={16} className="mt-0.5 flex-none" />Drop-off: {job.dropoff.address || job.dropoff.area}</p>
                <div className="flex flex-wrap gap-2">
                  {merchantWhatsapp && <a className="btn-secondary min-h-12" href={merchantWhatsapp} target="_blank" rel="noreferrer">WhatsApp merchant</a>}
                  {customerWhatsapp && <a className="btn-secondary min-h-12" href={customerWhatsapp} target="_blank" rel="noreferrer">WhatsApp customer</a>}
                </div>
              </div>
            </details>

            {!delivered && data?.userId && (
              <OrderChat
                orderGroupId={job.orderGroupId}
                userId={data.userId}
                initialClosed={false}
                triggerPlacement="inline"
              />
            )}
          </article>
        );
      })}
    </div>
  );
}
