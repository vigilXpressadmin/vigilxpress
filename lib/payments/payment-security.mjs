import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyPaystackWebhookSignature(rawBody, signature, secret) {
  if (!rawBody || !signature || !secret || !/^[a-f0-9]{128}$/i.test(signature)) {
    return false;
  }
  const expected = createHmac('sha512', secret).update(rawBody).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function getPaystackRequestedAmount(verified) {
  return verified?.requested_amount ?? verified?.amount;
}

export function getPaymentDetailsMismatch(expected, verified) {
  if (!expected || !verified) return 'INVALID_VERIFICATION';
  if (verified.reference !== expected.reference) return 'REFERENCE_MISMATCH';
  const requestedAmount = getPaystackRequestedAmount(verified);
  if (!Number.isInteger(requestedAmount) || requestedAmount !== expected.amount_kobo) {
    return 'AMOUNT_MISMATCH';
  }
  if (verified.currency !== expected.currency || verified.currency !== 'NGN') {
    return 'CURRENCY_MISMATCH';
  }
  return null;
}

export function matchesPaymentDetails(expected, verified) {
  return getPaymentDetailsMismatch(expected, verified) === null;
}

export function getVerifiedPaymentMismatch(expected, verified) {
  if (verified?.status !== 'success') return 'STATUS_MISMATCH';
  return getPaymentDetailsMismatch(expected, verified);
}

export function matchesVerifiedPayment(expected, verified) {
  return getVerifiedPaymentMismatch(expected, verified) === null;
}
