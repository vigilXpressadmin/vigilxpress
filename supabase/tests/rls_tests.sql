-- Run only against a disposable DEV project after all migrations are applied.
-- The transaction rolls all fixtures back when the script completes.

begin;

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
)
values
  ('a1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'rls-customer-a@example.invalid', '', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('a1000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'rls-customer-b@example.invalid', '', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('a1000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'rls-merchant@example.invalid', '', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('a1000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'rls-rider@example.invalid', '', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('a1000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'rls-admin@example.invalid', '', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('a1000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'rls-merchant-b@example.invalid', '', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}')
on conflict (id) do nothing;

insert into public.profiles (id, full_name, email)
values
  ('a1000000-0000-4000-8000-000000000001', 'RLS Customer A', 'rls-customer-a@example.invalid'),
  ('a1000000-0000-4000-8000-000000000002', 'RLS Customer B', 'rls-customer-b@example.invalid'),
  ('a1000000-0000-4000-8000-000000000003', 'RLS Merchant', 'rls-merchant@example.invalid'),
  ('a1000000-0000-4000-8000-000000000004', 'RLS Rider', 'rls-rider@example.invalid'),
  ('a1000000-0000-4000-8000-000000000005', 'RLS Admin', 'rls-admin@example.invalid'),
  ('a1000000-0000-4000-8000-000000000006', 'RLS Merchant B', 'rls-merchant-b@example.invalid')
on conflict (id) do update set full_name = excluded.full_name, email = excluded.email;

insert into public.user_roles (user_id, role)
values
  ('a1000000-0000-4000-8000-000000000001', 'customer'),
  ('a1000000-0000-4000-8000-000000000002', 'customer'),
  ('a1000000-0000-4000-8000-000000000003', 'merchant'),
  ('a1000000-0000-4000-8000-000000000004', 'rider'),
  ('a1000000-0000-4000-8000-000000000005', 'admin'),
  ('a1000000-0000-4000-8000-000000000006', 'merchant')
on conflict do nothing;

insert into public.merchants (id, owner_id, business_name, approval_status)
values ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000003', 'RLS Test Merchant', 'approved')
on conflict (id) do nothing;

insert into public.merchants (id, owner_id, business_name, approval_status)
values ('b1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000006', 'RLS Test Merchant B', 'approved')
on conflict (id) do nothing;

insert into public.stores (
  id, merchant_id, owner_id, slug, name, category, description, is_open, is_approved
)
values (
  'c1000000-0000-4000-8000-000000000001',
  'b1000000-0000-4000-8000-000000000001',
  'a1000000-0000-4000-8000-000000000003',
  'rls-test-store', 'RLS Test Store', 'Food', 'Test fixture', true, true
)
on conflict (id) do nothing;

insert into public.stores (
  id, merchant_id, owner_id, slug, name, category, description, is_open, is_approved
)
values (
  'c1000000-0000-4000-8000-000000000002',
  'b1000000-0000-4000-8000-000000000002',
  'a1000000-0000-4000-8000-000000000006',
  'rls-test-store-b', 'RLS Test Store B', 'Food', 'Fixture only', true, true
)
on conflict (id) do nothing;

insert into public.products (
  id, store_id, merchant_id, name, description, price_kobo, is_available, is_approved
)
values (
  'd1000000-0000-4000-8000-000000000001',
  'c1000000-0000-4000-8000-000000000001',
  'b1000000-0000-4000-8000-000000000001',
  'RLS Test Product', 'Fixture only', 100000, true, true
)
on conflict (id) do nothing;

insert into public.products (
  id, store_id, merchant_id, name, description, price_kobo, is_available, is_approved
)
values (
  'd1000000-0000-4000-8000-000000000002',
  'c1000000-0000-4000-8000-000000000002',
  'b1000000-0000-4000-8000-000000000002',
  'RLS Test Product B', 'Fixture only', 100000, true, true
)
on conflict (id) do nothing;

insert into public.order_groups (
  id, customer_id, status, idempotency_key, delivery_address, payable_kobo,
  currency, delivery_fee_kobo, service_fee_kobo
)
values
  ('e1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'paid', 'rls-group-a', '{"city":"Ikenne","area":"Test","line1":"1 Test Road"}', 180000, 'NGN', 80000, 0),
  ('e1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000002', 'payment_pending', 'rls-group-b', '{"city":"Ikenne","area":"Test","line1":"2 Test Road"}', 180000, 'NGN', 80000, 0),
  ('e1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000002', 'payment_pending', 'rls-group-c', '{"city":"Ikenne","area":"Test","line1":"3 Test Road"}', 180000, 'NGN', 80000, 0)
on conflict (id) do nothing;

insert into public.orders (
  id, order_group_id, merchant_id, store_id, status, subtotal_kobo, is_demo
)
values
  ('f1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'paid', 100000, false),
  ('f1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'payment_pending', 100000, false),
  ('f1000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000002', 'payment_pending', 100000, false)
on conflict (id) do nothing;

insert into public.order_items (id, order_id, product_id, name_snapshot, unit_price_kobo, quantity, total_kobo)
values
  ('f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'RLS Test Product', 100000, 1, 100000),
  ('f2000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000001', 'RLS Test Product', 100000, 1, 100000)
on conflict (id) do nothing;

insert into public.payments (
  id, order_group_id, provider, method, reference, amount_kobo, currency, status, idempotency_key
)
values
  ('f3000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'paystack', 'paystack', 'rls-paid-a', 180000, 'NGN', 'paid', 'rls-payment-a'),
  ('f3000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000002', 'paystack', 'paystack', 'rls-pending-b', 180000, 'NGN', 'initialized', 'rls-payment-b')
on conflict (id) do nothing;

insert into public.riders (id, user_id, approval_status, is_online)
values ('f4000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000004', 'approved', true)
on conflict (id) do nothing;

insert into public.delivery_jobs (
  id, order_group_id, status, customer_delivery_pin_hash, delivery_fee_kobo
)
values (
  'f5000000-0000-4000-8000-000000000001',
  'e1000000-0000-4000-8000-000000000001',
  'assigned',
  extensions.crypt('1234', extensions.gen_salt('bf')),
  80000
)
on conflict (id) do nothing;

insert into public.delivery_assignments (id, delivery_job_id, rider_id, status, responded_at)
values (
  'f6000000-0000-4000-8000-000000000001',
  'f5000000-0000-4000-8000-000000000001',
  'f4000000-0000-4000-8000-000000000001',
  'accepted',
  now()
)
on conflict (id) do nothing;

insert into public.ledger_accounts (id, owner_type, owner_id)
values ('f7000000-0000-4000-8000-000000000001', 'merchant', 'b1000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;

-- Customer: own reads succeed; another customer's rows and all critical direct writes fail.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

do $$
begin
  if (select count(*) from public.orders where id = 'f1000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Customer cannot read their own order';
  end if;
  if (select count(*) from public.orders where id = 'f1000000-0000-4000-8000-000000000002') <> 0 then
    raise exception 'Customer can read another customer''s order';
  end if;
  if (select count(*) from public.payments where id = 'f3000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Customer cannot read their own payment';
  end if;
  if (select count(*) from public.delivery_jobs where id = 'f5000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Customer cannot read their own delivery job';
  end if;
  if has_column_privilege(current_user, 'public.delivery_jobs', 'customer_delivery_pin_hash', 'SELECT') then
    raise exception 'Customer can read the stored delivery PIN hash';
  end if;
  if has_function_privilege(current_user, 'public.customer_get_delivery_pin(uuid,uuid)', 'EXECUTE') then
    raise exception 'Customer can call the privileged PIN issuing function directly';
  end if;

  begin
    update public.orders set status = 'paid' where id = 'f1000000-0000-4000-8000-000000000001';
    raise exception 'Customer directly changed an order status';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.order_items (order_id, product_id, name_snapshot, unit_price_kobo, quantity, total_kobo)
    values ('f1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'Injected', 1, 1, 1);
    raise exception 'Customer directly inserted order items';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.payments set status = 'paid' where id = 'f3000000-0000-4000-8000-000000000002';
    raise exception 'Customer directly changed payment status';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.order_events (order_id, order_group_id, to_status)
    values ('f1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'paid');
    raise exception 'Customer directly inserted an order event';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.ledger_entries (account_id, entry_type, direction, amount_kobo, idempotency_key)
    values ('f7000000-0000-4000-8000-000000000001', 'adjustment', 'credit', 1, 'rls-forbidden');
    raise exception 'Customer directly inserted a ledger entry';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.delivery_assignments set status = 'accepted'
    where id = 'f6000000-0000-4000-8000-000000000001';
    raise exception 'Customer directly changed a delivery assignment';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.delivery_proofs (delivery_job_id, note)
    values ('f5000000-0000-4000-8000-000000000001', 'forged');
    raise exception 'Customer directly inserted delivery proof';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Merchant: own store orders are visible; another merchant's are not.
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.orders where merchant_id = 'b1000000-0000-4000-8000-000000000001') <> 2 then
    raise exception 'Merchant cannot read its own orders or read another merchant''s rows';
  end if;
  if (public.transition_order('f1000000-0000-4000-8000-000000000001', 'merchant_accepted')).status <> 'accepted' then
    raise exception 'Merchant cannot transition its own paid order';
  end if;
  perform public.transition_order('f1000000-0000-4000-8000-000000000001', 'preparing');
  perform public.transition_order('f1000000-0000-4000-8000-000000000001', 'ready_for_pickup');
  if (select count(*) from public.orders where id = 'f1000000-0000-4000-8000-000000000003') <> 0 then
    raise exception 'Merchant can read another merchant''s order';
  end if;
  begin
    perform public.transition_order('f1000000-0000-4000-8000-000000000002', 'merchant_accepted');
    raise exception 'Merchant transitioned an order from an invalid state';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

-- Dispatch: an administrator moves the ready order to rider_assigned.
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000005', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
select public.transition_order('f1000000-0000-4000-8000-000000000001', 'rider_assigned');
-- Rider: assigned delivery is visible; five wrong PIN attempts trigger a 15-minute lock.
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000004', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
do $$
declare
  v_result jsonb;
  v_try integer;
begin
  perform public.transition_order('f1000000-0000-4000-8000-000000000001', 'picked_up');
  perform public.transition_order('f1000000-0000-4000-8000-000000000001', 'arriving');
  if (select count(*) from public.delivery_jobs where id = 'f5000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Rider cannot read their assigned delivery';
  end if;
  for v_try in 1..5 loop
    v_result := public.verify_delivery_pin('f1000000-0000-4000-8000-000000000001', '9999');
  end loop;
  if v_result ->> 'status' <> 'locked' then
    raise exception 'PIN did not lock after five failed attempts';
  end if;
  v_result := public.verify_delivery_pin('f1000000-0000-4000-8000-000000000001', '1234');
  if v_result ->> 'status' <> 'locked' then
    raise exception 'Locked PIN accepted another attempt';
  end if;
end;
$$;

-- Payment service: mismatched amounts fail; duplicate success is a no-op.
reset role;
set local role service_role;
select set_config('request.jwt.claim.role', 'service_role', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$
declare
  v_result jsonb;
  v_checkout record;
begin
  begin
    perform public.mark_payment_success('rls-pending-b', 179999, 'NGN', 'rls-bad-amount', '{"status":"success"}');
    raise exception 'Mismatched payment amount was accepted';
  exception when sqlstate '22023' then null;
  end;
  v_result := public.mark_payment_success('rls-pending-b', 180000, 'NGN', 'rls-payment-event-b', '{"status":"success"}');
  if v_result ->> 'status' <> 'paid' then
    raise exception 'Valid payment was not marked paid';
  end if;
  v_result := public.mark_payment_success('rls-pending-b', 180000, 'NGN', 'rls-payment-event-b', '{"status":"success"}');
  if v_result ->> 'status' <> 'already_processed' then
    raise exception 'Duplicate payment event was not idempotent';
  end if;
  if (select count(*) from public.order_events where order_group_id = 'e1000000-0000-4000-8000-000000000002' and to_status = 'paid') <> 1 then
    raise exception 'Duplicate payment created duplicate order events';
  end if;

  select * into v_checkout
  from public.create_checkout_order(
    'a1000000-0000-4000-8000-000000000001',
    '{"city":"Ikenne","area":"Test","line1":"4 Test Road"}',
    '[{"productId":"d1000000-0000-4000-8000-000000000001","quantity":1,"priceKobo":1}]',
    'within_3km'
  );
  if v_checkout.amount_kobo <> 190000
     or v_checkout.delivery_fee_kobo <> 80000
     or v_checkout.service_fee_kobo <> 10000 then
    raise exception 'Checkout did not calculate totals from the database settings';
  end if;

  if not public.consume_api_rate_limit('rls-test-rate-limit', 1, 60) then
    raise exception 'First rate-limited request was unexpectedly denied';
  end if;
  if public.consume_api_rate_limit('rls-test-rate-limit', 1, 60) then
    raise exception 'Rate limiter allowed more than the configured request limit';
  end if;
end;
$$;

-- Admin transfer: visible method and audit record are written together.
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000005', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
do $$
declare
  v_payment_id uuid;
begin
  v_payment_id := public.admin_mark_paid_by_transfer(
    'f1000000-0000-4000-8000-000000000003', 'RLS-TRANSFER-001', 'DEV RLS test transfer'
  );
  if (select method from public.payments where id = v_payment_id) <> 'manual_transfer' then
    raise exception 'Transfer payment method flag was not stored';
  end if;
  if not exists (
    select 1 from public.audit_logs
    where action = 'admin_mark_paid_by_transfer'
      and entity_id = 'e1000000-0000-4000-8000-000000000003'
  ) then
    raise exception 'Manual transfer audit log row was not written';
  end if;
end;
$$;

-- Phase 2: Merchant owner vs staff boundaries, cross-merchant isolation, and price snapshot immutability.
reset role;
insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
)
values (
  'a1000000-0000-4000-8000-000000000007', 'authenticated', 'authenticated',
  'rls-staff-a@example.invalid', '', now(), now(), now(),
  '{"provider":"email","providers":["email"]}', '{}'
)
on conflict (id) do nothing;

insert into public.profiles (id, full_name, email)
values ('a1000000-0000-4000-8000-000000000007', 'RLS Staff A', 'rls-staff-a@example.invalid')
on conflict (id) do update set full_name = excluded.full_name, email = excluded.email;

insert into public.user_roles (user_id, role)
values ('a1000000-0000-4000-8000-000000000007', 'merchant_staff')
on conflict do nothing;

insert into public.merchant_staff_memberships (user_id, merchant_id, status)
values ('a1000000-0000-4000-8000-000000000007', 'b1000000-0000-4000-8000-000000000001', 'active')
on conflict (user_id, merchant_id) do update set status = 'active';

insert into public.merchant_bank_accounts (merchant_id, bank_name, bank_code, account_number, account_name)
values ('b1000000-0000-4000-8000-000000000001', 'Test Bank', '058', '0123456789', 'RLS Merchant A')
on conflict (merchant_id) do nothing;

insert into public.ledger_entries (account_id, order_id, entry_type, direction, amount_kobo, idempotency_key)
values ('f7000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'merchant_allocation', 'credit', 88000, 'rls-phase2-entry')
on conflict (idempotency_key) do nothing;

insert into public.merchant_settlements (merchant_id, amount_kobo, status, idempotency_key)
values ('b1000000-0000-4000-8000-000000000001', 88000, 'paid', 'rls-phase2-settlement')
on conflict (idempotency_key) do nothing;

-- Merchant B cannot read or mutate Merchant A's products, store, bank account, or orders
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000006', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.merchant_bank_accounts where merchant_id = 'b1000000-0000-4000-8000-000000000001') <> 0 then
    raise exception 'Merchant B read Merchant A bank account';
  end if;
  if (select count(*) from public.orders where merchant_id = 'b1000000-0000-4000-8000-000000000001') <> 0 then
    raise exception 'Merchant B read Merchant A orders';
  end if;
  update public.products set price_kobo = 1 where id = 'd1000000-0000-4000-8000-000000000001';
  if (select price_kobo from public.products where id = 'd1000000-0000-4000-8000-000000000001') = 1 then
    raise exception 'Merchant B altered Merchant A product price';
  end if;
  update public.stores set is_open = false where id = 'c1000000-0000-4000-8000-000000000001';
  begin
    perform public.set_product_availability('d1000000-0000-4000-8000-000000000001', false);
    raise exception 'Merchant B toggled Merchant A product availability';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- Merchant Staff A: can read orders & toggle sold-out via RPC; CANNOT read bank/earnings/settlements or edit product price
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000007', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.orders where merchant_id = 'b1000000-0000-4000-8000-000000000001') = 0 then
    raise exception 'Merchant staff cannot read assigned store orders';
  end if;
  if (select count(*) from public.merchant_bank_accounts where merchant_id = 'b1000000-0000-4000-8000-000000000001') <> 0 then
    raise exception 'Merchant staff read owner bank account details';
  end if;
  if (select count(*) from public.ledger_entries where idempotency_key = 'rls-phase2-entry') <> 0 then
    raise exception 'Merchant staff read merchant ledger entries (earnings)';
  end if;
  if (select count(*) from public.merchant_settlements where idempotency_key = 'rls-phase2-settlement') <> 0 then
    raise exception 'Merchant staff read merchant settlements';
  end if;
  perform public.set_product_availability('d1000000-0000-4000-8000-000000000001', false);
  perform public.set_product_availability('d1000000-0000-4000-8000-000000000001', true);
  update public.products set price_kobo = 500 where id = 'd1000000-0000-4000-8000-000000000001';
  update public.stores set is_open = false where id = 'c1000000-0000-4000-8000-000000000001';
end;
$$;

-- Merchant Owner A: verify staff changes were blocked and price update leaves order_items snapshot untouched
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$
begin
  if (select is_open from public.stores where id = 'c1000000-0000-4000-8000-000000000001') is not true then
    raise exception 'Non-owner modified Merchant A store status';
  end if;
  if (select price_kobo from public.products where id = 'd1000000-0000-4000-8000-000000000001') <> 100000 then
    raise exception 'Merchant staff altered product price directly';
  end if;
  update public.products set price_kobo = 250000 where id = 'd1000000-0000-4000-8000-000000000001';
  if (select unit_price_kobo from public.order_items where id = 'f2000000-0000-4000-8000-000000000001') <> 100000 then
    raise exception 'Product price update mutated existing order_items unit_price_kobo snapshot';
  end if;
  if (select count(*) from public.merchant_bank_accounts where merchant_id = 'b1000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Merchant owner cannot read own bank account';
  end if;
end;
$$;

-- Phase 2.2: customer access is independent from partner-role status, and
-- role/account suspensions plus self-dealing guards are database-enforced.
reset role;
insert into public.user_roles (user_id, role)
values
  ('a1000000-0000-4000-8000-000000000003', 'customer'),
  ('a1000000-0000-4000-8000-000000000007', 'customer')
on conflict (user_id, role) do nothing;

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000004', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_roles text[];
begin
  v_roles := public.current_user_usable_roles();
  if not (v_roles @> array['customer', 'rider']::text[]) then
    raise exception 'Approved rider account did not retain customer and rider roles: %', v_roles;
  end if;
  if not public.set_rider_availability(true) then
    raise exception 'Approved rider could not go online';
  end if;
end;
$$;

reset role;
insert into public.order_groups (
  id, customer_id, status, idempotency_key, delivery_address, payable_kobo,
  currency, delivery_fee_kobo, service_fee_kobo
)
values (
  'e1000000-0000-4000-8000-000000000004',
  'a1000000-0000-4000-8000-000000000004',
  'ready_for_pickup',
  'rls-rider-own-group',
  '{"city":"Ikenne","area":"Test","line1":"4 Test Road"}',
  180000, 'NGN', 80000, 0
);

insert into public.delivery_jobs (
  id, order_group_id, status, customer_delivery_pin_hash, delivery_fee_kobo
)
values (
  'f5000000-0000-4000-8000-000000000002',
  'e1000000-0000-4000-8000-000000000004',
  'pending_assignment',
  extensions.crypt('5678', extensions.gen_salt('bf')),
  80000
);

do $$
begin
  begin
    insert into public.delivery_assignments (delivery_job_id, rider_id, status)
    values (
      'f5000000-0000-4000-8000-000000000002',
      'f4000000-0000-4000-8000-000000000001',
      'offered'
    );
    raise exception 'Rider was assigned their own customer order';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000005', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select public.admin_set_role_status(
  'a1000000-0000-4000-8000-000000000004',
  'rider',
  'suspended',
  'RLS test rider suspension'
);

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000004', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
do $$
declare
  v_roles text[];
begin
  v_roles := public.current_user_usable_roles();
  if not (v_roles @> array['customer']::text[]) or v_roles @> array['rider']::text[] then
    raise exception 'Suspending rider access incorrectly changed customer access: %', v_roles;
  end if;
  if (select is_online from public.riders where user_id = auth.uid()) then
    raise exception 'Suspended rider remained online';
  end if;
  begin
    perform public.set_rider_availability(true);
    raise exception 'Suspended rider was able to go online';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;
do $$
declare
  v_order_group_id uuid;
begin
  select result.order_group_id
  into v_order_group_id
  from public.create_checkout_order(
    'a1000000-0000-4000-8000-000000000004',
    '{"label":"Home","line1":"5 Test Road","area":"Test","city":"Ikenne","instructions":""}'::jsonb,
    '[{"productId":"d1000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
    'within_3km'
  ) as result;
  if not exists (
    select 1 from public.order_groups
    where id = v_order_group_id
      and customer_id = 'a1000000-0000-4000-8000-000000000004'
  ) then
    raise exception 'Suspended rider role prevented the customer from ordering';
  end if;
end;
$$;

do $$
begin
  begin
    perform * from public.create_checkout_order(
      'a1000000-0000-4000-8000-000000000003',
      '{"label":"Home","line1":"6 Test Road","area":"Test","city":"Ikenne","instructions":""}'::jsonb,
      '[{"productId":"d1000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
      'within_3km'
    );
    raise exception 'Merchant owner placed an order at their own store';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform * from public.create_checkout_order(
      'a1000000-0000-4000-8000-000000000007',
      '{"label":"Home","line1":"7 Test Road","area":"Test","city":"Ikenne","instructions":""}'::jsonb,
      '[{"productId":"d1000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb,
      'within_3km'
    );
    raise exception 'Merchant staff placed an order at their own store';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000005', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select public.admin_set_account_status(
  'a1000000-0000-4000-8000-000000000002',
  'suspended',
  'RLS test whole-account suspension'
);
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
begin
  if cardinality(public.current_user_usable_roles()) <> 0 then
    raise exception 'Suspended account retained usable roles';
  end if;
end;
$$;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000005', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
select public.admin_set_account_status(
  'a1000000-0000-4000-8000-000000000002',
  'active',
  'RLS test account reinstatement'
);

reset role;
-- Phase 3: rider offers are private and serialized; onboarding and admin
-- dispatch checks remain database-enforced.
insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
)
values
  ('a1000000-0000-4000-8000-000000000008', 'authenticated', 'authenticated', 'rls-rider-b@example.invalid', '', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}'),
  ('a1000000-0000-4000-8000-000000000009', 'authenticated', 'authenticated', 'rls-rider-pending@example.invalid', '', now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}')
on conflict (id) do nothing;

insert into public.profiles (id, full_name, email)
values
  ('a1000000-0000-4000-8000-000000000008', 'RLS Rider B', 'rls-rider-b@example.invalid'),
  ('a1000000-0000-4000-8000-000000000009', 'RLS Pending Rider', 'rls-rider-pending@example.invalid')
on conflict (id) do update set full_name = excluded.full_name, email = excluded.email;

insert into public.user_roles (user_id, role, status)
values
  ('a1000000-0000-4000-8000-000000000008', 'rider', 'active'),
  ('a1000000-0000-4000-8000-000000000009', 'rider', 'active')
on conflict (user_id, role) do update set status = excluded.status;

do $$
declare
  v_area_id uuid;
  v_zone_id uuid;
begin
  select id into v_area_id from public.service_areas where lower(city) = 'ikenne' and is_active limit 1;
  select id into v_zone_id from public.delivery_zones where service_area_id = v_area_id and is_active limit 1;
  if v_area_id is null or v_zone_id is null then
    raise exception 'Phase 3 rider tests require an active Ikenne service area and delivery zone';
  end if;

  update public.riders
  set service_area_id = v_area_id, plate_number = 'RLS-RIDER-A'
  where user_id = 'a1000000-0000-4000-8000-000000000004';

  insert into public.riders (id, user_id, approval_status, is_online, service_area_id, plate_number)
  values
    ('f4000000-0000-4000-8000-000000000008', 'a1000000-0000-4000-8000-000000000008', 'approved', true, v_area_id, 'RLS-RIDER-B'),
    ('f4000000-0000-4000-8000-000000000009', 'a1000000-0000-4000-8000-000000000009', 'pending', false, v_area_id, 'RLS-PENDING')
  on conflict (user_id) do update
  set approval_status = excluded.approval_status,
      is_online = excluded.is_online,
      service_area_id = excluded.service_area_id,
      plate_number = excluded.plate_number;

  insert into public.order_groups (
    id, customer_id, status, idempotency_key, delivery_address, payable_kobo,
    currency, delivery_fee_kobo, service_fee_kobo
  )
  values
    ('e1000000-0000-4000-8000-000000000101', 'a1000000-0000-4000-8000-000000000001', 'paid', 'rls-phase3-race', '{"city":"Ikenne","area":"Race Test","line1":"1 Race Road"}', 180000, 'NGN', 80000, 0),
    ('e1000000-0000-4000-8000-000000000102', 'a1000000-0000-4000-8000-000000000001', 'paid', 'rls-phase3-pending', '{"city":"Ikenne","area":"Pending Test","line1":"2 Race Road"}', 180000, 'NGN', 80000, 0),
    ('e1000000-0000-4000-8000-000000000103', 'a1000000-0000-4000-8000-000000000004', 'paid', 'rls-phase3-self-order', '{"city":"Ikenne","area":"Self Test","line1":"3 Race Road"}', 180000, 'NGN', 80000, 0);

  insert into public.orders (id, order_group_id, merchant_id, store_id, status, subtotal_kobo)
  values
    ('f1000000-0000-4000-8000-000000000101', 'e1000000-0000-4000-8000-000000000101', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'ready_for_pickup', 100000),
    ('f1000000-0000-4000-8000-000000000102', 'e1000000-0000-4000-8000-000000000102', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'ready_for_pickup', 100000),
    ('f1000000-0000-4000-8000-000000000103', 'e1000000-0000-4000-8000-000000000103', 'b1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'ready_for_pickup', 100000);

  insert into public.delivery_jobs (id, order_group_id, status, delivery_zone_id, delivery_fee_kobo)
  values
    ('f5000000-0000-4000-8000-000000000101', 'e1000000-0000-4000-8000-000000000101', 'pending_assignment', v_zone_id, 80000),
    ('f5000000-0000-4000-8000-000000000102', 'e1000000-0000-4000-8000-000000000102', 'pending_assignment', v_zone_id, 80000),
    ('f5000000-0000-4000-8000-000000000103', 'e1000000-0000-4000-8000-000000000103', 'pending_assignment', v_zone_id, 80000);

  insert into public.delivery_assignments (delivery_job_id, rider_id, status)
  values ('f5000000-0000-4000-8000-000000000102', 'f4000000-0000-4000-8000-000000000009', 'offered');
end;
$$;

insert into public.rider_documents (rider_id, type, storage_path, status)
values ('f4000000-0000-4000-8000-000000000008', 'identity', 'a1000000-0000-4000-8000-000000000008/identity/rls-test.webp', 'pending');

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000005', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  perform public.admin_set_rider_status('f4000000-0000-4000-8000-000000000001', 'active', 'Phase 3 test setup');
  perform public.admin_assign_rider('f1000000-0000-4000-8000-000000000101', 'f4000000-0000-4000-8000-000000000001');
  perform public.admin_assign_rider('f1000000-0000-4000-8000-000000000101', 'f4000000-0000-4000-8000-000000000008');

  begin
    perform public.admin_assign_rider('f1000000-0000-4000-8000-000000000103', 'f4000000-0000-4000-8000-000000000001');
    raise exception 'Admin assigned a rider to their own customer order';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000004', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
do $$
declare
  v_assignment public.delivery_assignments%rowtype;
begin
  if not public.set_rider_availability(true) then
    raise exception 'Approved rider could not go online for the race fixture';
  end if;
  v_assignment := public.accept_delivery_offer('f5000000-0000-4000-8000-000000000101');
  if v_assignment.status <> 'accepted' then
    raise exception 'First rider did not win the open offer';
  end if;
  if (select count(*) from public.rider_get_earnings()) <> 0 then
    raise exception 'Rider saw earnings before a delivery completed';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000008', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.user_roles where user_id = 'a1000000-0000-4000-8000-000000000008' and role = 'rider') <> 1 then
    raise exception 'Rider cannot read their own rider role status';
  end if;
  if (select count(*) from public.user_roles where user_id = 'a1000000-0000-4000-8000-000000000009' and role = 'rider') <> 0 then
    raise exception 'Rider can read another user role status';
  end if;
  if (select count(*) from public.delivery_assignments where delivery_job_id = 'f5000000-0000-4000-8000-000000000101') <> 0 then
    raise exception 'Losing rider can see another rider''s assignment';
  end if;
  if (select count(*) from public.delivery_jobs where id = 'f5000000-0000-4000-8000-000000000101') <> 0 then
    raise exception 'Losing rider can see another rider''s job';
  end if;
  if (select count(*) from public.rider_documents where rider_id = 'f4000000-0000-4000-8000-000000000008') <> 0 then
    raise exception 'Rider can read another rider''s documents';
  end if;
  begin
    perform public.accept_delivery_offer('f5000000-0000-4000-8000-000000000101');
    raise exception 'Second rider accepted a job after another rider won';
  exception when sqlstate 'P0002' then null;
  end;
  if (select count(*) from public.rider_get_earnings()) <> 0 then
    raise exception 'Rider saw another rider''s earnings';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000009', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000009","role":"authenticated"}', true);
do $$
begin
  begin
    perform public.set_rider_availability(true);
    raise exception 'Unapproved rider went online';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.accept_delivery_offer('f5000000-0000-4000-8000-000000000102');
    raise exception 'Unapproved rider accepted an offer';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$
begin
  begin
    perform public.admin_set_rider_status('f4000000-0000-4000-8000-000000000008', 'suspended', 'Non-admin denial test');
    raise exception 'Non-admin called rider status RPC';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
begin
  if not exists (
    select 1 from public.audit_logs
    where action = 'account_role_suspended'
      and entity_id = 'a1000000-0000-4000-8000-000000000004:rider'
      and metadata ->> 'reason' = 'RLS test rider suspension'
  ) then
    raise exception 'Role suspension did not write its audit log';
  end if;
  if not exists (
    select 1 from public.audit_logs
    where action = 'account_suspended'
      and entity_id = 'a1000000-0000-4000-8000-000000000002'
      and metadata ->> 'reason' = 'RLS test whole-account suspension'
  ) then
    raise exception 'Account suspension did not write its audit log';
  end if;
end;
$$;

reset role;
rollback;

select 'RLS and payment workflow checks passed; fixture transaction rolled back.' as result;
