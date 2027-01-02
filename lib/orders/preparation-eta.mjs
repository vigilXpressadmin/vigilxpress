const PREPARATION_STATUSES = new Set(['paid', 'merchant_pending', 'accepted', 'preparing']);

/**
 * @param {Array<{ status: string, accepted_at: string | null, prep_time_minutes: number | null }>} orders
 * @param {number} nowMs
 * @returns {{ kind: 'none' } | { kind: 'waiting' } | { kind: 'estimated', minutes: number, expectedAt: number } | { kind: 'overdue', expectedAt: number }}
 */
export function getPreparationEstimate(orders, nowMs = Date.now()) {
  const preparingOrders = orders.filter((order) => PREPARATION_STATUSES.has(order.status));
  if (!preparingOrders.length) return { kind: 'none' };

  const deadlines = preparingOrders.map((order) => {
    if (!Number.isInteger(order.prep_time_minutes) || !order.accepted_at) return null;
    const acceptedAt = Date.parse(order.accepted_at);
    if (!Number.isFinite(acceptedAt)) return null;
    return acceptedAt + order.prep_time_minutes * 60_000;
  });
  if (deadlines.some((deadline) => deadline === null)) return { kind: 'waiting' };

  const expectedAt = Math.max(...deadlines);
  if (expectedAt <= nowMs) return { kind: 'overdue', expectedAt };

  return {
    kind: 'estimated',
    minutes: Math.max(1, Math.ceil((expectedAt - nowMs) / 60_000)),
    expectedAt,
  };
}
