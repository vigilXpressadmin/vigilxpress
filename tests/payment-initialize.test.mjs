import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  customerEmailSchema,
  mapCheckoutRpcFailure,
  parsePaystackInitialization,
} from '../lib/payments/payment-initialize.mjs';
import {
  matchesPaymentDetails,
  matchesVerifiedPayment,
} from '../lib/payments/payment-security.mjs';

const root = process.cwd();
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('initialization validates the authenticated email and accepts a valid hosted checkout response', () => {
  assert.equal(customerEmailSchema.safeParse('  customer@example.com  ').success, false);
  assert.equal(customerEmailSchema.safeParse('customer@example.com').success, true);
  assert.equal(customerEmailSchema.safeParse('not-an-email').success, false);

  const initialized = parsePaystackInitialization({
    status: true,
    data: {
      reference: 'VX-REFERENCE',
      access_code: 'server-access-code',
      authorization_url: 'https://checkout.paystack.com/server-access-code',
    },
  }, 'VX-REFERENCE');
  assert.deepEqual(initialized, {
    reference: 'VX-REFERENCE',
    access_code: 'server-access-code',
    authorization_url: 'https://checkout.paystack.com/server-access-code',
  });
});

test('initialization rejects unsafe or mismatched hosted checkout responses', () => {
  assert.equal(parsePaystackInitialization({
    status: true,
    data: {
      reference: 'OTHER-REFERENCE',
      access_code: 'server-access-code',
      authorization_url: 'https://checkout.paystack.com/server-access-code',
    },
  }, 'VX-REFERENCE'), null);
  assert.equal(parsePaystackInitialization({
    status: true,
    data: {
      reference: 'VX-REFERENCE',
      access_code: 'server-access-code',
      authorization_url: 'https://attacker.example/checkout',
    },
  }, 'VX-REFERENCE'), null);
});

test('checkout RPC maps own-store failures to the existing stable code', () => {
  assert.deepEqual(
    mapCheckoutRpcFailure('You cannot place an order at your own store'),
    {
      code: 'OWN_STORE',
      message: "You can't order from your own store. Use a customer account.",
      status: 403,
    }
  );
});

test('initialize uses server-owned customer, amount and database-created order details', () => {
  const route = read('app/api/payments/initialize/route.ts');
  const checkout = read('app/(marketing)/checkout/page.tsx');
  const button = read('components/payments/paystack-checkout-button.tsx');
  const client = read('lib/payments/payment-security.mjs');

  assert.match(route, /requireRole\('customer'\)/);
  assert.match(route, /user\.email\.trim\(\)/);
  assert.match(route, /create_checkout_order/);
  assert.match(route, /amount: payment\.amount_kobo/);
  assert.match(route, /status: 'pending'/);
  assert.match(route, /metadata: \{ order_id: orderId \}/);
  assert.match(route, /reference=\$\{encodeURIComponent\(payment\.reference\)\}/);
  const successResponse = route.match(/return NextResponse\.json\(\{\s*success: true,[\s\S]*?\n\s*\}\);/)?.[0] || '';
  assert.match(successResponse, /authorization_url: initialized\.authorization_url/);
  assert.doesNotMatch(successResponse, /access_code/);
  assert.doesNotMatch(route, /input\.email|input\.amount/);
  for (const code of [
    'OWN_STORE',
    'ITEM_UNAVAILABLE',
    'STORE_CLOSED',
    'FEES_UNAVAILABLE',
    'EMAIL_INVALID',
    'PAYSTACK_REJECTED',
    'PAYSTACK_UNREACHABLE',
  ]) {
    assert.ok(
      route.includes(code) || read('lib/payments/payment-initialize.mjs').includes(code),
      `missing stable error code ${code}`
    );
  }

  assert.match(checkout, /window\.location\.assign\(data\.authorization_url\)/);
  assert.match(checkout, /initialize-existing-order/);
  assert.doesNotMatch(checkout, /email\s*:|amount\s*:/);
  assert.match(button, /initialize-existing-order/);
  assert.match(button, /window\.location\.assign\(data\.authorization_url\)/);
  assert.doesNotMatch(client, /PaystackPop|checkout\.request_inline/);
});

test('verify rejects amount and currency mismatches before payment success processing', () => {
  const payment = { reference: 'VX-REFERENCE', amount_kobo: 250000, currency: 'NGN' };
  assert.equal(matchesPaymentDetails(payment, {
    reference: payment.reference,
    amount: 249999,
    currency: 'NGN',
  }), false);
  assert.equal(matchesPaymentDetails(payment, {
    reference: payment.reference,
    amount: payment.amount_kobo,
    currency: 'USD',
  }), false);
  assert.equal(matchesVerifiedPayment(payment, {
    status: 'pending',
    reference: payment.reference,
    amount: payment.amount_kobo,
    currency: 'NGN',
  }), false);

  const verify = read('lib/payments/paystack-verification.ts');
  const webhook = read('app/api/payments/webhook/route.ts');
  assert.match(verify, /matchesPaymentDetails\(payment, gatewayBody\.data\)/);
  assert.match(verify, /mark_payment_success/);
  assert.match(webhook, /getVerifiedPaymentMismatch/);
  assert.match(webhook, /getPaystackRequestedAmount/);
  assert.match(webhook, /mark_payment_success/);
});

test('success verification is shared and duplicate webhook or return processing is idempotent', () => {
  const migration = read('supabase/migrations/20261228115308_phase_1a_order_payment_rpcs.sql');
  const verify = read('lib/payments/paystack-verification.ts');
  const duplicateGuard = /if v_payment\.status = 'paid' then\s+return jsonb_build_object\('status', 'already_processed'/i;

  assert.match(migration, duplicateGuard);
  assert.match(verify, /p_provider_event_id: `verify:\$\{payment\.reference\}`/);
  assert.match(read('app/api/payments/verify/route.ts'), /verifyStoredPayment/);
  assert.match(read('app/api/payments/webhook/route.ts'), /mark_payment_success/);
});

test('unpaid-order re-payment reuses the owned order and saves a fresh pending reference', () => {
  const route = read('app/api/payments/initialize-existing-order/route.ts');
  const orderPage = read('app/(customer)/orders/[id]/page.tsx');

  assert.match(route, /requireRole\('customer'\)/);
  assert.match(route, /\.eq\('customer_id', user\.id\)/);
  assert.match(route, /group\.status !== 'payment_pending'/);
  assert.match(route, /status: 'pending'/);
  assert.match(route, /crypto\.randomUUID\(\)/);
  assert.match(route, /amount: group\.payable_kobo/);
  assert.doesNotMatch(route, /create_checkout_order/);
  assert.match(orderPage, /Pay now|OrderPaymentStatus/);
  assert.match(orderPage, /verifyStoredPayment\(reference, user\.id, group\.id\)/);
});

test('checkout cart remains empty during server rendering to avoid storage hydration mismatches', () => {
  const cart = read('lib/cart/use-cart.ts');
  assert.doesNotMatch(cart, /export function useCart\(\): UseCartReturn \{\s*initCartOnce\(\)/);
  assert.match(cart, /useState<CartItem\[\]>\(\[\]\)/);
  assert.match(cart, /window\.addEventListener\('storage', handleStorage\);\s*handleUpdate\(\);/);
});
