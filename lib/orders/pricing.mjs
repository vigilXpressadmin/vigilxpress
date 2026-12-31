import { addKobo, multiplyKobo } from '../shared/money.mjs';
export function calculateQuote(items, fees) {
  const subtotal = addKobo(...items.map((i) => multiplyKobo(i.priceKobo, i.qty)));
  const deliveryFeeKobo = Math.trunc(fees?.deliveryFeeKobo || 0);
  const serviceFeeKobo = Math.trunc(fees?.serviceFeeKobo || 0);
  const discountKobo = Math.min(Math.trunc(fees?.discountKobo || 0), subtotal);
  return { subtotalKobo: subtotal, deliveryFeeKobo, serviceFeeKobo, discountKobo, payableKobo: subtotal + deliveryFeeKobo + serviceFeeKobo - discountKobo };
}
export function canTransition(from, to) {
  const allowed = {
    payment_pending: ['paid', 'cancelled'],
    paid: ['accepted', 'refund_pending'],
    accepted: ['preparing'],
    preparing: ['ready_for_pickup'],
    ready_for_pickup: ['rider_assigned'],
    rider_assigned: ['picked_up'],
    picked_up: ['in_transit'],
    in_transit: [],
    delivered: [],
    cancelled: [],
    refund_pending: ['refunded'],
    refunded: [],
  };
  return (allowed[from] || []).includes(to);
}
