-- ============================================================================
-- DEV ONLY SEED — NEVER RUN THIS AGAINST PRODUCTION!
-- Creates one approved demo merchant in Ikenne with 8 products in 3 categories,
-- opening hours, bank account placeholder, ledger account, and a test login user
-- (plus an optional merchant_staff test user for verifying staff permissions).
-- Every domain row created here is marked is_demo = true.
--
-- DEV LOGIN CREDENTIALS:
--   Merchant Owner:
--     Email:    ikenne.merchant@demo.vigilxpress.local
--     Password: DemoMerchant!2026
--
--   Merchant Staff (for testing restricted staff permissions):
--     Email:    ikenne.staff@demo.vigilxpress.local
--     Password: DemoStaff!2026
--
-- How to run (DEV Supabase SQL Editor or psql):
--   supabase db execute --file supabase/seed/dev_merchant.sql
-- ============================================================================

begin;

-- Deterministic DEV UUIDs so re-running the script is safe and idempotent.
-- Owner user:    11111111-1111-4111-8111-111111111001
-- Staff user:    11111111-1111-4111-8111-111111111002
-- Merchant:      22222222-2222-4222-8222-222222222001
-- Store:         33333333-3333-4333-8333-333333333001

-- 1) Auth users (owner + staff) with confirmed email
insert into auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at,
  confirmation_token,
  recovery_token,
  email_change_token_new,
  email_change
)
values
  (
    '11111111-1111-4111-8111-111111111001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'ikenne.merchant@demo.vigilxpress.local',
    extensions.crypt('DemoMerchant!2026', extensions.gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Bola Adeyemi (Demo Owner)","phone":"+2348000000101"}'::jsonb,
    now(),
    now(),
    '',
    '',
    '',
    ''
  ),
  (
    '11111111-1111-4111-8111-111111111002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'ikenne.staff@demo.vigilxpress.local',
    extensions.crypt('DemoStaff!2026', extensions.gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"full_name":"Tunde Okafor (Demo Staff)","phone":"+2348000000102"}'::jsonb,
    now(),
    now(),
    '',
    '',
    '',
    ''
  )
on conflict (id) do update
set email = excluded.email,
    encrypted_password = excluded.encrypted_password,
    email_confirmed_at = coalesce(auth.users.email_confirmed_at, now()),
    updated_at = now();

insert into auth.identities (
  id,
  user_id,
  identity_data,
  provider,
  provider_id,
  last_sign_in_at,
  created_at,
  updated_at
)
values
  (
    '11111111-1111-4111-8111-111111111011',
    '11111111-1111-4111-8111-111111111001',
    '{"sub":"11111111-1111-4111-8111-111111111001","email":"ikenne.merchant@demo.vigilxpress.local"}'::jsonb,
    'email',
    'ikenne.merchant@demo.vigilxpress.local',
    now(),
    now(),
    now()
  ),
  (
    '11111111-1111-4111-8111-111111111012',
    '11111111-1111-4111-8111-111111111002',
    '{"sub":"11111111-1111-4111-8111-111111111002","email":"ikenne.staff@demo.vigilxpress.local"}'::jsonb,
    'email',
    'ikenne.staff@demo.vigilxpress.local',
    now(),
    now(),
    now()
  )
on conflict (id) do nothing;

-- 2) Profiles & Roles
insert into public.profiles (id, full_name, email, phone, requested_role, approval_status)
values
  (
    '11111111-1111-4111-8111-111111111001',
    'Bola Adeyemi (Demo Owner)',
    'ikenne.merchant@demo.vigilxpress.local',
    '+2348000000101',
    'merchant',
    'approved'
  ),
  (
    '11111111-1111-4111-8111-111111111002',
    'Tunde Okafor (Demo Staff)',
    'ikenne.staff@demo.vigilxpress.local',
    '+2348000000102',
    'merchant',
    'approved'
  )
on conflict (id) do update
set full_name = excluded.full_name,
    email = excluded.email,
    phone = excluded.phone,
    requested_role = excluded.requested_role,
    approval_status = excluded.approval_status;

insert into public.user_roles (user_id, role)
values
  ('11111111-1111-4111-8111-111111111001', 'merchant'),
  ('11111111-1111-4111-8111-111111111002', 'merchant_staff')
on conflict (user_id, role) do nothing;

-- 3) Approved Demo Merchant & Store in Ikenne
insert into public.merchants (
  id, owner_id, business_name, approval_status, category, town,
  address, phone, whatsapp_number, service_area_id, is_demo
)
values (
  '22222222-2222-4222-8222-222222222001',
  '11111111-1111-4111-8111-111111111001',
  'Ikenne Grill & Kitchen (Demo)',
  'approved',
  'Food',
  'Ikenne',
  '14 Awolowo Road, Ikenne-Remo, Ogun State',
  '+2348000000101',
  '+2348000000101',
  (select id from public.service_areas where lower(city) = 'ikenne' limit 1),
  true
)
on conflict (id) do update
set approval_status = 'approved',
    is_demo = true,
    town = 'Ikenne';

insert into public.merchant_staff_memberships (user_id, merchant_id, status)
values (
  '11111111-1111-4111-8111-111111111002',
  '22222222-2222-4222-8222-222222222001',
  'active'
)
on conflict (user_id, merchant_id) do update set status = 'active';

insert into public.stores (
  id, merchant_id, owner_id, slug, name, category, description,
  town, address, phone, whatsapp_number, is_open, is_approved,
  busy_mode, busy_extra_minutes, default_prep_minutes, is_demo
)
values (
  '33333333-3333-4333-8333-333333333001',
  '22222222-2222-4222-8222-222222222001',
  '11111111-1111-4111-8111-111111111001',
  'ikenne-grill-kitchen-demo',
  'Ikenne Grill & Kitchen (Demo)',
  'Food',
  'Freshly cooked rice dishes, smoky grilled meats, and chilled drinks across Ikenne.',
  'Ikenne',
  '14 Awolowo Road, Ikenne-Remo, Ogun State',
  '+2348000000101',
  '+2348000000101',
  true,
  true,
  false,
  15,
  20,
  true
)
on conflict (id) do update
set is_approved = true,
    is_open = true,
    is_demo = true;

-- 4) Opening hours (Mon-Sat 08:00-21:00, Sun 12:00-20:00)
insert into public.merchant_hours (merchant_id, day_of_week, opens_at, closes_at, is_closed, is_demo)
values
  ('22222222-2222-4222-8222-222222222001', 0, '12:00', '20:00', false, true),
  ('22222222-2222-4222-8222-222222222001', 1, '08:00', '21:00', false, true),
  ('22222222-2222-4222-8222-222222222001', 2, '08:00', '21:00', false, true),
  ('22222222-2222-4222-8222-222222222001', 3, '08:00', '21:00', false, true),
  ('22222222-2222-4222-8222-222222222001', 4, '08:00', '21:00', false, true),
  ('22222222-2222-4222-8222-222222222001', 5, '08:00', '21:00', false, true),
  ('22222222-2222-4222-8222-222222222001', 6, '08:00', '21:00', false, true)
on conflict (merchant_id, day_of_week) do update
set opens_at = excluded.opens_at,
    closes_at = excluded.closes_at,
    is_closed = excluded.is_closed,
    is_demo = true;

-- 5) Owner-only bank account placeholder (DEV test data)
insert into public.merchant_bank_accounts (merchant_id, bank_name, bank_code, account_number, account_name)
values (
  '22222222-2222-4222-8222-222222222001',
  'Guaranty Trust Bank (Demo)',
  '058',
  '0123456789',
  'Ikenne Grill & Kitchen Demo'
)
on conflict (merchant_id) do update
set bank_name = excluded.bank_name,
    account_number = excluded.account_number,
    account_name = excluded.account_name;

-- 6) 3 Categories for the menu
insert into public.categories (id, name, slug)
values
  ('44444444-4444-4444-8444-444444444001', 'Rice & Mains', 'rice-mains'),
  ('44444444-4444-4444-8444-444444444002', 'Grills & Sides', 'grills-sides'),
  ('44444444-4444-4444-8444-444444444003', 'Drinks', 'drinks')
on conflict (slug) do nothing;

-- 7) 8 Demo Products across the 3 categories (all marked is_demo = true)
insert into public.products (
  id, store_id, merchant_id, category_id, name, description,
  price_kobo, is_available, is_approved, is_demo
)
values
  (
    '55555555-5555-4555-8555-555555555001',
    '33333333-3333-4333-8333-333333333001',
    '22222222-2222-4222-8222-222222222001',
    (select id from public.categories where slug = 'rice-mains' limit 1),
    'Party Jollof Rice & Chicken',
    'Smoky firewood jollof served with grilled chicken quarter and coleslaw.',
    350000, true, true, true
  ),
  (
    '55555555-5555-4555-8555-555555555002',
    '33333333-3333-4333-8333-333333333001',
    '22222222-2222-4222-8222-222222222001',
    (select id from public.categories where slug = 'rice-mains' limit 1),
    'Fried Rice & Turkey',
    'Rich vegetable fried rice paired with peppered fried turkey.',
    420000, true, true, true
  ),
  (
    '55555555-5555-4555-8555-555555555003',
    '33333333-3333-4333-8333-333333333001',
    '22222222-2222-4222-8222-222222222001',
    (select id from public.categories where slug = 'rice-mains' limit 1),
    'Ofada Rice & Ayamase',
    'Local Ikenne ofada rice with spicy green pepper stew and assorted beef.',
    450000, true, true, true
  ),
  (
    '55555555-5555-4555-8555-555555555004',
    '33333333-3333-4333-8333-333333333001',
    '22222222-2222-4222-8222-222222222001',
    (select id from public.categories where slug = 'grills-sides' limit 1),
    'Beef Suya Plate',
    'Charcoal-grilled spiced beef strips with red onions and cabbage.',
    300000, true, true, true
  ),
  (
    '55555555-5555-4555-8555-555555555005',
    '33333333-3333-4333-8333-333333333001',
    '22222222-2222-4222-8222-222222222001',
    (select id from public.categories where slug = 'grills-sides' limit 1),
    'Sweet Fried Plantain (Dodo)',
    'Golden crispy ripe plantain slices — generous side portion.',
    100000, true, true, true
  ),
  (
    '55555555-5555-4555-8555-555555555006',
    '33333333-3333-4333-8333-333333333001',
    '22222222-2222-4222-8222-222222222001',
    (select id from public.categories where slug = 'grills-sides' limit 1),
    'Peppered Asun',
    'Spicy grilled goat meat tossed in habanero and bell peppers.',
    380000, true, true, true
  ),
  (
    '55555555-5555-4555-8555-555555555007',
    '33333333-3333-4333-8333-333333333001',
    '22222222-2222-4222-8222-222222222001',
    (select id from public.categories where slug = 'drinks' limit 1),
    'Chilled Zobo (50cl)',
    'House-brewed hibiscus drink spiced with ginger and pineapple.',
    70000, true, true, true
  ),
  (
    '55555555-5555-4555-8555-555555555008',
    '33333333-3333-4333-8333-333333333001',
    '22222222-2222-4222-8222-222222222001',
    (select id from public.categories where slug = 'drinks' limit 1),
    'Bottled Water (75cl)',
    'Cold refreshing still table water.',
    40000, true, true, true
  )
on conflict (id) do update
set is_demo = true,
    is_approved = true,
    is_available = excluded.is_available;

-- 8) Ledger account for demo merchant
insert into public.ledger_accounts (owner_type, owner_id, currency)
values ('merchant', '22222222-2222-4222-8222-222222222001', 'NGN')
on conflict (owner_type, owner_id) do nothing;

commit;

select
  'DEV merchant seed ready' as status,
  'ikenne.merchant@demo.vigilxpress.local' as owner_email,
  'ikenne.staff@demo.vigilxpress.local' as staff_email;
