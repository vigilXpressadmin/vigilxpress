import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const route = fs.readFileSync('app/api/orders/[id]/rider-location/route.ts', 'utf8');
const map = fs.readFileSync('components/customer/order-rider-map.tsx', 'utf8');
const orderStatus = fs.readFileSync('components/customer/order-payment-status.tsx', 'utf8');
const riderJobs = fs.readFileSync('components/rider/rider-jobs-panel.tsx', 'utf8');
const riderActive = fs.readFileSync('components/rider/rider-active-panel.tsx', 'utf8');

test('rider location API verifies the customer owns the order and exposes an accepted active delivery', () => {
  assert.match(route, /requireRole\('customer'\)/);
  assert.match(route, /\.eq\('customer_id', user\.id\)/);
  assert.match(route, /\.in\('status', \['rider_assigned', 'picked_up', 'in_transit'\]\)/);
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
  assert.match(orderStatus, /'rider_assigned', 'picked_up', 'in_transit'\]\.includes\(orderStatus\)/);
  assert.match(orderStatus, /setInterval\(\(\) => router\.refresh\(\), 15_000\)/);
});

test('successful rider acceptance navigates directly to Active with location tracking and primary actions', () => {
  assert.match(riderJobs, /if \(action === 'accept'\) \{\s*router\.replace\('\/rider\/active'\);/);
  assert.match(riderActive, /if \(!data\?\.isOnline \|\| !hasActiveDelivery \|\| !navigator\.geolocation\)/);
  assert.match(riderActive, /Pickup<\/p>/);
  assert.match(riderActive, /Drop-off<\/p>/);
  assert.match(riderActive, /Navigate<\/a>/);
  assert.match(riderActive, /Call merchant/);
  assert.match(riderActive, /Call customer/);
  assert.match(riderActive, /<OrderChat/);
});
