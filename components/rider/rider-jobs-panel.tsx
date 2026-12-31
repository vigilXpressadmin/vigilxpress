'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Bell, Bike, MapPin, Navigation, Volume2 } from 'lucide-react';
import { formatKobo } from '@/lib/shared/money';
import { createClient } from '@/lib/supabase/client';
import { OrderAlertSound, requestWakeLock } from '@/lib/merchant/sound-alert';

interface RiderJob {
  assignmentId: string;
  jobId: string;
  assignmentStatus: 'offered' | 'accepted';
  offeredAt: string;
  jobStatus: string;
  feeKobo: number;
  distance: string;
  pickup: { name: string; area: string };
  dropoff: { area: string };
}

interface Availability {
  canGoOnline: boolean;
  isOnline: boolean;
  approvalStatus: string | null;
}

function getSecondsRemaining(offeredAt: string) {
  return Math.max(0, 30 - Math.floor((Date.now() - new Date(offeredAt).getTime()) / 1000));
}

export function RiderJobsPanel() {
  const router = useRouter();
  const sound = useRef<OrderAlertSound | null>(null);
  const wakeLock = useRef<WakeLockSentinel | null>(null);
  const riderId = useRef<string | null>(null);
  const seenOffers = useRef<Set<string>>(new Set());
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [jobs, setJobs] = useState<RiderJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyJob, setBusyJob] = useState<string | null>(null);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [remainingTick, setRemainingTick] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);

  const loadJobs = useCallback(async () => {
    const response = await fetch('/api/rider/jobs');
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not load delivery jobs.');
    riderId.current = payload.riderId;
    setJobs(payload.jobs);
    for (const job of payload.jobs as RiderJob[]) {
      if (job.assignmentStatus === 'offered' && !seenOffers.current.has(job.assignmentId)) {
        seenOffers.current.add(job.assignmentId);
        setNotice(null);
        const sentinel = await requestWakeLock();
        if (sentinel) wakeLock.current = sentinel;
        if (sound.current?.isUnlocked()) sound.current.startLoop();
      }
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/rider/availability');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load rider status.');
      setAvailability(payload);
      if (payload.canGoOnline && payload.isOnline) {
        await loadJobs();
      } else {
        setJobs([]);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load rider status.');
    } finally {
      setLoading(false);
    }
  }, [loadJobs]);

  useEffect(() => {
    sound.current = new OrderAlertSound();
    void load();
    const interval = window.setInterval(() => setRemainingTick((tick) => tick + 1), 1000);
    return () => {
      window.clearInterval(interval);
      sound.current?.destroy();
      if (wakeLock.current && wakeLock.current.release) void wakeLock.current.release();
    };
  }, [load]);

  useEffect(() => {
    if (!availability?.isOnline || !riderId.current) return;
    const client = createClient();
    const channel = client
      .channel(`rider-offers-${riderId.current}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'delivery_assignments',
        filter: `rider_id=eq.${riderId.current}`,
      }, () => {
        void loadJobs().catch((loadError: unknown) => {
          setError(loadError instanceof Error ? loadError.message : 'Live delivery offers could not be refreshed.');
        });
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Live offers disconnected. Retry to reconnect.');
        }
      });
    return () => {
      void client.removeChannel(channel);
    };
  }, [availability?.isOnline, loadJobs]);

  useEffect(() => {
    const freshOffers = jobs.filter(
      (job) => job.assignmentStatus === 'offered' && getSecondsRemaining(job.offeredAt) > 0
    );
    if (!freshOffers.length) {
      if (jobs.some((job) => job.assignmentStatus === 'offered')) {
        setNotice((current) => current === 'This offer has expired. Stay online for another job.'
          ? current
          : 'This offer has expired. Stay online for another job.');
      }
      sound.current?.stopLoop();
      if (wakeLock.current) {
        void wakeLock.current.release();
        wakeLock.current = null;
      }
    }
  }, [jobs, remainingTick]);

  async function setOnline(nextOnline: boolean) {
    if (onlineBusy || !availability?.canGoOnline) return;
    setOnlineBusy(true);
    setNotice(null);
    try {
      if (nextOnline) {
        if (!navigator.geolocation) throw new Error('Location access is off. Allow location in your browser settings, then try again.');
        await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(
            resolve,
            () => reject(new Error('Location access is off. Allow location in your browser settings, then try again.')),
            { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
          );
        });
        const unlocked = await sound.current?.unlock();
        setSoundEnabled(Boolean(unlocked));
      }
      const response = await fetch('/api/rider/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ online: nextOnline }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not change your availability.');
      setAvailability((current) => current ? { ...current, isOnline: payload.isOnline } : current);
      if (!payload.isOnline) {
        sound.current?.stopLoop();
        await load();
      } else {
        await loadJobs();
      }
    } catch (changeError) {
      setNotice(changeError instanceof Error ? changeError.message : 'Could not change your availability.');
    } finally {
      setOnlineBusy(false);
    }
  }

  async function respond(job: RiderJob, action: 'accept' | 'decline') {
    setBusyJob(job.jobId);
    setNotice(null);
    try {
      const response = await fetch(`/api/rider/jobs/${job.jobId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || (action === 'accept' ? 'Job taken.' : 'Could not decline this job.'));
      sound.current?.stopLoop();
      if (wakeLock.current) {
        await wakeLock.current.release();
        wakeLock.current = null;
      }
      setNotice(action === 'accept' ? 'Job accepted. Open Active to continue.' : 'Offer declined.');
      await loadJobs();
      if (action === 'accept') router.push('/rider/active');
    } catch (respondError) {
      setNotice(respondError instanceof Error ? respondError.message : 'Could not respond to this offer.');
      await loadJobs().catch(() => undefined);
    } finally {
      setBusyJob(null);
    }
  }

  async function enableSound() {
    const unlocked = await sound.current?.unlock();
    setSoundEnabled(Boolean(unlocked));
    if (unlocked && jobs.some((job) => job.assignmentStatus === 'offered')) sound.current?.startLoop();
  }

  if (loading) {
    return <div className="space-y-4" aria-label="Checking your rider status"><p className="text-sm text-neutral-600">Checking your rider status...</p><div className="h-28 animate-pulse rounded-2xl bg-soft" /><div className="h-48 animate-pulse rounded-2xl bg-soft" /></div>;
  }

  return (
    <div className="space-y-5 pb-24">
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Jobs</h1>
        <p className="mt-1 text-sm text-neutral-600">Go online to receive delivery offers in your service area.</p>
      </header>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle size={19} className="mt-0.5 flex-none text-red-700" />
            <div className="flex-1"><p className="font-bold text-red-950">Jobs unavailable</p><p className="mt-1 text-sm text-red-900">{error}</p></div>
            <button type="button" className="btn-secondary min-h-12" onClick={() => void load()}>Try again</button>
          </div>
        </div>
      )}

      {availability && !availability.canGoOnline && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-bold text-amber-950">
            {availability.approvalStatus === 'rejected' ? 'Application needs an update' : 'Pending approval'}
          </h2>
          <p className="mt-1 text-sm text-amber-900">You cannot go online until your rider account is approved. Check Profile for your application status.</p>
          <button type="button" className="btn-secondary mt-3 min-h-12" onClick={() => router.push('/rider/profile')}>Open Profile</button>
        </section>
      )}

      {availability?.canGoOnline && (
        <section className="rounded-2xl border border-line bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className={`grid h-11 w-11 place-items-center rounded-full ${availability.isOnline ? 'bg-green-100 text-green-800' : 'bg-soft text-neutral-700'}`}>
                <Bike size={21} />
              </span>
              <div>
                <p className="font-bold text-ink">{availability.isOnline ? 'You are online' : 'You are offline'}</p>
                <p className="text-sm text-neutral-600">{availability.isOnline ? 'New offers can reach you.' : 'Go online to receive delivery offers.'}</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={availability.isOnline}
              aria-label={availability.isOnline ? 'Go offline' : 'Go online to receive delivery offers'}
              disabled={onlineBusy}
              onClick={() => void setOnline(!availability.isOnline)}
              className={`relative inline-flex h-12 w-20 flex-none items-center rounded-full p-1 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:opacity-50 ${availability.isOnline ? 'bg-brand-700' : 'bg-neutral-500'}`}
            >
              <span className={`h-10 w-10 rounded-full bg-white shadow transition-transform ${availability.isOnline ? 'translate-x-8' : ''}`} />
            </button>
          </div>
          {!availability.isOnline && <p className="mt-3 text-sm text-neutral-600">Location is used only while you are online to share your live position with dispatch. Allow location to receive nearby jobs.</p>}
          {onlineBusy && !availability.isOnline && <p className="mt-3 text-sm text-neutral-600" role="status">Connecting to dispatch...</p>}
        </section>
      )}

      {notice && <p className="rounded-xl bg-soft p-3 text-sm text-ink" role="status">{notice}</p>}

      {availability?.isOnline && (
        <>
          <button type="button" className="btn-secondary min-h-12 w-full" onClick={() => void enableSound()}>
            <Volume2 size={17} /> {soundEnabled ? 'Offer alerts enabled' : 'Enable offer alerts'}
          </button>
          {!jobs.some((job) => job.assignmentStatus === 'offered' && getSecondsRemaining(job.offeredAt) > 0) ? (
            <div className="rounded-2xl border border-line bg-white p-6 text-center">
              <Bell className="mx-auto text-neutral-500" size={26} />
              <h2 className="mt-3 font-bold text-ink">You&apos;re online</h2>
              <p className="mt-1 text-sm text-neutral-600">No jobs nearby right now. Keep this screen open and we&apos;ll show new offers here.</p>
            </div>
          ) : jobs.filter((job) => job.assignmentStatus === 'offered' && getSecondsRemaining(job.offeredAt) > 0).map((job) => (
            <article key={job.assignmentId} className="rounded-2xl border border-line bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-ink">New delivery offer</h2>
                  <p className="mt-1 font-bold text-ink">{job.pickup.name}</p>
                  <p className="mt-1 flex items-start gap-1.5 text-sm text-neutral-600"><MapPin size={16} className="mt-0.5 flex-none" />Pickup: {job.pickup.area}</p>
                  <p className="mt-1 flex items-start gap-1.5 text-sm text-neutral-600"><MapPin size={16} className="mt-0.5 flex-none" />Drop-off: {job.dropoff.area}</p>
                </div>
                <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-950" aria-live="polite">Offer closes in {getSecondsRemaining(job.offeredAt)}s</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-soft p-3">
                <div><p className="text-xs text-neutral-600">Your fee</p><p className="mt-1 font-extrabold text-ink">{formatKobo(job.feeKobo)}</p></div>
                <div><p className="text-xs text-neutral-600">Distance</p><p className="mt-1 font-bold text-ink">{job.distance}</p></div>
              </div>
              <div className="mt-4 flex gap-3">
                <button type="button" className="btn-primary min-h-12 flex-1" disabled={busyJob === job.jobId} onClick={() => void respond(job, 'accept')}>{busyJob === job.jobId ? 'Accepting job...' : 'Accept'}</button>
                <button type="button" className="btn-secondary min-h-12 flex-1" disabled={busyJob === job.jobId} onClick={() => void respond(job, 'decline')}>Decline</button>
              </div>
            </article>
          ))}
          {jobs.some((job) => job.assignmentStatus === 'accepted') && (
            <button type="button" className="btn-primary min-h-12 w-full" onClick={() => router.push('/rider/active')}>
              <Navigation size={17} /> View active delivery
            </button>
          )}
        </>
      )}
    </div>
  );
}
