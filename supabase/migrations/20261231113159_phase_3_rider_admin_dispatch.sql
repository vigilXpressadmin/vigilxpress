-- Phase 3: rider onboarding, private documents, offers, and manual dispatch.
-- Reuses the Phase 1/2 rider, delivery, application, order, and audit tables.

ALTER TABLE public.riders
  ADD COLUMN IF NOT EXISTS plate_number text,
  ADD COLUMN IF NOT EXISTS last_latitude double precision,
  ADD COLUMN IF NOT EXISTS last_longitude double precision,
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.riders'::regclass
      AND conname = 'riders_plate_number_check'
  ) THEN
    ALTER TABLE public.riders
      ADD CONSTRAINT riders_plate_number_check
      CHECK (plate_number IS NULL OR char_length(btrim(plate_number)) BETWEEN 2 AND 24);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.riders'::regclass
      AND conname = 'riders_latitude_check'
  ) THEN
    ALTER TABLE public.riders
      ADD CONSTRAINT riders_latitude_check
      CHECK (last_latitude IS NULL OR last_latitude BETWEEN -90 AND 90);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.riders'::regclass
      AND conname = 'riders_longitude_check'
  ) THEN
    ALTER TABLE public.riders
      ADD CONSTRAINT riders_longitude_check
      CHECK (last_longitude IS NULL OR last_longitude BETWEEN -180 AND 180);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.rider_bank_accounts (
  rider_id uuid PRIMARY KEY REFERENCES public.riders(id) ON DELETE CASCADE,
  bank_name text NOT NULL CHECK (char_length(btrim(bank_name)) BETWEEN 2 AND 120),
  bank_code text,
  account_number text NOT NULL CHECK (account_number ~ '^[0-9]{10}$'),
  account_name text NOT NULL CHECK (char_length(btrim(account_name)) BETWEEN 2 AND 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS set_updated ON public.rider_bank_accounts;
CREATE TRIGGER set_updated
  BEFORE UPDATE ON public.rider_bank_accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.rider_bank_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rider_bank_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.rider_bank_accounts TO authenticated;

DROP POLICY IF EXISTS rider_bank_accounts_owner_read ON public.rider_bank_accounts;
CREATE POLICY rider_bank_accounts_owner_read
  ON public.rider_bank_accounts
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.riders AS r
      WHERE r.id = rider_id AND r.user_id = (SELECT auth.uid())
    )
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'rider-documents',
  'rider-documents',
  false,
  1048576,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 1048576,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS rider_documents_self_upload ON storage.objects;
CREATE POLICY rider_documents_self_upload
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'rider-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS rider_documents_self_read ON storage.objects;
CREATE POLICY rider_documents_self_read
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'rider-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

DROP POLICY IF EXISTS rider_documents_admin_read ON storage.objects;
CREATE POLICY rider_documents_admin_read
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'rider-documents' AND public.is_admin());

GRANT SELECT (
  id, user_id, approval_status, is_online, service_area_id,
  plate_number, last_latitude, last_longitude, last_seen_at
) ON public.riders TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_rider_onboarding(
  p_full_name text,
  p_phone text,
  p_town text,
  p_plate_number text,
  p_bank_name text,
  p_bank_code text,
  p_account_number text,
  p_account_name text,
  p_documents jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_rider public.riders%rowtype;
  v_application_id uuid;
  v_service_area_id uuid;
  v_document jsonb;
  v_document_type text;
  v_storage_path text;
  v_types text[] := ARRAY[]::text[];
  v_paths text[] := ARRAY[]::text[];
  v_email text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in is required' USING ERRCODE = '28000';
  END IF;
  IF NOT private.has_active_role(v_user_id, 'customer') THEN
    RAISE EXCEPTION 'An active customer account is required to apply' USING ERRCODE = '42501';
  END IF;
  IF p_full_name IS NULL OR char_length(btrim(p_full_name)) NOT BETWEEN 2 AND 160
     OR p_phone IS NULL OR char_length(btrim(p_phone)) NOT BETWEEN 7 AND 24
     OR p_town IS NULL OR char_length(btrim(p_town)) NOT BETWEEN 2 AND 120
     OR p_plate_number IS NULL OR char_length(btrim(p_plate_number)) NOT BETWEEN 2 AND 24
     OR p_bank_name IS NULL OR char_length(btrim(p_bank_name)) NOT BETWEEN 2 AND 120
     OR p_account_number IS NULL OR p_account_number !~ '^[0-9]{10}$'
     OR p_account_name IS NULL OR char_length(btrim(p_account_name)) NOT BETWEEN 2 AND 160 THEN
    RAISE EXCEPTION 'Check your name, phone, town, plate, and bank details'
      USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_documents) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Upload your identity, licence, bike papers, and selfie'
      USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_documents) <> 4 THEN
    RAISE EXCEPTION 'Upload exactly four rider documents'
      USING ERRCODE = '22023';
  END IF;

  SELECT sa.id
  INTO v_service_area_id
  FROM public.service_areas AS sa
  WHERE lower(sa.city) = lower(btrim(p_town))
    AND sa.is_active
  LIMIT 1;
  IF v_service_area_id IS NULL THEN
    RAISE EXCEPTION 'Choose an active VigilXpress service town'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rider
  FROM public.riders AS r
  WHERE r.user_id = v_user_id
  FOR UPDATE;
  IF FOUND AND v_rider.approval_status = 'approved' THEN
    RAISE EXCEPTION 'Your rider account is already approved'
      USING ERRCODE = '22023';
  END IF;

  FOR v_document IN SELECT value FROM jsonb_array_elements(p_documents)
  LOOP
    v_document_type := v_document ->> 'type';
    v_storage_path := v_document ->> 'path';
    IF v_document_type NOT IN ('identity', 'licence', 'vehicle', 'photo')
       OR v_storage_path IS NULL
       OR split_part(v_storage_path, '/', 1) <> v_user_id::text
       OR split_part(v_storage_path, '/', 2) <> v_document_type
       OR array_length(string_to_array(v_storage_path, '/'), 1) <> 3
       OR v_document_type = ANY(v_types) THEN
      RAISE EXCEPTION 'A rider document is invalid or does not belong to this account'
        USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects AS so
      WHERE so.bucket_id = 'rider-documents'
        AND so.name = v_storage_path
    ) THEN
      RAISE EXCEPTION 'A rider document upload could not be found'
        USING ERRCODE = '22023';
    END IF;
    v_types := array_append(v_types, v_document_type);
    v_paths := array_append(v_paths, v_storage_path);
  END LOOP;

  IF NOT (
    'identity' = ANY(v_types)
    AND 'licence' = ANY(v_types)
    AND 'vehicle' = ANY(v_types)
    AND 'photo' = ANY(v_types)
  ) THEN
    RAISE EXCEPTION 'Upload your identity, licence, bike papers, and selfie'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles
  SET full_name = btrim(p_full_name),
      phone = btrim(p_phone),
      requested_role = 'rider',
      approval_status = 'pending'
  WHERE id = v_user_id;

  INSERT INTO public.riders (user_id, approval_status, is_online, service_area_id, plate_number)
  VALUES (v_user_id, 'pending', false, v_service_area_id, btrim(p_plate_number))
  ON CONFLICT (user_id) DO UPDATE
  SET approval_status = CASE
        WHEN public.riders.approval_status = 'suspended' THEN 'suspended'
        ELSE 'pending'
      END,
      is_online = false,
      service_area_id = EXCLUDED.service_area_id,
      plate_number = EXCLUDED.plate_number,
      updated_at = now()
  RETURNING * INTO v_rider;

  INSERT INTO public.rider_bank_accounts (
    rider_id, bank_name, bank_code, account_number, account_name
  )
  VALUES (
    v_rider.id, btrim(p_bank_name), nullif(btrim(coalesce(p_bank_code, '')), ''),
    p_account_number, btrim(p_account_name)
  )
  ON CONFLICT (rider_id) DO UPDATE
  SET bank_name = EXCLUDED.bank_name,
      bank_code = EXCLUDED.bank_code,
      account_number = EXCLUDED.account_number,
      account_name = EXCLUDED.account_name,
      updated_at = now();

  UPDATE public.rider_documents
  SET status = 'expired'
  WHERE rider_id = v_rider.id
    AND status = 'pending';

  FOR v_document IN SELECT value FROM jsonb_array_elements(p_documents)
  LOOP
    INSERT INTO public.rider_documents (rider_id, type, storage_path, status)
    VALUES (v_rider.id, v_document ->> 'type', v_document ->> 'path', 'pending');
  END LOOP;

  SELECT pr.email INTO v_email
  FROM public.profiles AS pr
  WHERE pr.id = v_user_id;

  SELECT pa.id INTO v_application_id
  FROM public.partner_applications AS pa
  WHERE pa.user_id = v_user_id
    AND pa.type = 'rider'
  ORDER BY pa.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_application_id IS NULL THEN
    INSERT INTO public.partner_applications (
      ref_code, type, status, full_name, phone, email, community, details,
      photo_paths, source, page_path, user_id
    )
    VALUES (
      'VX-RDR-' || translate(upper(substr(md5(gen_random_uuid()::text), 1, 6)), '01', 'AB'),
      'rider', 'pending', btrim(p_full_name), btrim(p_phone), coalesce(v_email, ''),
      btrim(p_town),
      jsonb_build_object('plate_number', btrim(p_plate_number), 'rider_id', v_rider.id),
      v_paths, 'rider_onboarding', '/rider/profile', v_user_id
    )
    RETURNING id INTO v_application_id;
  ELSE
    UPDATE public.partner_applications
    SET status = 'pending',
        full_name = btrim(p_full_name),
        phone = btrim(p_phone),
        email = coalesce(v_email, ''),
        community = btrim(p_town),
        details = jsonb_build_object('plate_number', btrim(p_plate_number), 'rider_id', v_rider.id),
        photo_paths = v_paths,
        admin_notes = NULL
    WHERE id = v_application_id;
  END IF;

  RETURN jsonb_build_object(
    'rider_id', v_rider.id,
    'application_id', v_application_id,
    'approval_status', v_rider.approval_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_rider_onboarding(
  text, text, text, text, text, text, text, text, jsonb
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_rider_onboarding(
  text, text, text, text, text, text, text, text, jsonb
) TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_rider_application_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rider_id uuid;
BEGIN
  IF NEW.type <> 'rider'
     OR OLD.status IS NOT DISTINCT FROM NEW.status
     OR NEW.status NOT IN ('approved', 'rejected') THEN
    RETURN NEW;
  END IF;

  UPDATE public.riders
  SET approval_status = NEW.status,
      is_online = false,
      updated_at = now()
  WHERE user_id = NEW.user_id
  RETURNING id INTO v_rider_id;

  IF v_rider_id IS NOT NULL THEN
    UPDATE public.rider_documents
    SET status = NEW.status
    WHERE rider_id = v_rider_id AND status = 'pending';
  END IF;

  IF NEW.status = 'approved' THEN
    INSERT INTO public.user_roles (user_id, role, status, status_reason, status_updated_at)
    VALUES (NEW.user_id, 'rider', 'active', NULL, now())
    ON CONFLICT (user_id, role) DO UPDATE
    SET status = 'active',
        status_reason = NULL,
        status_updated_at = now(),
        status_updated_by = (SELECT auth.uid());
  ELSE
    UPDATE public.user_roles
    SET status = 'suspended',
        status_reason = coalesce(nullif(btrim(NEW.admin_notes), ''), 'Rider application rejected'),
        status_updated_at = now(),
        status_updated_by = (SELECT auth.uid())
    WHERE user_id = NEW.user_id AND role = 'rider';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_rider_application_review ON public.partner_applications;
CREATE TRIGGER sync_rider_application_review
AFTER UPDATE OF status ON public.partner_applications
FOR EACH ROW EXECUTE FUNCTION public.sync_rider_application_review();

CREATE OR REPLACE FUNCTION public.is_rider_offer_visible(p_delivery_job_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.delivery_assignments AS da
    JOIN public.delivery_jobs AS dj ON dj.id = da.delivery_job_id
    JOIN public.riders AS r ON r.id = da.rider_id
    JOIN public.delivery_zones AS dz ON dz.id = dj.delivery_zone_id
    WHERE da.delivery_job_id = p_delivery_job_id
      AND r.user_id = (SELECT auth.uid())
      AND da.status = 'offered'
      AND da.offered_at > now() - interval '30 seconds'
      AND dj.status = 'pending_assignment'
      AND r.is_online
      AND r.approval_status = 'approved'
      AND dz.service_area_id = r.service_area_id
      AND private.has_active_role(r.user_id, 'rider')
  );
$$;

REVOKE ALL ON FUNCTION public.is_rider_offer_visible(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_rider_offer_visible(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rider_get_delivery_offer_summary(p_delivery_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_job public.delivery_jobs%rowtype;
  v_zone_band text;
  v_address jsonb;
  v_merchant_name text;
  v_merchant_town text;
BEGIN
  IF v_user_id IS NULL OR NOT public.is_rider_offer_visible(p_delivery_job_id) THEN
    RAISE EXCEPTION 'This delivery offer is unavailable' USING ERRCODE = '42501';
  END IF;

  SELECT dj.* INTO v_job
  FROM public.delivery_jobs AS dj
  WHERE dj.id = p_delivery_job_id;
  SELECT dz.distance_band INTO v_zone_band
  FROM public.delivery_zones AS dz
  WHERE dz.id = v_job.delivery_zone_id;
  SELECT og.delivery_address INTO v_address
  FROM public.order_groups AS og
  WHERE og.id = v_job.order_group_id;
  SELECT m.business_name, m.town INTO v_merchant_name, v_merchant_town
  FROM public.orders AS o
  JOIN public.merchants AS m ON m.id = o.merchant_id
  WHERE o.order_group_id = v_job.order_group_id
  ORDER BY o.created_at
  LIMIT 1;

  RETURN jsonb_build_object(
    'feeKobo', v_job.delivery_fee_kobo,
    'distance', coalesce(v_zone_band, 'Distance not listed'),
    'pickupName', coalesce(v_merchant_name, 'Merchant'),
    'pickupArea', coalesce(v_merchant_town, 'Pickup area not listed'),
    'dropoffArea', coalesce(
      nullif(concat_ws(', ', nullif(v_address ->> 'area', ''), nullif(v_address ->> 'city', '')), ''),
      'Delivery area not listed'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rider_get_delivery_offer_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rider_get_delivery_offer_summary(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rider_get_delivery_contacts(p_delivery_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_group_id uuid;
  v_customer_id uuid;
  v_customer jsonb;
  v_merchants jsonb;
BEGIN
  SELECT dj.order_group_id, og.customer_id
  INTO v_group_id, v_customer_id
  FROM public.delivery_jobs AS dj
  JOIN public.order_groups AS og ON og.id = dj.order_group_id
  WHERE dj.id = p_delivery_job_id
    AND dj.status IN ('assigned', 'picked_up', 'in_transit')
    AND EXISTS (
      SELECT 1
      FROM public.delivery_assignments AS da
      JOIN public.riders AS r ON r.id = da.rider_id
      WHERE da.delivery_job_id = dj.id
        AND da.status = 'accepted'
        AND r.user_id = v_user_id
    );
  IF v_group_id IS NULL THEN
    RAISE EXCEPTION 'Only the assigned rider can view delivery contacts'
      USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object('name', p.full_name, 'phone', p.phone)
  INTO v_customer
  FROM public.profiles AS p
  WHERE p.id = v_customer_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'name', m.business_name,
    'phone', m.phone,
    'whatsapp', m.whatsapp_number
  ) ORDER BY o.created_at), '[]'::jsonb)
  INTO v_merchants
  FROM public.orders AS o
  JOIN public.merchants AS m ON m.id = o.merchant_id
  WHERE o.order_group_id = v_group_id;

  RETURN jsonb_build_object('customer', coalesce(v_customer, '{}'::jsonb), 'merchants', v_merchants);
END;
$$;

REVOKE ALL ON FUNCTION public.rider_get_delivery_contacts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rider_get_delivery_contacts(uuid) TO authenticated;

DROP POLICY IF EXISTS accounts_user_roles_own_rider_select ON public.user_roles;
CREATE POLICY accounts_user_roles_own_rider_select
  ON public.user_roles
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()) AND role = 'rider');

DROP POLICY IF EXISTS delivery_jobs_participant_read ON public.delivery_jobs;
CREATE POLICY delivery_jobs_participant_read
  ON public.delivery_jobs
  FOR SELECT
  TO authenticated
  USING (public.is_delivery_participant(id) OR public.is_rider_offer_visible(id));

DROP POLICY IF EXISTS delivery_stops_participant_read ON public.delivery_stops;
CREATE POLICY delivery_stops_participant_read
  ON public.delivery_stops
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_delivery_participant(delivery_job_id)
      AND NOT public.is_rider_offer_visible(delivery_job_id)
    )
  );

DROP POLICY IF EXISTS delivery_assignments_participant_read ON public.delivery_assignments;
CREATE POLICY delivery_assignments_participant_read
  ON public.delivery_assignments
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR (
      rider_id IN (
        SELECT r.id FROM public.riders AS r
        WHERE r.user_id = (SELECT auth.uid())
      )
      AND (
        status = 'accepted'
        OR (status = 'offered' AND public.is_rider_offer_visible(delivery_job_id))
      )
    )
  );

DROP POLICY IF EXISTS order_groups_rider_read ON public.order_groups;
CREATE POLICY order_groups_rider_read
  ON public.order_groups
  FOR SELECT
  TO authenticated
  USING (public.is_order_group_rider(id));

CREATE OR REPLACE FUNCTION public.admin_assign_rider(
  p_order_id uuid,
  p_rider_id uuid
)
RETURNS public.delivery_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rider public.riders%rowtype;
  v_job public.delivery_jobs%rowtype;
  v_order public.orders%rowtype;
  v_assignment public.delivery_assignments%rowtype;
  v_order_group_id uuid;
  v_customer_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access is required' USING ERRCODE = '42501';
  END IF;
  IF p_order_id IS NULL OR p_rider_id IS NULL THEN
    RAISE EXCEPTION 'Choose an order and rider' USING ERRCODE = '22023';
  END IF;

  SELECT o.order_group_id INTO v_order_group_id
  FROM public.orders AS o
  WHERE o.id = p_order_id;
  IF v_order_group_id IS NULL THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_rider
  FROM public.riders AS r
  WHERE r.id = p_rider_id
  FOR UPDATE;
  IF NOT FOUND
     OR v_rider.approval_status <> 'approved'
     OR NOT v_rider.is_online
     OR NOT private.has_active_role(v_rider.user_id, 'rider') THEN
    RAISE EXCEPTION 'Choose an approved online rider' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_job
  FROM public.delivery_jobs AS dj
  WHERE dj.order_group_id = v_order_group_id
    AND dj.status = 'pending_assignment'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This order has no open delivery job' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_order
  FROM public.orders AS o
  WHERE o.id = p_order_id AND o.order_group_id = v_job.order_group_id
  FOR UPDATE;
  IF NOT FOUND OR v_order.status <> 'ready_for_pickup' THEN
    RAISE EXCEPTION 'Only orders ready for pickup can be dispatched' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.orders AS o
    WHERE o.order_group_id = v_job.order_group_id
      AND o.status NOT IN ('ready_for_pickup', 'cancelled', 'refund_pending', 'refunded')
  ) THEN
    RAISE EXCEPTION 'All active orders in this delivery must be ready for pickup'
      USING ERRCODE = '42501';
  END IF;
  SELECT g.customer_id INTO v_customer_id
  FROM public.order_groups AS g
  WHERE g.id = v_job.order_group_id;
  IF v_customer_id = v_rider.user_id THEN
    RAISE EXCEPTION 'A rider cannot be assigned their own customer order'
      USING ERRCODE = '42501';
  END IF;
  IF v_job.delivery_zone_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.delivery_zones AS dz
    WHERE dz.id = v_job.delivery_zone_id
      AND dz.service_area_id = v_rider.service_area_id
  ) THEN
    RAISE EXCEPTION 'Choose an online rider in this order’s delivery zone'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_assignment
  FROM public.delivery_assignments AS da
  WHERE da.delivery_job_id = v_job.id
    AND da.rider_id = v_rider.id
    AND (
      da.status = 'accepted'
      OR (da.status = 'offered' AND da.offered_at > now() - interval '30 seconds')
    )
  ORDER BY da.offered_at DESC
  LIMIT 1
  FOR UPDATE;
  IF FOUND THEN
    RETURN v_assignment;
  END IF;

  SELECT * INTO v_assignment
  FROM public.delivery_assignments AS da
  WHERE da.delivery_job_id = v_job.id
    AND da.rider_id = v_rider.id
  ORDER BY da.offered_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.delivery_assignments
    SET status = 'offered', offered_at = now(), responded_at = NULL
    WHERE id = v_assignment.id
    RETURNING * INTO v_assignment;
  ELSE
    INSERT INTO public.delivery_assignments (delivery_job_id, rider_id, status)
    VALUES (v_job.id, v_rider.id, 'offered')
    RETURNING * INTO v_assignment;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, metadata)
  VALUES (
    (SELECT auth.uid()),
    'admin_rider_offer_created',
    'delivery_job',
    v_job.id::text,
    jsonb_build_object('order_id', p_order_id, 'rider_id', v_rider.id)
  );
  RETURN v_assignment;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_rider(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_rider(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_rider_status(
  p_rider_id uuid,
  p_status text,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rider public.riders%rowtype;
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access is required' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('active', 'suspended') OR char_length(v_reason) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Choose active or suspended and provide a reason'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_rider
  FROM public.riders AS r
  WHERE r.id = p_rider_id
  FOR UPDATE;
  IF NOT FOUND OR v_rider.approval_status NOT IN ('approved', 'suspended') THEN
    RAISE EXCEPTION 'Only an approved rider can be suspended or reinstated'
      USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.riders
  SET approval_status = CASE WHEN v_status = 'suspended' THEN 'suspended' ELSE 'approved' END,
      is_online = false,
      updated_at = now()
  WHERE id = p_rider_id;

  UPDATE public.user_roles
  SET status = v_status,
      status_reason = v_reason,
      status_updated_at = now(),
      status_updated_by = (SELECT auth.uid())
  WHERE user_id = v_rider.user_id AND role = 'rider';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The rider role record is missing' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, metadata)
  VALUES (
    (SELECT auth.uid()),
    CASE WHEN v_status = 'suspended' THEN 'rider_suspended' ELSE 'rider_reinstated' END,
    'rider',
    p_rider_id::text,
    jsonb_build_object('reason', v_reason)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_rider_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_rider_status(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.decline_delivery_offer(p_delivery_job_id uuid)
RETURNS public.delivery_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_rider public.riders%rowtype;
  v_job public.delivery_jobs%rowtype;
  v_assignment public.delivery_assignments%rowtype;
BEGIN
  SELECT * INTO v_rider
  FROM public.riders AS r
  WHERE r.user_id = v_user_id
  FOR UPDATE;
  IF NOT FOUND
     OR v_rider.approval_status <> 'approved'
     OR NOT private.has_active_role(v_user_id, 'rider') THEN
    RAISE EXCEPTION 'An approved rider account is required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_job
  FROM public.delivery_jobs AS dj
  WHERE dj.id = p_delivery_job_id AND dj.status = 'pending_assignment'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This delivery offer is no longer available' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.delivery_assignments AS da
  SET status = 'rejected', responded_at = now()
  WHERE da.delivery_job_id = v_job.id
    AND da.rider_id = v_rider.id
    AND da.status = 'offered'
  RETURNING * INTO v_assignment;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You have no open offer for this delivery' USING ERRCODE = '42501';
  END IF;
  RETURN v_assignment;
END;
$$;

REVOKE ALL ON FUNCTION public.decline_delivery_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_delivery_offer(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.rider_get_earnings()
RETURNS TABLE (
  id uuid,
  order_id uuid,
  amount_kobo integer,
  currency text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in is required' USING ERRCODE = '28000';
  END IF;

  RETURN QUERY
  SELECT le.id, le.order_id, le.amount_kobo, le.currency, le.created_at
  FROM public.ledger_entries AS le
  JOIN public.ledger_accounts AS la ON la.id = le.account_id
  JOIN public.riders AS r ON r.id = la.owner_id
  WHERE la.owner_type = 'rider'
    AND r.user_id = v_user_id
    AND le.entry_type = 'rider_delivery'
    AND le.direction = 'credit'
  ORDER BY le.created_at DESC
  LIMIT 500;
END;
$$;

REVOKE ALL ON FUNCTION public.rider_get_earnings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rider_get_earnings() TO authenticated;

CREATE OR REPLACE FUNCTION public.accept_delivery_offer(p_delivery_job_id uuid)
RETURNS public.delivery_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_rider public.riders%rowtype;
  v_job public.delivery_jobs%rowtype;
  v_offer public.delivery_assignments%rowtype;
  v_order public.orders%rowtype;
BEGIN
  SELECT * INTO v_rider
  FROM public.riders AS r
  WHERE r.user_id = v_user_id
    AND r.approval_status = 'approved'
    AND r.is_online
  FOR UPDATE;
  IF NOT FOUND OR NOT private.has_active_role(v_user_id, 'rider') THEN
    RAISE EXCEPTION 'An approved online rider account is required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_job
  FROM public.delivery_jobs AS dj
  WHERE dj.id = p_delivery_job_id AND dj.status = 'pending_assignment'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery offer is no longer available' USING ERRCODE = 'P0002';
  END IF;
  IF v_job.delivery_zone_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.delivery_zones AS dz
    WHERE dz.id = v_job.delivery_zone_id
      AND dz.service_area_id = v_rider.service_area_id
  ) THEN
    RAISE EXCEPTION 'Delivery offer is outside the rider service area' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.order_groups AS og
    WHERE og.id = v_job.order_group_id
      AND og.customer_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'A rider cannot accept their own customer order'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.orders AS o
    WHERE o.order_group_id = v_job.order_group_id
      AND o.status = 'ready_for_pickup'
  ) THEN
    RAISE EXCEPTION 'Delivery offer has no ready orders';
  END IF;

  SELECT * INTO v_offer
  FROM public.delivery_assignments AS da
  WHERE da.delivery_job_id = v_job.id
    AND da.rider_id = v_rider.id
    AND da.status = 'offered'
    AND da.offered_at > now() - interval '30 seconds'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This delivery offer has expired or is no longer available'
      USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.delivery_assignments
  SET status = CASE WHEN id = v_offer.id THEN 'accepted' ELSE 'cancelled' END,
      responded_at = now()
  WHERE delivery_job_id = v_job.id AND status = 'offered';
  UPDATE public.delivery_jobs
  SET status = 'assigned', updated_at = now()
  WHERE id = v_job.id;

  PERFORM pg_catalog.set_config('vigilxpress.allow_order_status_change', 'yes', true);
  FOR v_order IN
    SELECT * FROM public.orders
    WHERE order_group_id = v_job.order_group_id AND status = 'ready_for_pickup'
    FOR UPDATE
  LOOP
    UPDATE public.orders
    SET status = 'rider_assigned', updated_at = now()
    WHERE id = v_order.id;
    INSERT INTO public.order_events (
      order_id, order_group_id, from_status, to_status, actor_id, metadata
    )
    VALUES (
      v_order.id, v_job.order_group_id, 'ready_for_pickup', 'rider_assigned',
      v_user_id, jsonb_build_object('delivery_job_id', v_job.id, 'rider_id', v_rider.id)
    );
  END LOOP;

  SELECT * INTO v_offer
  FROM public.delivery_assignments
  WHERE id = v_offer.id;
  RETURN v_offer;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_delivery_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_delivery_offer(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_rider_location(
  p_latitude double precision,
  p_longitude double precision
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_last_seen timestamptz;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in is required' USING ERRCODE = '28000';
  END IF;
  IF p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
     OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Choose a valid location' USING ERRCODE = '22023';
  END IF;

  UPDATE public.riders AS r
  SET last_latitude = p_latitude,
      last_longitude = p_longitude,
      last_seen_at = now(),
      updated_at = now()
  WHERE r.user_id = v_user_id
    AND r.approval_status = 'approved'
    AND r.is_online
    AND private.has_active_role(v_user_id, 'rider')
    AND (r.last_seen_at IS NULL OR r.last_seen_at <= now() - interval '10 seconds')
    AND EXISTS (
      SELECT 1
      FROM public.delivery_assignments AS da
      JOIN public.delivery_jobs AS dj ON dj.id = da.delivery_job_id
      WHERE da.rider_id = r.id
        AND da.status = 'accepted'
        AND dj.status IN ('assigned', 'picked_up', 'in_transit')
    )
  RETURNING r.last_seen_at INTO v_last_seen;

  RETURN v_last_seen;
END;
$$;

REVOKE ALL ON FUNCTION public.update_rider_location(double precision, double precision)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_rider_location(double precision, double precision)
  TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'delivery_jobs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.delivery_jobs;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'delivery_assignments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.delivery_assignments;
  END IF;
END;
$$;