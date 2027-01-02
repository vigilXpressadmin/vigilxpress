import test from 'node:test';
import assert from 'node:assert/strict';
import { getPreparationEstimate } from '../lib/orders/preparation-eta.mjs';

const now = Date.parse('2027-01-02T10:00:00.000Z');

test('preparation estimate uses the latest accepted-order deadline and rounds remaining minutes up', () => {
  const result = getPreparationEstimate([
    { status: 'preparing', accepted_at: '2027-01-02T09:50:00.000Z', prep_time_minutes: 20 },
    { status: 'accepted', accepted_at: '2027-01-02T09:55:00.000Z', prep_time_minutes: 10 },
  ], now);

  assert.deepEqual(result, {
    kind: 'estimated',
    minutes: 10,
    expectedAt: Date.parse('2027-01-02T10:10:00.000Z'),
  });
});

test('preparation estimate waits for every active store to accept and choose a prep time', () => {
  const result = getPreparationEstimate([
    { status: 'preparing', accepted_at: '2027-01-02T09:50:00.000Z', prep_time_minutes: 20 },
    { status: 'paid', accepted_at: null, prep_time_minutes: null },
  ], now);

  assert.deepEqual(result, { kind: 'waiting' });
});

test('preparation estimate shows overdue only after the group deadline and hides when all orders are ready', () => {
  assert.deepEqual(
    getPreparationEstimate([
      { status: 'preparing', accepted_at: '2027-01-02T09:30:00.000Z', prep_time_minutes: 20 },
    ], now),
    { kind: 'overdue', expectedAt: Date.parse('2027-01-02T09:50:00.000Z') }
  );
  assert.deepEqual(
    getPreparationEstimate([
      { status: 'ready_for_pickup', accepted_at: '2027-01-02T09:30:00.000Z', prep_time_minutes: 20 },
      { status: 'cancelled', accepted_at: null, prep_time_minutes: null },
    ], now),
    { kind: 'none' }
  );
});
