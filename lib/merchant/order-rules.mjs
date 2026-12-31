// Pure merchant domain rules shared between server routes, UI, and node:test unit tests.

export const MERCHANT_TRANSITION_ALIASES = {
  MERCHANT_ACCEPTED: 'accepted',
  merchant_accepted: 'accepted',
  REJECTED: 'refund_pending',
  rejected: 'refund_pending',
  PREPARING: 'preparing',
  preparing: 'preparing',
  READY_FOR_PICKUP: 'ready_for_pickup',
  ready_for_pickup: 'ready_for_pickup',
};

export const MERCHANT_ALLOWED_NEXT = {
  paid: ['accepted', 'refund_pending'],
  accepted: ['preparing'],
  preparing: ['ready_for_pickup'],
};

/**
 * Checks whether a merchant actor (owner or staff) may trigger a transition via transition_order.
 * Pending/unapproved merchants are blocked.
 * Merchants can never set paid, rider_assigned, picked_up, in_transit, delivered, cancelled, or refunded.
 */
export function canMerchantTransition(fromStatus, requestedTarget, options = {}) {
  const { actorRole = 'merchant', merchantApproved = true } = options;
  if (!merchantApproved) {
    return { ok: false, reason: 'Your store must be approved before handling orders.' };
  }
  if (actorRole !== 'merchant' && actorRole !== 'merchant_staff' && actorRole !== 'owner' && actorRole !== 'staff') {
    return { ok: false, reason: 'Only merchant owners or staff can update orders.' };
  }
  const normalizedTarget = MERCHANT_TRANSITION_ALIASES[requestedTarget];
  if (!normalizedTarget) {
    return { ok: false, reason: `Merchants cannot move an order to "${requestedTarget}".` };
  }
  const allowedTargets = MERCHANT_ALLOWED_NEXT[fromStatus] || [];
  if (!allowedTargets.includes(normalizedTarget)) {
    return {
      ok: false,
      reason: `Cannot move an order from "${fromStatus}" to "${normalizedTarget}".`,
    };
  }
  return { ok: true, targetStatus: normalizedTarget };
}

/**
 * Server-side permission matrix for merchant_owner vs merchant_staff.
 */
export const MERCHANT_PERMISSION_MATRIX = {
  owner: new Set([
    'orders:read',
    'orders:transition',
    'orders:flag_attention',
    'products:read',
    'products:toggle_availability',
    'products:create',
    'products:edit',
    'products:delete',
    'products:upload_image',
    'store:read',
    'store:edit',
    'bank:read',
    'bank:edit',
    'earnings:read',
  ]),
  staff: new Set([
    'orders:read',
    'orders:transition',
    'orders:flag_attention',
    'products:read',
    'products:toggle_availability',
    'store:read',
  ]),
};

export function hasMerchantPermission(memberRole, permission) {
  const normalizedRole = memberRole === 'merchant' || memberRole === 'owner'
    ? 'owner'
    : memberRole === 'merchant_staff' || memberRole === 'staff'
      ? 'staff'
      : null;
  if (!normalizedRole) return false;
  return MERCHANT_PERMISSION_MATRIX[normalizedRole].has(permission);
}

/**
 * Determines whether a PAID order should be flagged "needs attention" (60s unacknowledged).
 */
export function isOrderNeedsAttention(order, nowMs = Date.now()) {
  if (!order || order.status !== 'paid') return false;
  if (order.needs_attention) return true;
  const paidTimeStr = order.paid_at || order.updated_at || order.created_at;
  if (!paidTimeStr) return false;
  const paidMs = Date.parse(paidTimeStr);
  if (Number.isNaN(paidMs)) return false;
  return nowMs - paidMs >= 60_000;
}

/**
 * Verifies price snapshot immutability: updating a product's current price_kobo
 * must never alter previously created order_items snapshots or order subtotals.
 */
export function simulateOrderSnapshot(orderItem, updatedProductPriceKobo) {
  const safeUpdated = Math.trunc(Number(updatedProductPriceKobo));
  if (!Number.isInteger(safeUpdated) || safeUpdated < 0) {
    throw new Error('Updated price must be a non-negative integer in kobo.');
  }
  return {
    productId: orderItem.product_id,
    unit_price_kobo: orderItem.unit_price_kobo,
    quantity: orderItem.quantity,
    total_kobo: orderItem.unit_price_kobo * orderItem.quantity,
    current_product_price_kobo: safeUpdated,
    snapshot_preserved:
      orderItem.total_kobo === orderItem.unit_price_kobo * orderItem.quantity,
  };
}

/**
 * Converts a naira input string/number into integer kobo.
 */
export function nairaToKobo(nairaValue) {
  const numeric = typeof nairaValue === 'string' ? Number(nairaValue.replace(/,/g, '').trim()) : Number(nairaValue);
  if (!Number.isFinite(numeric) || numeric < 0) {
    throw new Error('Price must be a valid non-negative amount in naira.');
  }
  return Math.round(numeric * 100);
}

/**
 * Formats integer kobo into a plain naira string for form inputs (e.g. 350000 -> "3500").
 */
export function koboToNairaInput(koboValue) {
  const kobo = Math.trunc(Number(koboValue) || 0);
  const naira = kobo / 100;
  return Number.isInteger(naira) ? String(naira) : naira.toFixed(2);
}

/**
 * Computes today, week, and month earnings strictly from delivered orders and ledger_entries.
 * Excludes is_demo orders unless viewing a demo merchant.
 */
export function computeEarningsSummary({
  orders = [],
  ledgerEntries = [],
  isDemoMerchant = false,
  now = new Date(),
}) {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const startOfWeek = new Date(startOfToday);
  const day = startOfWeek.getDay();
  const diffToMonday = day === 0 ? 6 : day - 1;
  startOfWeek.setDate(startOfWeek.getDate() - diffToMonday);

  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const eligibleOrders = orders.filter((order) => {
    if (order.status !== 'delivered') return false;
    if (!isDemoMerchant && order.is_demo) return false;
    return true;
  });

  const eligibleOrderIds = new Set(eligibleOrders.map((o) => o.id));
  const netByOrderId = new Map();
  const commissionByOrderId = new Map();

  for (const entry of ledgerEntries) {
    if (!entry.order_id || !eligibleOrderIds.has(entry.order_id)) continue;
    const amount = Math.trunc(Number(entry.amount_kobo) || 0);
    if (entry.entry_type === 'merchant_allocation') {
      const signed = entry.direction === 'debit' ? -amount : amount;
      netByOrderId.set(entry.order_id, (netByOrderId.get(entry.order_id) || 0) + signed);
    } else if (entry.entry_type === 'platform_commission') {
      const signed = entry.direction === 'debit' ? -amount : amount;
      commissionByOrderId.set(entry.order_id, (commissionByOrderId.get(entry.order_id) || 0) + signed);
    } else if (entry.entry_type === 'reversal' || entry.entry_type === 'refund') {
      const signed = entry.direction === 'debit' ? -amount : amount;
      netByOrderId.set(entry.order_id, (netByOrderId.get(entry.order_id) || 0) + signed);
    }
  }

  function sumPeriod(since) {
    let grossKobo = 0;
    let netKobo = 0;
    let commissionKobo = 0;
    let orderCount = 0;
    for (const order of eligibleOrders) {
      const ts = new Date(order.updated_at || order.created_at);
      if (ts < since) continue;
      const gross = Math.trunc(Number(order.subtotal_kobo) || 0);
      const net = netByOrderId.has(order.id)
        ? netByOrderId.get(order.id)
        : Math.trunc(Number(order.merchant_allocation_kobo) || 0);
      const commission = commissionByOrderId.has(order.id)
        ? commissionByOrderId.get(order.id)
        : Math.max(0, gross - net);
      grossKobo += gross;
      netKobo += Math.max(0, net);
      commissionKobo += Math.max(0, commission);
      orderCount += 1;
    }
    return { grossKobo, commissionKobo, netKobo, orderCount };
  }

  // Ledger balance across all ledger entries belonging to this merchant account
  let netPayableKobo = 0;
  for (const entry of ledgerEntries) {
    if (entry.order_id && !eligibleOrderIds.has(entry.order_id) && entry.entry_type === 'merchant_allocation') {
      continue;
    }
    const amount = Math.trunc(Number(entry.amount_kobo) || 0);
    if (entry.entry_type === 'platform_commission') continue;
    netPayableKobo += entry.direction === 'credit' ? amount : -amount;
  }

  return {
    today: sumPeriod(startOfToday),
    week: sumPeriod(startOfWeek),
    month: sumPeriod(startOfMonth),
    netPayableKobo: Math.max(0, netPayableKobo),
    deliveredOrderCount: eligibleOrders.length,
  };
}

/**
 * Classifies an order status into one of the 4 merchant tabs: new, preparing, ready, done.
 */
export function getOrderTab(status) {
  if (status === 'paid') return 'new';
  if (status === 'accepted' || status === 'preparing') return 'preparing';
  if (status === 'ready_for_pickup' || status === 'rider_assigned') return 'ready';
  return 'done';
}
