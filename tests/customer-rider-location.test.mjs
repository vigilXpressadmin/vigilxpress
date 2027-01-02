import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const route = fs.readFileSync('app/api/orders/[id]/rider-location/route.ts', 'utf8');
const map = fs.readFileSync('components/customer/order-rider-map.tsx', 'utf8');
const orderStatus = fs.readFileSync('components/customer/order-payment-status.tsx', 'utf8');

test('rider location API verifies the customer owns the order and an accepted rider is actively delivering', () => {
  assert.match(route, /requireRole\('customer'\)/);
  assert.match(route, /\.eq\('customer_id', user\.id\)/);
  assert.match(route, /\.in\('status', \['picked_up', 'in_transit'\]\)/);
  assert.match(route, /\.eq\('status', 'accepted'\)/);
  assert.match(route, /\.in\('status', \['assigned', 'picked_up', 'in_transit'\]\)/);
  assert.match(route, /last_latitude, last_longitude, last_seen_at/);
  assert.match(route, /Cache-Control.*private, no-store/);
});

test('customer map uses a 220px OpenStreetMap view and polls only the authorized order route', () => {
  assert.match(map, /\/api\/orders\/\$\{encodeURIComponent\(orderGroupId\)\}\/rider-location/);
  assert.match(map, /setInterval\(\(\) => void refreshLocation\(\), 10_000\)/);
  assert.match(map, /tile\.openstreetmap\.org/);
  assert.match(map, /OpenStreetMap<\/a> contributors/);
  assert.match(map, /h-\[220px\]/);
  assert.match(map, /Updated \{updatedSeconds\} sec ago/);
  assert.doesNotMatch(map, /from\('riders'\)/);
  assert.match(orderStatus, /orderStatus === 'picked_up' \|\| orderStatus === 'in_transit'/);
});
