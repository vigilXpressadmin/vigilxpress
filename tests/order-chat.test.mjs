import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const migrationName = fs.readdirSync(path.join(process.cwd(), 'supabase/migrations'))
  .find((name) => name.includes('order_group_chat'));
assert.ok(migrationName, 'Order chat migration exists');

const migration = fs.readFileSync(path.join(process.cwd(), 'supabase/migrations', migrationName), 'utf8');
const chat = fs.readFileSync('components/customer/order-chat.tsx', 'utf8');
const page = fs.readFileSync('app/(customer)/orders/[id]/page.tsx', 'utf8');
const status = fs.readFileSync('components/customer/order-payment-status.tsx', 'utf8');
const merchantBoard = fs.readFileSync('components/merchant/merchant-order-board.tsx', 'utf8');
const merchantOrdersApi = fs.readFileSync('app/api/merchant/orders/route.ts', 'utf8');
const riderActive = fs.readFileSync('components/rider/rider-active-panel.tsx', 'utf8');
const riderJobsApi = fs.readFileSync('app/api/rider/jobs/route.ts', 'utf8');

test('order chat stores only bounded text and restricts reads to customer, merchant, or assigned rider', () => {
  assert.match(migration, /create table public\.order_chat_messages/i);
  assert.match(migration, /body text not null check[\s\S]*char_length\(body\) between 1 and 500/i);
  assert.match(migration, /alter table public\.order_chat_messages enable row level security/i);
  assert.match(migration, /private\.is_order_chat_participant[\s\S]*public\.is_order_group_customer[\s\S]*public\.is_order_group_merchant_member[\s\S]*public\.is_order_group_rider/i);
  assert.match(migration, /order_chat_messages_participant_read[\s\S]*using \(private\.is_order_chat_participant\(order_group_id\)\)/i);
  assert.doesNotMatch(migration, /order_chat_messages_participant_read[\s\S]*public\.is_admin/i);
});

test('chat sends are authenticated, participant-only, and locked after all orders are complete', () => {
  assert.match(migration, /sender_id = \(select auth\.uid\(\)\)[\s\S]*private\.can_send_order_chat\(order_group_id\)/i);
  assert.match(migration, /for update[\s\S]*o\.status not in \('delivered', 'cancelled', 'refunded', 'exception'\)/i);
  assert.match(migration, /grant select, insert on public\.order_chat_messages to authenticated/i);
  assert.doesNotMatch(migration, /grant .*update.*delete.*on public\.order_chat_messages/i);
  assert.match(migration, /alter publication supabase_realtime add table public\.order_chat_messages/i);
});

test('customer order page includes the group items and a Realtime chat with clear states', () => {
  assert.match(page, /from\('order_items'\)/);
  assert.match(status, /<h2 className="mb-4 font-extrabold text-ink">Items<\/h2>/);
  assert.match(chat, /table: 'order_chat_messages'/);
  assert.match(chat, /table: 'orders'[\s\S]*filter: `order_group_id=eq\.\$\{orderGroupId\}`[\s\S]*router\.refresh\(\)/);
  assert.match(chat, /maxLength=\{500\}/);
  assert.match(chat, /No messages yet/);
  assert.match(chat, /You are offline/);
  assert.match(chat, /This chat is closed because delivery is complete/);
  assert.match(chat, /min-h-12/);
  assert.match(chat, /backdrop-filter/);
  assert.match(status, /<OrderChat orderGroupId=\{orderId\}/);
});

test('merchant and rider order views reuse the inline chat with unread state', () => {
  assert.match(merchantOrdersApi, /userId: ctx\.user\.id/);
  assert.match(merchantBoard, /orderGroupId=\{order\.order_group_id\}[\s\S]*triggerPlacement="inline"/);
  assert.match(riderJobsApi, /userId: user\.id/);
  assert.match(riderJobsApi, /orderGroupId: job\.order_group_id/);
  assert.match(riderActive, /orderGroupId=\{job\.orderGroupId\}[\s\S]*triggerPlacement="inline"/);
  assert.match(chat, /aria-label=\{unread \? 'Open order chat, unread messages'/);
  assert.match(chat, /localStorage\.setItem\(readStateKey/);
  assert.match(chat, /min-h-12/);
});
