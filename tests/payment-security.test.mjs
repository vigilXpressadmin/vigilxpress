import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getPaymentDetailsMismatch,
  matchesPaymentDetails,
  matchesVerifiedPayment,
  verifyPaystackWebhookSignature,
} from '../lib/payments/payment-security.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Paystack webhook signatures use HMAC-SHA512 over the exact raw body', () => {
  const body = '{"event":"charge.success","data":{"reference":"VX-123"}}';
  const secret = 'test-secret';
  const signature = createHmac('sha512', secret).update(body).digest('hex');
  assert.equal(verifyPaystackWebhookSignature(body, signature, secret), true);
  assert.equal(verifyPaystackWebhookSignature(`${body} `, signature, secret), false);
  assert.equal(verifyPaystackWebhookSignature(body, 'bad-signature', secret), false);
  assert.equal(verifyPaystackWebhookSignature(body, signature, ''), false);
});

test('Paystack verification rejects mismatched reference, amount, currency, and status', () => {
  const expected = { reference: 'VX-123', amount_kobo: 150_000, currency: 'NGN' };
  const verified = { reference: 'VX-123', amount: 150_000, currency: 'NGN', status: 'success' };
  assert.equal(matchesVerifiedPayment(expected, verified), true);
  assert.equal(matchesVerifiedPayment(expected, { ...verified, amount: 149_999 }), false);
  assert.equal(matchesVerifiedPayment(expected, { ...verified, reference: 'VX-other' }), false);
  assert.equal(matchesVerifiedPayment(expected, { ...verified, currency: 'USD' }), false);
  assert.equal(matchesVerifiedPayment(expected, { ...verified, status: 'pending' }), false);
});

test('requested_amount takes precedence over amount and amount remains the fallback', () => {
  const expected = { reference: 'VX-123', amount_kobo: 150_000, currency: 'NGN' };
  assert.equal(matchesPaymentDetails(expected, {
    reference: expected.reference,
    requested_amount: 150_000,
    amount: 154_000,
    currency: 'NGN',
  }), true);
  assert.equal(getPaymentDetailsMismatch(expected, {
    reference: expected.reference,
    requested_amount: 149_999,
    amount: expected.amount_kobo,
    currency: 'NGN',
  }), 'AMOUNT_MISMATCH');
  assert.equal(matchesPaymentDetails(expected, {
    reference: expected.reference,
    amount: expected.amount_kobo,
    currency: 'NGN',
  }), true);
});

test('payment and PIN RPCs are row-locked, idempotent, and lock PIN attempts for fifteen minutes', () => {
  const sql = fs.readFileSync(
    path.join(root, 'supabase', 'migrations', '20261228115308_phase_1a_order_payment_rpcs.sql'),
    'utf8'
  );
  assert.match(sql, /where reference = p_reference\s+for update/i);
  assert.match(sql, /if v_payment\.status = 'paid' then\s+return jsonb_build_object\('status', 'already_processed'/i);
  assert.match(sql, /pin_attempts = v_attempts/i);
  assert.match(sql, /now\(\) \+ interval '15 minutes'/i);
  assert.match(sql, /on conflict \(idempotency_key\) do nothing/i);
});

test('verify and webhook log fixed failure codes without logging request bodies or credentials', () => {
  const webhook = fs.readFileSync(
    path.join(root, 'app', 'api', 'payments', 'webhook', 'route.ts'),
    'utf8'
  );
  assert.match(webhook, /PAYMENT_LOOKUP_FAILED/);
  assert.match(webhook, /PAYSTACK_VERIFY_REJECTED/);
  assert.match(webhook, /PAYSTACK_VERIFY_UNREACHABLE/);
  assert.match(webhook, /PAYMENT_MISMATCH_/);
  assert.doesNotMatch(webhook, /console\.error\([^)]*rawBody/);
  assert.match(webhook, /getPaystackRequestedAmount/);
});
