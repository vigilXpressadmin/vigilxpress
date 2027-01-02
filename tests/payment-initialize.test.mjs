import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('checkout RPC failures map to friendly, specific payment errors without exposing raw errors', () => {
  const route = read('app/api/payments/initialize/route.ts');
  for (const code of ['OWN_STORE', 'ITEM_UNAVAILABLE', 'STORE_CLOSED', 'FEES_UNAVAILABLE']) {
    assert.match(route, new RegExp(`code: '${code}'`));
  }
  assert.match(route, /You can't order from your own store\. Use a customer account\./);
  assert.match(route, /PAYSTACK_REJECTED/);
  assert.match(route, /PAYSTACK_UNREACHABLE/);
  assert.match(route, /logPaymentFailure\(failure\.code\)/);
  assert.doesNotMatch(route, /paystack\.message/);
});

test('checkout only offers retries for explicitly retryable errors', () => {
  const checkout = read('app/(marketing)/checkout/page.tsx');
  assert.match(checkout, /submissionError\.retryable && \(/);
  assert.match(checkout, /data\.retryable === true && data\.code === 'PAYSTACK_UNREACHABLE'/);
  assert.match(checkout, /orderGroupId: retryOrderGroupId \|\| undefined/);
});

test('Paystack uses a validated masked auth-session email and the client only opens server transactions', () => {
  const route = read('app/api/payments/initialize/route.ts');
  const checkout = read('app/(marketing)/checkout/page.tsx');
  const button = read('components/payments/paystack-checkout-button.tsx');
  const paystackClient = read('lib/payments/paystack-client.ts');

  assert.match(route, /const \{ user \} = await requireRole\('customer'\)/);
  assert.match(route, /const email = typeof user\.email === 'string' \? user\.email\.trim\(\) : ''/);
  assert.match(route, /emailSchema\.safeParse\(email\)/);
  assert.match(route, /maskEmail\(email\)/);
  assert.match(route, /email,\s*amount: payment\.amount_kobo/);
  assert.doesNotMatch(route, /\.from\('profiles'\)/);

  assert.doesNotMatch(checkout, /email\s*:/);
  assert.match(checkout, /code === 'EMAIL_INVALID'/);
  assert.match(checkout, /href="\/account"/);
  assert.doesNotMatch(button, /email\s*:|createClient|auth\.getUser/);
  assert.match(button, /body: JSON\.stringify\(\{ orderGroupId \}\)/);
  assert.match(button, /triggerPaystackPayment\(\{\s*accessCode/);
  assert.doesNotMatch(paystackClient, /email\s*:/);
  assert.match(paystackClient, /access_code: options\.accessCode/);
});

test('RLS helper grant is additive and does not grant checkout or payment RPCs', () => {
  const migrationPath = fs.readdirSync(path.join(root, 'supabase/migrations'))
    .find((name) => name.includes('grant_has_active_role_to_authenticated'));
  assert.ok(migrationPath, 'additive helper privilege migration exists');

  const migration = fs.readFileSync(path.join(root, 'supabase/migrations', migrationPath), 'utf8');
  assert.match(migration, /GRANT EXECUTE ON FUNCTION private\.has_active_role\(uuid, text\) TO authenticated;/i);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.(create_checkout_order|mark_payment_success|.*payment.*)\(/i);
});

test('cart storage is initialized after the initial render to keep SSR markup stable', () => {
  const cart = read('lib/cart/use-cart.ts');
  assert.doesNotMatch(cart, /export function useCart\(\): UseCartReturn \{\s*initCartOnce\(\)/);
  assert.match(cart, /window\.addEventListener\('storage', handleStorage\);\s*handleUpdate\(\);/);
});
