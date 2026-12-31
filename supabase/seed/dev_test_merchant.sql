-- DEV ONLY. NEVER RUN THIS FILE AGAINST PRODUCTION.
-- Creates or updates one non-demo, approved test merchant with three available products.
-- Edit v_email below before running this file in the DEV project SQL Editor.

BEGIN;

DO $$
DECLARE
  v_email text := 'merchant+dev@gmail.com';
  v_user_id uuid;
  v_service_area_id uuid;
  v_merchant_id uuid := '22222222-2222-4222-8222-222222222101';
  v_store_id uuid := '33333333-3333-4333-8333-333333333101';
  v_merchant_count integer;
  v_store_count integer;
BEGIN
  SELECT p.id INTO v_user_id
  FROM public.profiles AS p
  WHERE lower(p.email) = lower(btrim(v_email))
  LIMIT 1;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'No existing VigilXpress profile found for %', v_email;
  END IF;

  SELECT sa.id INTO v_service_area_id
  FROM public.service_areas AS sa
  WHERE lower(sa.city) = 'ikenne'
    AND sa.is_active
  LIMIT 1;
  IF v_service_area_id IS NULL THEN
    RAISE EXCEPTION 'No active Ikenne service area is configured';
  END IF;

  SELECT count(*) INTO v_merchant_count
  FROM public.merchants
  WHERE owner_id = v_user_id;
  IF v_merchant_count > 1 THEN
    RAISE EXCEPTION 'The configured account owns multiple merchants; use a dedicated DEV merchant account';
  ELSIF v_merchant_count = 1 THEN
    SELECT m.id INTO v_merchant_id
    FROM public.merchants AS m
    WHERE m.owner_id = v_user_id
    LIMIT 1;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.merchants
    WHERE id = v_merchant_id AND owner_id <> v_user_id
  ) THEN
    RAISE EXCEPTION 'The deterministic DEV merchant ID belongs to another account';
  END IF;

  SELECT count(*) INTO v_store_count
  FROM public.stores
  WHERE merchant_id = v_merchant_id;
  IF v_store_count > 1 THEN
    RAISE EXCEPTION 'The configured merchant owns multiple stores; use a dedicated DEV merchant account';
  ELSIF v_store_count = 1 THEN
    SELECT s.id INTO v_store_id
    FROM public.stores AS s
    WHERE s.merchant_id = v_merchant_id
    LIMIT 1;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.stores
    WHERE id = v_store_id AND merchant_id <> v_merchant_id
  ) THEN
    RAISE EXCEPTION 'The deterministic DEV store ID belongs to another merchant';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.products
    WHERE id IN (
      '55555555-5555-4555-8555-555555555101',
      '55555555-5555-4555-8555-555555555102',
      '55555555-5555-4555-8555-555555555103'
    )
      AND (store_id <> v_store_id OR merchant_id <> v_merchant_id)
  ) THEN
    RAISE EXCEPTION 'A deterministic DEV product ID belongs to another store';
  END IF;

  UPDATE public.profiles
  SET requested_role = 'merchant',
      approval_status = 'approved'
  WHERE id = v_user_id;

  INSERT INTO public.user_roles (user_id, role, status, status_reason, status_updated_at)
  VALUES (v_user_id, 'merchant', 'active', NULL, now())
  ON CONFLICT (user_id, role) DO UPDATE
  SET status = 'active',
      status_reason = NULL,
      status_updated_at = now(),
      status_updated_by = NULL;

  INSERT INTO public.merchants (
    id, owner_id, business_name, approval_status, category, town, address,
    phone, whatsapp_number, service_area_id, is_demo
  )
  SELECT
    v_merchant_id, v_user_id, 'TEST Kitchen (DEV)', 'approved', 'Food', 'Ikenne',
    '14 Awolowo Road, Ikenne-Remo, Ogun State',
    p.phone, p.phone, v_service_area_id, false
  FROM public.profiles AS p
  WHERE p.id = v_user_id
  ON CONFLICT (id) DO UPDATE
  SET business_name = EXCLUDED.business_name,
      approval_status = 'approved',
      category = EXCLUDED.category,
      town = EXCLUDED.town,
      address = EXCLUDED.address,
      phone = EXCLUDED.phone,
      whatsapp_number = EXCLUDED.whatsapp_number,
      service_area_id = EXCLUDED.service_area_id,
      is_demo = false;

  INSERT INTO public.stores (
    id, merchant_id, owner_id, slug, name, category, description, town,
    address, phone, whatsapp_number, is_open, is_approved, is_demo
  )
  SELECT
    v_store_id, v_merchant_id, v_user_id,
    'test-kitchen-dev-' || substr(v_merchant_id::text, 1, 8),
    'TEST Kitchen (DEV)', 'Food', 'DEV-only menu for Paystack test-card checkout.',
    'Ikenne', '14 Awolowo Road, Ikenne-Remo, Ogun State',
    p.phone, p.phone, false, true, false
  FROM public.profiles AS p
  WHERE p.id = v_user_id
  ON CONFLICT (id) DO UPDATE
  SET name = EXCLUDED.name,
      category = EXCLUDED.category,
      description = EXCLUDED.description,
      town = EXCLUDED.town,
      address = EXCLUDED.address,
      phone = EXCLUDED.phone,
      whatsapp_number = EXCLUDED.whatsapp_number,
      is_open = false,
      is_approved = true,
      is_demo = false;

  INSERT INTO public.categories (name, slug)
  VALUES
    ('DEV Test Mains', 'dev-test-mains'),
    ('DEV Test Sides', 'dev-test-sides'),
    ('DEV Test Drinks', 'dev-test-drinks')
  ON CONFLICT (slug) DO NOTHING;

  INSERT INTO public.products (
    id, store_id, merchant_id, category_id, name, description,
    price_kobo, is_available, is_approved, is_demo
  )
  VALUES
    (
      '55555555-5555-4555-8555-555555555101', v_store_id, v_merchant_id,
      (SELECT id FROM public.categories WHERE slug = 'dev-test-mains'),
      'TEST Jollof Rice (DEV)', 'Fresh jollof rice for a safe DEV checkout.',
      250000, true, true, false
    ),
    (
      '55555555-5555-4555-8555-555555555102', v_store_id, v_merchant_id,
      (SELECT id FROM public.categories WHERE slug = 'dev-test-sides'),
      'TEST Grilled Chicken (DEV)', 'Grilled chicken for a safe DEV checkout.',
      300000, true, true, false
    ),
    (
      '55555555-5555-4555-8555-555555555103', v_store_id, v_merchant_id,
      (SELECT id FROM public.categories WHERE slug = 'dev-test-drinks'),
      'TEST Zobo (DEV)', 'Chilled zobo for a safe DEV checkout.',
      100000, true, true, false
    )
  ON CONFLICT (id) DO UPDATE
  SET store_id = EXCLUDED.store_id,
      merchant_id = EXCLUDED.merchant_id,
      category_id = EXCLUDED.category_id,
      name = EXCLUDED.name,
      description = EXCLUDED.description,
      price_kobo = EXCLUDED.price_kobo,
      is_available = true,
      is_approved = true,
      is_demo = false;
END;
$$;

COMMIT;

SELECT 'DEV test merchant is approved with three available non-demo products.' AS result;
