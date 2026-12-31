-- DEV ONLY. NEVER RUN THIS FILE AGAINST PRODUCTION.
-- Inserts one fresh, paid demo order on each run for the seeded
-- "Ikenne Grill & Kitchen (Demo)" merchant, without creating a Paystack payment.
-- Run only after supabase/seed/dev_merchant.sql has completed in a DEV database.

begin;

with new_group as (
  insert into public.order_groups (
    customer_id,
    status,
    idempotency_key,
    delivery_address,
    payable_kobo,
    currency
  )
  values (
    '11111111-1111-4111-8111-111111111001',
    'paid',
    'dev-test-order:' || gen_random_uuid()::text,
    '{"label":"DEV test delivery","line1":"14 Awolowo Road","area":"Ikenne","city":"Ikenne","instructions":"DEV test order"}'::jsonb,
    350000,
    'NGN'
  )
  returning id
),
new_order as (
  insert into public.orders (
    order_group_id,
    merchant_id,
    store_id,
    status,
    subtotal_kobo,
    merchant_allocation_kobo,
    is_demo,
    paid_at,
    needs_attention,
    attention_flagged_at
  )
  select
    new_group.id,
    '22222222-2222-4222-8222-222222222001',
    '33333333-3333-4333-8333-333333333001',
    'paid',
    350000,
    0,
    true,
    now() - interval '2 minutes',
    true,
    now()
  from new_group
  returning id
)
insert into public.order_items (
  order_id,
  product_id,
  name_snapshot,
  unit_price_kobo,
  quantity,
  total_kobo
)
select
  new_order.id,
  '55555555-5555-4555-8555-555555555001',
  'Party Jollof Rice & Chicken (DEV test)',
  350000,
  1,
  350000
from new_order;

commit;
