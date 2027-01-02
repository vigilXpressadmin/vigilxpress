import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const route = fs.readFileSync('app/api/admin/overview/route.ts', 'utf8');
const dashboard = fs.readFileSync('components/admin/admin-operations-dashboard.tsx', 'utf8');
const page = fs.readFileSync('app/(admin)/admin/page.tsx', 'utf8');
const loading = fs.readFileSync('app/(admin)/admin/loading.tsx', 'utf8');

test('admin overview is authenticated, uncached, excludes demo rows and computes requested metrics', () => {
  assert.match(route, /requireRole\('admin'\)/);
  assert.match(route, /Cache-Control': 'private, no-store'/);
  assert.match(route, /!order\.is_demo && merchantById\.get\(order\.merchant_id\)\?\.is_demo !== true/);
  assert.match(route, /paidRevenueKobo:/);
  assert.match(route, /deliveryFeesKobo:/);
  assert.match(route, /serviceFeesKobo:/);
  assert.match(route, /ordersNeedingAttention:/);
  assert.match(route, /isOrderNeedsAttention\(order, now\)/);
  assert.match(route, /ordersToday: orders\.filter/);
  assert.match(route, /lastSeenAt: rider\.last_seen_at/);
});

test('admin dashboard renders the compact live operations layout and refreshes in Realtime with fallback', () => {
  assert.match(page, /<AdminOperationsDashboard \/>/);
  assert.match(dashboard, /setInterval\(\(\) => \{\s*if \(document\.visibilityState === 'visible'\) void load\(true\);\s*\}, 15_000\)/);
  assert.match(dashboard, /table: 'orders'/);
  assert.match(dashboard, /table: 'payments'/);
  assert.match(dashboard, /table: 'riders'/);
  assert.match(dashboard, /Riders online/);
  assert.match(dashboard, /All orders/);
  assert.match(dashboard, /Needs attention/);
  assert.match(dashboard, /hidden min-w-0 md:block/);
  assert.match(dashboard, /md:hidden/);
  assert.match(dashboard, /fixed inset-x-0 bottom-/);
  assert.match(dashboard, /You are offline/);
  assert.match(dashboard, /No live orders/);
  assert.match(loading, /grid-cols-\[minmax\(0,1fr\)_20rem\]/);
});
