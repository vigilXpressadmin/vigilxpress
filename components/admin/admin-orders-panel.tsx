'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw, Truck, Wallet } from 'lucide-react';
import { formatKobo } from '@/lib/shared/money';
import { createClient } from '@/lib/supabase/client';

interface AdminOrder {
  id: string;
  order_group_id: string;
  merchant_id: string;
  status: string;
  subtotal_kobo: number;
  needs_attention: boolean;
  paid_at: string | null;
  created_at: string;
  merchant: { business_name: string; town: string | null } | null;
  customer: { full_name: string; phone: string | null } | null;
  deliveryAddress: Record<string, unknown> | null;
  deliveryJob: { id: string; status: string; delivery_fee_kobo: number; delivery_zone_id: string | null } | null;
  deliveryZone: { id: string; service_area_id: string; distance_band: string | null } | null;
  rider: { id: string; profile: { full_name: string; phone: string | null } | null } | null;
  timeline: Array<{ id: string; from_status: string | null; to_status: string; created_at: string; metadata: Record<string, unknown> }>;
}

interface RiderOption {
  id: string;
  approval_status: string;
  is_online: boolean;
  service_area_id: string | null;
  profile: { full_name: string; phone: string | null } | null;
  serviceArea: { city: string; state: string } | null;
}

const orderStatuses = ['all', 'payment_pending', 'paid', 'accepted', 'preparing', 'ready_for_pickup', 'rider_assigned', 'picked_up', 'in_transit', 'delivered', 'refund_pending'];

function addressPart(address: Record<string, unknown> | null, key: string) {
  const value = address?.[key];
  return typeof value === 'string' ? value : '';
}

export function AdminOrdersPanel() {
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [riders, setRiders] = useState<RiderOption[]>([]);
  const [status, setStatus] = useState('all');
  const [town, setTown] = useState('all');
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [assignRiderId, setAssignRiderId] = useState<Record<string, string>>({});
  const [transfer, setTransfer] = useState<Record<string, { reference: string; note: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (status !== 'all') params.set('status', status);
      if (attentionOnly) params.set('attention', 'true');
      const [ordersResponse, ridersResponse] = await Promise.all([
        fetch(`/api/admin/orders?${params.toString()}`),
        fetch('/api/admin/riders'),
      ]);
      const [ordersPayload, ridersPayload] = await Promise.all([ordersResponse.json(), ridersResponse.json()]);
      if (!ordersResponse.ok) throw new Error(ordersPayload.error || 'Could not load orders.');
      if (!ridersResponse.ok) throw new Error(ridersPayload.error || 'Could not load riders for dispatch.');
      setOrders(ordersPayload.orders || []);
      setRiders(ridersPayload.riders || []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  }, [attentionOnly, status]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const client = createClient();
    const channel = client
      .channel('admin-orders-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_events' }, () => void load())
      .subscribe((state) => {
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
          setNotice('Live order updates disconnected. Use Refresh to reload.');
        }
      });
    return () => { void client.removeChannel(channel); };
  }, [load]);

  async function assign(order: AdminOrder) {
    const riderId = assignRiderId[order.id];
    if (!riderId) {
      setNotice('Choose an online approved rider in the order zone.');
      return;
    }
    setBusy(order.id);
    setNotice(null);
    try {
      const response = await fetch('/api/admin/orders/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id, riderId }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not assign rider.');
      setNotice('Offer sent to rider.');
      await load();
    } catch (assignError) {
      setNotice(assignError instanceof Error ? assignError.message : 'Could not assign rider.');
    } finally {
      setBusy(null);
    }
  }

  async function markTransferred(order: AdminOrder) {
    const details = transfer[order.id] || { reference: '', note: '' };
    if (details.reference.trim().length < 3 || details.note.trim().length < 3) {
      setNotice('Enter the transfer reference and a note.');
      return;
    }
    setBusy(order.id);
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(details),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not mark order paid.');
      setNotice('Transfer recorded and order marked paid.');
      await load();
    } catch (transferError) {
      setNotice(transferError instanceof Error ? transferError.message : 'Could not mark order paid.');
    } finally {
      setBusy(null);
    }
  }

  const onlineInZone = (order: AdminOrder) => riders.filter((rider) =>
    rider.approval_status === 'approved'
    && rider.is_online
    && rider.service_area_id
    && rider.service_area_id === order.deliveryZone?.service_area_id
  );
  const towns = Array.from(new Set(orders.map((order) => order.merchant?.town).filter((value): value is string => Boolean(value)))).sort();
  const visibleOrders = orders.filter((order) => town === 'all' || order.merchant?.town === town);
  const attentionCount = orders.filter((order) => order.needs_attention).length;
  const hasActiveFilters = status !== 'all' || attentionOnly || town !== 'all';

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Orders</h1>
          <p className="mt-1 text-sm text-neutral-600">Live order status, dispatch actions and event timelines.</p>
        </div>
        <button type="button" className="btn-secondary min-h-12" onClick={() => void load()}><RefreshCw size={17} /> Refresh</button>
      </header>

      <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white p-3">
        <label className="min-w-[180px] flex-1 text-sm font-semibold text-ink">Filter status
          <select value={status} onChange={(event) => setStatus(event.target.value)} className="input mt-1 min-h-12 w-full">
            {orderStatuses.map((value) => <option key={value} value={value}>{value === 'all' ? 'All statuses' : value.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
        <label className="min-w-[180px] flex-1 text-sm font-semibold text-ink">Filter town
          <select value={town} onChange={(event) => setTown(event.target.value)} className="input mt-1 min-h-12 w-full">
            <option value="all">All towns</option>
            {towns.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <button type="button" aria-pressed={attentionOnly} className={`min-h-12 rounded-xl border px-4 font-bold ${attentionOnly ? 'border-amber-500 bg-amber-100 text-amber-950' : 'border-line bg-white text-ink'}`} onClick={() => setAttentionOnly((current) => !current)}>
          Needs attention ({attentionCount})
        </button>
      </section>

      {notice && <p className="rounded-xl bg-soft p-3 text-sm text-ink" role="status">{notice}</p>}
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4" role="alert"><p className="font-bold text-red-950">Orders unavailable</p><p className="mt-1 text-sm text-red-900">{error}</p><button type="button" className="btn-secondary mt-3 min-h-12" onClick={() => void load()}>Retry</button></div>}
      {loading ? (
        <div className="space-y-3" aria-label="Loading orders">{[0, 1, 2].map((item) => <div key={item} className="h-36 animate-pulse rounded-2xl bg-soft" />)}</div>
      ) : !error && !visibleOrders.length ? (
        <div className="rounded-2xl border border-line bg-white p-8 text-center"><Truck className="mx-auto text-neutral-500" size={29} /><h2 className="mt-3 font-bold text-ink">{hasActiveFilters ? 'No orders match these filters.' : 'No orders yet'}</h2><p className="mt-1 text-sm text-neutral-600">{hasActiveFilters ? 'Clear filters to see the full order queue.' : 'Orders will appear here when customers check out.'}</p>{hasActiveFilters && <button type="button" className="btn-secondary mt-3 min-h-12" onClick={() => { setTown('all'); setStatus('all'); setAttentionOnly(false); }}>Clear filters</button>}</div>
      ) : (
        <div className="space-y-3">
          {visibleOrders.map((order) => (
            <article key={order.id} className={`rounded-2xl border bg-white p-4 shadow-sm ${order.needs_attention ? 'border-amber-500 ring-2 ring-amber-200' : 'border-line'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-bold text-ink">Order {order.id.slice(0, 8)}</h2>
                    <span className="rounded-full bg-soft px-3 py-1 text-xs font-bold capitalize">{order.status.replaceAll('_', ' ')}</span>
                    {order.needs_attention && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-950">Needs attention</span>}
                  </div>
                  <p className="mt-1 text-sm text-neutral-700">{order.customer?.full_name || 'Customer'} · {order.merchant?.business_name || 'Merchant'}</p>
                  <p className="mt-1 text-sm text-neutral-600">{formatKobo(order.subtotal_kobo)} · {new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(order.created_at))}</p>
                  <p className="mt-1 text-sm text-neutral-600">{order.rider?.profile?.full_name ? `Rider: ${order.rider.profile.full_name}` : 'No rider assigned'}</p>
                </div>
                <button type="button" className="btn-secondary min-h-12" onClick={() => setOpenId(openId === order.id ? null : order.id)}>Actions & timeline</button>
              </div>

              {openId === order.id && (
                <div className="mt-4 space-y-4 border-t border-line pt-4">
                  {order.status === 'ready_for_pickup' && order.deliveryJob?.status === 'pending_assignment' && (
                    <section className="rounded-xl bg-soft/60 p-3">
                      <h3 className="flex items-center gap-2 font-bold text-ink"><Truck size={18} /> Assign rider</h3>
                      <p className="mt-1 text-sm text-neutral-600">Only approved riders online in this order zone are listed.</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <select aria-label="Choose an online approved rider" value={assignRiderId[order.id] || ''} onChange={(event) => setAssignRiderId((current) => ({ ...current, [order.id]: event.target.value }))} className="input min-h-12 min-w-[220px] flex-1">
                          <option value="">Choose rider</option>
                          {onlineInZone(order).map((rider) => <option key={rider.id} value={rider.id}>{rider.profile?.full_name || 'Rider'} · {rider.serviceArea?.city || 'Zone'}</option>)}
                        </select>
                        <button type="button" className="btn-primary min-h-12" disabled={busy === order.id || !onlineInZone(order).length} onClick={() => void assign(order)}>Send offer</button>
                      </div>
                      {!onlineInZone(order).length && <p className="mt-2 text-sm text-neutral-600">No approved riders are online in this zone.</p>}
                    </section>
                  )}

                  {order.status === 'payment_pending' && (
                    <section className="rounded-xl bg-soft/60 p-3">
                      <h3 className="flex items-center gap-2 font-bold text-ink"><Wallet size={18} /> Mark paid by transfer</h3>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <label className="text-sm font-semibold text-ink">Transfer reference
                          <input value={transfer[order.id]?.reference || ''} onChange={(event) => setTransfer((current) => ({ ...current, [order.id]: { reference: event.target.value, note: current[order.id]?.note || '' } }))} className="input mt-1 min-h-12 w-full" />
                        </label>
                        <label className="text-sm font-semibold text-ink">Admin note
                          <input value={transfer[order.id]?.note || ''} onChange={(event) => setTransfer((current) => ({ ...current, [order.id]: { reference: current[order.id]?.reference || '', note: event.target.value } }))} className="input mt-1 min-h-12 w-full" />
                        </label>
                      </div>
                      <button type="button" className="btn-primary mt-3 min-h-12 w-full" disabled={busy === order.id} onClick={() => void markTransferred(order)}>Record transfer</button>
                    </section>
                  )}

                  <details className="rounded-xl border border-line p-3">
                    <summary className="min-h-12 cursor-pointer py-3 font-bold text-ink">Order timeline</summary>
                    {!order.timeline.length ? <p className="text-sm text-neutral-600">No order events recorded.</p> : (
                      <ol className="space-y-3 border-l-2 border-line pl-4">
                        {order.timeline.map((event) => (
                          <li key={event.id}>
                            <p className="font-semibold capitalize text-ink">{event.to_status.replaceAll('_', ' ')}</p>
                            <p className="text-sm text-neutral-600">{event.from_status ? `${event.from_status.replaceAll('_', ' ')} → ` : ''}{new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.created_at))}</p>
                          </li>
                        ))}
                      </ol>
                    )}
                  </details>
                  <p className="break-all text-xs text-neutral-500">Order ID: {order.id} · Drop-off: {addressPart(order.deliveryAddress, 'area')}, {addressPart(order.deliveryAddress, 'city')}</p>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
