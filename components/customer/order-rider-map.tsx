'use client';

import { useEffect, useRef, useState } from 'react';
import type * as LeafletTypes from 'leaflet';
import { MapPin, RefreshCw } from 'lucide-react';

type RiderLocation = {
  latitude: number;
  longitude: number;
  lastSeenAt: string;
};

function isLocationResponse(value: unknown): value is { location: RiderLocation | null } {
  if (typeof value !== 'object' || value === null || !('location' in value)) return false;
  if (value.location === null) return true;
  if (typeof value.location !== 'object' || value.location === null) return false;
  return 'latitude' in value.location
    && 'longitude' in value.location
    && 'lastSeenAt' in value.location
    && typeof value.location.latitude === 'number'
    && typeof value.location.longitude === 'number'
    && typeof value.location.lastSeenAt === 'string';
}

export function OrderRiderMap({ orderGroupId }: { orderGroupId: string }) {
  const [location, setLocation] = useState<RiderLocation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mapError, setMapError] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const mapElement = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletTypes.Map | null>(null);
  const markerRef = useRef<LeafletTypes.CircleMarker | null>(null);
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const locationRef = useRef(location);
  const hasLocation = location !== null;

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;

    const refreshLocation = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderGroupId)}/rider-location`, {
          cache: 'no-store',
        });
        const result: unknown = await response.json();
        if (!response.ok || !isLocationResponse(result)) {
          throw new Error('Rider location request failed.');
        }
        if (!cancelled) {
          setLocation(result.location);
          setError(null);
          setLoading(false);
        }
      } catch (cause) {
        if (!cancelled) {
          console.error('Unable to refresh rider location:', cause);
          setError('We could not update the rider location. Check your connection and try again.');
          setLoading(false);
        }
      } finally {
        inFlight = false;
      }
    };
    refreshRef.current = refreshLocation;
    void refreshLocation();
    const poll = window.setInterval(() => void refreshLocation(), 10_000);

    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [orderGroupId]);

  useEffect(() => {
    const clock = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    const initialLocation = locationRef.current;
    if (!hasLocation || !initialLocation || !mapElement.current || mapRef.current) return;
    let cancelled = false;
    let map: LeafletTypes.Map | null = null;
    let marker: LeafletTypes.CircleMarker | null = null;

    void import('leaflet').then((leaflet) => {
      if (cancelled || !mapElement.current) return;
      const point: LeafletTypes.LatLngExpression = [initialLocation.latitude, initialLocation.longitude];
      map = leaflet.map(mapElement.current, { scrollWheelZoom: false }).setView(point, 14);
      const tiles = leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      tiles.on('tileerror', () => setMapError(true));
      marker = leaflet.circleMarker(point, {
        radius: 9,
        color: '#ffffff',
        weight: 3,
        fillColor: '#f97316',
        fillOpacity: 1,
      }).addTo(map);
      mapRef.current = map;
      markerRef.current = marker;
    }).catch((cause: unknown) => {
      if (!cancelled) {
        console.error('Unable to initialize the rider map:', cause);
        setMapError(true);
      }
    });

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [hasLocation]);

  useEffect(() => {
    if (!location || !mapRef.current || !markerRef.current) return;
    const point: LeafletTypes.LatLngExpression = [location.latitude, location.longitude];
    markerRef.current.setLatLng(point);
    mapRef.current.panTo(point, { animate: true });
  }, [location]);

  const updatedSeconds = location
    ? Math.max(0, Math.floor((nowMs - Date.parse(location.lastSeenAt)) / 1_000))
    : null;

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-3">
        <h2 className="inline-flex min-w-0 items-center gap-2 font-extrabold text-ink">
          <MapPin size={17} className="shrink-0 text-brand-600" />
          Rider location
        </h2>
        {updatedSeconds !== null && (
          <span className="shrink-0 text-xs font-semibold text-neutral-600">
            Updated {updatedSeconds} sec ago
          </span>
        )}
      </div>

      {location ? (
        <div ref={mapElement} className="h-[220px] w-full bg-soft" aria-label="Map showing the rider's last location" />
      ) : (
        <div className="grid h-[220px] place-items-center bg-soft px-5 text-center text-sm text-neutral-600">
          {loading ? 'Loading the rider’s location…' : 'Waiting for the rider’s first location update.'}
        </div>
      )}

      {(error || mapError) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
          <p className="min-w-0 flex-1 text-xs text-neutral-700">
            {error || 'Map tiles are unavailable right now; the rider’s last location is still shown.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setRefreshing(true);
              void refreshRef.current().finally(() => setRefreshing(false));
            }}
            disabled={refreshing}
            className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl border border-line bg-white px-3 text-xs font-bold text-ink disabled:opacity-60"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      )}
    </section>
  );
}
