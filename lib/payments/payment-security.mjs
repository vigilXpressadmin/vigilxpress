import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyPaystackWebhookSignature(rawBody, signature, secret) {
  if (!rawBody || !signature || !secret || !/^[a-f0-9]{128}$/i.test(signature)) {
    return false;
  }
  const expected = createHmac('sha512', secret).update(rawBody).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function matchesPaymentDetails(expected, verified) {
  return Boolean(
    expected &&
    verified &&
    verified.reference === expected.reference &&
    Number.isInteger(verified.amount) &&
    verified.amount === expected.amount_kobo &&
    verified.currency === expected.currency &&
    verified.currency === 'NGN'
  );
}

export function matchesVerifiedPayment(expected, verified) {
  return verified?.status === 'success' && matchesPaymentDetails(expected, verified);
}
