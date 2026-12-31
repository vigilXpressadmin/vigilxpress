'use client';

import React, { useState, useEffect } from 'react';
import { Bike, Power, Radio, ShieldCheck } from 'lucide-react';
import { useToast } from '@/components/ui/toast';
import { LiquidWaveSpinner } from '@/components/ui/spinner-10';

export function RiderAvailabilityCard() {
  const [online, setOnline] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    let isMounted = true;
    async function loadRiderStatus() {
      try {
        const response = await fetch('/api/rider/availability', { cache: 'no-store' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load rider availability.');
        if (isMounted) {
          setOnline(result.isOnline === true);
          setError(null);
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Could not load rider availability.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadRiderStatus();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleToggle = async () => {
    const next = !online;
    setUpdating(true);
    setError(null);

    try {
      const response = await fetch('/api/rider/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ online: next }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update rider availability.');
      setOnline(result.isOnline === true);
      showToast(
        result.isOnline
          ? 'You are now ONLINE. System will route nearby delivery jobs to you.'
          : 'You are now OFFLINE. Delivery dispatch paused.',
        result.isOnline ? 'success' : 'info'
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not update rider availability.';
      setError(message);
      showToast(message, 'error');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="card p-6 relative overflow-hidden transition-all duration-200">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-ink">Dispatch Status</h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                online
                  ? 'bg-green-100 text-green-700 border-green-200'
                  : 'bg-neutral-100 text-neutral-600 border-neutral-200'
              }`}
            >
              <Radio
                size={12}
                className={online ? 'text-ok animate-pulse' : 'text-neutral-400'}
              />
              {online ? 'Online & Receiving Jobs' : 'Offline'}
            </span>
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            Only approved and verified riders can toggle status and receive batch delivery assignments.
          </p>
        </div>

        <div
          className={`w-12 h-12 rounded-2xl grid place-items-center transition-colors flex-none ${
            online
              ? 'bg-ok/10 text-ok border border-ok/20'
              : 'bg-neutral-100 text-neutral-400 border border-neutral-200'
          }`}
        >
          <Bike size={24} />
        </div>
      </div>

      <div className="mt-6 flex flex-col sm:flex-row items-center gap-3 pt-4 border-t border-line/60">
        {error && <p className="w-full text-sm text-red-700" role="alert">{error}</p>}
        <button
          type="button"
          onClick={handleToggle}
          disabled={updating || loading}
          className={`min-h-12 w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-sm transition-all active:scale-[0.98] ${
            online
              ? 'bg-neutral-200 text-neutral-800 hover:bg-neutral-300 border border-neutral-300'
              : 'bg-brand-500 text-ink hover:bg-brand-400 shadow-md shadow-brand-500/20'
          }`}
        >
          {updating ? (
            <LiquidWaveSpinner size="sm" hideText />
          ) : (
            <Power size={16} />
          )}
          <span>{online ? 'Go offline' : 'Go online now'}</span>
        </button>

        <span className="text-xs text-neutral-500 flex items-center gap-1.5">
          <ShieldCheck size={14} className="text-ok" />
          GPS tracking active when online
        </span>
      </div>
    </div>
  );
}
