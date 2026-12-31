import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canMerchantTransition,
  hasMerchantPermission,
  isOrderNeedsAttention,
  simulateOrderSnapshot,
  nairaToKobo,
  koboToNairaInput,
  computeEarningsSummary,
  getOrderTab,
} from '../lib/merchant/order-rules.mjs';
import {
  getMissingEnvNames,
  matchesExpectedSupabaseRef,
} from '../scripts/check-env.mjs';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('merchant allowed transitions via transition_order aliases', () => {
  assert.deepEqual(canMerchantTransition('paid', 'MERCHANT_ACCEPTED'), {
    ok: true,
    targetStatus: 'accepted',
  });
  assert.deepEqual(canMerchantTransition('paid', 'REJECTED'), {
    ok: true,
    targetStatus: 'refund_pending',
  });
  assert.deepEqual(canMerchantTransition('accepted', 'PREPARING'), {
    ok: true,
    targetStatus: 'preparing',
  });
  assert.deepEqual(canMerchantTransition('preparing', 'READY_FOR_PICKUP'), {
    ok: true,
    targetStatus: 'ready_for_pickup',
  });
  // Active staff can also handle order transitions
  assert.equal(
    canMerchantTransition('paid', 'MERCHANT_ACCEPTED', { actorRole: 'staff' }).ok,
    true
  );
  assert.equal(
    canMerchantTransition('accepted', 'PREPARING', { actorRole: 'merchant_staff' }).ok,
    true
  );
});

test('merchant blocked transitions (skipping states, privileged targets, pending merchant)', () => {
  assert.equal(canMerchantTransition('paid', 'PREPARING').ok, false);
  assert.equal(canMerchantTransition('paid', 'READY_FOR_PICKUP').ok, false);
  assert.equal(canMerchantTransition('paid', 'delivered').ok, false);
  assert.equal(canMerchantTransition('ready_for_pickup', 'rider_assigned').ok, false);
  assert.equal(canMerchantTransition('ready_for_pickup', 'picked_up').ok, false);
  assert.equal(canMerchantTransition('in_transit', 'delivered').ok, false);
  assert.equal(canMerchantTransition('payment_pending', 'MERCHANT_ACCEPTED').ok, false);
  assert.equal(canMerchantTransition('payment_pending', 'paid').ok, false);
  assert.equal(canMerchantTransition('delivered', 'REJECTED').ok, false);
  // Pending/unapproved merchants cannot accept or reject orders
  assert.equal(
    canMerchantTransition('paid', 'MERCHANT_ACCEPTED', { merchantApproved: false }).ok,
    false
  );
  assert.equal(
    canMerchantTransition('paid', 'REJECTED', { merchantApproved: false }).ok,
    false
  );
  // Non-merchant actors rejected
  assert.equal(
    canMerchantTransition('paid', 'MERCHANT_ACCEPTED', { actorRole: 'customer' }).ok,
    false
  );
});

test('merchant_staff permission limits (orders + sold-out only; no bank or earnings)', () => {
  // Allowed for staff
  for (const perm of ['orders:read', 'orders:transition', 'orders:flag_attention', 'products:read', 'products:toggle_availability', 'store:read']) {
    assert.equal(hasMerchantPermission('staff', perm), true, `staff should have ${perm}`);
    assert.equal(hasMerchantPermission('owner', perm), true, `owner should have ${perm}`);
  }
  // Blocked for staff, allowed for owner
  for (const perm of ['bank:read', 'bank:edit', 'earnings:read', 'store:edit', 'products:create', 'products:edit', 'products:delete', 'products:upload_image']) {
    assert.equal(hasMerchantPermission('staff', perm), false, `staff must NOT have ${perm}`);
    assert.equal(hasMerchantPermission('owner', perm), true, `owner should have ${perm}`);
  }
});

test('server APIs enforce requireRole() for merchant_owner vs merchant_staff', () => {
  const requireRoleSrc = read('lib/auth/require-role.ts');
  assert.match(requireRoleSrc, /'merchant_owner'/);
  assert.match(requireRoleSrc, /roles\.includes\('merchant'\)/);

  const earningsRoute = read('app/api/merchant/earnings/route.ts');
  assert.match(earningsRoute, /getMerchantContext\(\{\s*ownerOnly:\s*true\s*\}\)/);

  const productsRoute = read('app/api/merchant/products/route.ts');
  assert.match(productsRoute, /getMerchantContext\(\{\s*ownerOnly:\s*true\s*\}\)/);

  const productIdRoute = read('app/api/merchant/products/[id]/route.ts');
  assert.match(productIdRoute, /getMerchantContext\(\{\s*ownerOnly:\s*true\s*\}\)/);

  const storeRoute = read('app/api/merchant/store/route.ts');
  assert.match(storeRoute, /getMerchantContext\(\{\s*ownerOnly:\s*true\s*\}\)/);
  assert.match(storeRoute, /bankAccount:\s*isOwner\s*\?/);

  const transitionRoute = read('app/api/merchant/orders/[id]/transition/route.ts');
  assert.match(transitionRoute, /rpc\('transition_order'/);
  assert.doesNotMatch(transitionRoute, /createAdminClient/);
  assert.doesNotMatch(transitionRoute, /\.from\('orders'\)\.update\(/);
});

test('phase 2 SQL migration enforces owner-only bank, earnings, settlements, and storage folder RLS', () => {
  const sql = read('supabase/migrations/20261230120000_phase_2_merchant_app.sql');
  assert.match(sql, /create table if not exists public\.merchant_bank_accounts/i);
  assert.match(sql, /alter table public\.merchant_bank_accounts enable row level security/i);
  assert.match(sql, /create policy merchant_bank_accounts_owner_read[\s\S]*is_merchant_owner/i);
  assert.match(sql, /create policy settlements_merchant_read[\s\S]*is_merchant_owner/i);
  assert.match(sql, /create policy ledger_participant_read[\s\S]*is_merchant_owner/i);
  assert.match(sql, /'product-images'/);
  assert.match(sql, /public\.is_merchant_owner\(\(\(storage\.foldername\(name\)\)\[1\]\)::uuid\)/i);
  assert.match(sql, /create or replace function public\.flag_order_needs_attention/i);
  assert.match(sql, /create or replace function public\.set_product_availability/i);
  assert.match(sql, /alter publication supabase_realtime add table public\.orders/i);
});

test('price snapshot immutability: updating product price does not alter existing order items', () => {
  const existingOrderItem = {
    product_id: '55555555-5555-4555-8555-555555555001',
    name_snapshot: 'Party Jollof Rice & Chicken',
    unit_price_kobo: 350000,
    quantity: 2,
    total_kobo: 700000,
  };
  const check = simulateOrderSnapshot(existingOrderItem, 500000);
  assert.equal(check.unit_price_kobo, 350000);
  assert.equal(check.total_kobo, 700000);
  assert.equal(check.current_product_price_kobo, 500000);
  assert.equal(check.snapshot_preserved, true);

  // Also ensure the product PATCH route never touches order_items or orders
  const productIdRoute = read('app/api/merchant/products/[id]/route.ts');
  assert.doesNotMatch(productIdRoute, /\.from\('order_items'\)/);
  assert.doesNotMatch(productIdRoute, /\.from\('orders'\)/);
});

test('60-second unacknowledged PAID order attention detector', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  assert.equal(
    isOrderNeedsAttention({ status: 'paid', paid_at: '2026-12-30T11:59:30Z', needs_attention: false }, now),
    false
  );
  assert.equal(
    isOrderNeedsAttention({ status: 'paid', paid_at: '2026-12-30T11:59:00Z', needs_attention: false }, now),
    true
  );
  assert.equal(
    isOrderNeedsAttention({ status: 'accepted', paid_at: '2026-12-30T11:50:00Z', needs_attention: false }, now),
    false
  );
  assert.equal(
    isOrderNeedsAttention({ status: 'paid', paid_at: '2026-12-30T11:59:55Z', needs_attention: true }, now),
    true
  );
});

test('naira to kobo conversion and order tab classification', () => {
  assert.equal(nairaToKobo('3500'), 350000);
  assert.equal(nairaToKobo('3,500.50'), 350050);
  assert.equal(koboToNairaInput(350000), '3500');
  assert.equal(koboToNairaInput(350050), '3500.50');
  assert.throws(() => nairaToKobo('-5'));
  assert.equal(getOrderTab('paid'), 'new');
  assert.equal(getOrderTab('accepted'), 'preparing');
  assert.equal(getOrderTab('preparing'), 'preparing');
  assert.equal(getOrderTab('ready_for_pickup'), 'ready');
  assert.equal(getOrderTab('rider_assigned'), 'ready');
  assert.equal(getOrderTab('delivered'), 'done');
  assert.equal(getOrderTab('refund_pending'), 'done');
});

test('earnings summary uses delivered orders & ledger entries only and excludes is_demo for live merchants', () => {
  const now = new Date('2026-12-30T12:00:00Z');
  const orders = [
    // Delivered live order today
    { id: 'ord-1', status: 'delivered', subtotal_kobo: 1000000, merchant_allocation_kobo: 880000, is_demo: false, updated_at: '2026-12-30T10:00:00Z' },
    // Not delivered -> excluded
    { id: 'ord-2', status: 'preparing', subtotal_kobo: 500000, merchant_allocation_kobo: 0, is_demo: false, updated_at: '2026-12-30T10:00:00Z' },
    // Delivered demo order -> excluded for live merchant, included for demo merchant
    { id: 'ord-3', status: 'delivered', subtotal_kobo: 400000, merchant_allocation_kobo: 352000, is_demo: true, updated_at: '2026-12-30T11:00:00Z' },
  ];
  const ledgerEntries = [
    { order_id: 'ord-1', entry_type: 'merchant_allocation', direction: 'credit', amount_kobo: 880000 },
    { order_id: 'ord-1', entry_type: 'platform_commission', direction: 'credit', amount_kobo: 120000 },
    { order_id: 'ord-3', entry_type: 'merchant_allocation', direction: 'credit', amount_kobo: 352000 },
    { order_id: 'ord-3', entry_type: 'platform_commission', direction: 'credit', amount_kobo: 48000 },
  ];

  const liveSummary = computeEarningsSummary({ orders, ledgerEntries, isDemoMerchant: false, now });
  assert.equal(liveSummary.deliveredOrderCount, 1);
  assert.equal(liveSummary.today.grossKobo, 1000000);
  assert.equal(liveSummary.today.commissionKobo, 120000);
  assert.equal(liveSummary.today.netKobo, 880000);
  assert.equal(liveSummary.netPayableKobo, 880000);

  const demoSummary = computeEarningsSummary({ orders, ledgerEntries, isDemoMerchant: true, now });
  assert.equal(demoSummary.deliveredOrderCount, 2);
  assert.equal(demoSummary.today.grossKobo, 1400000);
  assert.equal(demoSummary.today.commissionKobo, 168000);
  assert.equal(demoSummary.today.netKobo, 1232000);
  assert.equal(demoSummary.netPayableKobo, 1232000);
});

test('quick fixes: validate.mjs CHECK regex is case-insensitive and pricing-settings returns friendly 503', () => {
  const validateSrc = read('tools/validate.mjs');
  assert.match(validateSrc, /check \\\(price_kobo >= 0\\\)\/gi/);

  const pricingLib = read('lib/pricing-settings.ts');
  assert.match(pricingLib, /class PricingSettingsError/);
  assert.match(pricingLib, /MISSING_CONFIG/);
  assert.match(pricingLib, /MISSING_SETTINGS/);

  const pricingRoute = read('app/api/pricing-settings/route.ts');
  assert.match(pricingRoute, /PricingSettingsError/);
  assert.match(pricingRoute, /no-store/);
});

test('environment check accepts either public Supabase key and only reports missing variable names', () => {
  assert.deepEqual(
    getMissingEnvNames({
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
      NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY: 'pk_test_example',
      PAYSTACK_SECRET_KEY: 'sk_test_example',
      NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
    }),
    ['SUPABASE_SERVICE_ROLE_KEY']
  );
  assert.deepEqual(
    getMissingEnvNames({
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY: 'pk_test_example',
      PAYSTACK_SECRET_KEY: 'sk_test_example',
      NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
    }),
    []
  );
  assert.equal(
    matchesExpectedSupabaseRef('https://devref.supabase.co', 'devref'),
    true
  );
  assert.equal(
    matchesExpectedSupabaseRef('https://otherref.supabase.co', 'devref'),
    false
  );

  const packageJson = JSON.parse(read('package.json'));
  assert.equal(packageJson.scripts.predev, 'node scripts/check-env.mjs');
  assert.match(packageJson.scripts.prebuild, /scripts\/check-env\.mjs/);
  assert.match(packageJson.scripts.prebuild, /scripts\/check-build-env\.mjs/);

  const buildCheck = read('scripts/check-build-env.mjs');
  assert.match(buildCheck, /VERCEL_ENV === 'preview'/);
  assert.match(buildCheck, /Preview build is continuing/);
  assert.match(buildCheck, /else\s*\{\s*console\.log\('✓ Pre-build environment verification passed: Supabase credentials detected\.'\);\s*\}/);
  assert.equal((buildCheck.match(/Supabase credentials detected/g) || []).length, 1);

  assert.equal(packageJson.engines.node, '22.x');
  assert.equal(JSON.parse(read('package-lock.json')).packages[''].engines.node, '22.x');
});

test('DEV order seed is clearly guarded and creates a fresh paid attention order with an item', () => {
  const sql = read('supabase/seed/dev_test_order.sql');
  assert.match(sql, /DEV ONLY\. NEVER RUN THIS FILE AGAINST PRODUCTION/i);
  assert.match(sql, /'paid'[\s\S]*'dev-test-order:' \|\| gen_random_uuid\(\)::text/);
  assert.match(sql, /'22222222-2222-4222-8222-222222222001'/);
  assert.match(sql, /'33333333-3333-4333-8333-333333333001'/);
  assert.match(sql, /'55555555-5555-4555-8555-555555555001'/);
  assert.match(sql, /needs_attention[\s\S]*true/);

  const merchantSeed = read('supabase/seed/dev_merchant.sql');
  assert.match(merchantSeed, /email_confirmed_at/);
  assert.match(merchantSeed, /insert into auth\.identities/i);
  assert.match(merchantSeed, /ikenne\.merchant@demo\.vigilxpress\.local/);
  assert.match(merchantSeed, /'merchant'\),/);
  assert.match(merchantSeed, /'merchant_staff'\)/);
});

test('pricing consumers render a non-price fallback and checkout can retry when fees are missing', () => {
  const home = read('app/(marketing)/page.tsx');
  assert.match(home, /catch \(error\)/);
  assert.match(home, /error\.code/);
  assert.match(home, /Fees are shown at checkout/);

  const cart = read('app/(marketing)/cart/page.tsx');
  assert.match(cart, /retryPricing/);
  assert.match(cart, /Fees are shown at checkout/);

  const checkout = read('app/(marketing)/checkout/page.tsx');
  assert.match(checkout, /Checkout is paused until current fees can be loaded/);
  assert.match(checkout, /Retry/);
  assert.match(checkout, /pricingError/);
});
