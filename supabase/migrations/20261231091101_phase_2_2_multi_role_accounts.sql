-- Phase 2.2: customer-first multi-role accounts, active role enforcement,
-- database fraud guards, and auditable admin suspension controls.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS account_status_reason text,
  ADD COLUMN IF NOT EXISTS account_status_updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS account_status_updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.user_roles
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS status_reason text,
  ADD COLUMN IF NOT EXISTS status_updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS status_updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_account_status_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_account_status_check
      CHECK (account_status IN ('active', 'suspended'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.user_roles'::regclass
      AND conname = 'user_roles_status_check'
  ) THEN
    ALTER TABLE public.user_roles
      ADD CONSTRAINT user_roles_status_check
      CHECK (status IN ('active', 'suspended'));
  END IF;
END;
$$;

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.is_account_active(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = p_user_id
      AND p.account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION private.has_active_role(p_user_id uuid, p_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.is_account_active(p_user_id)
    AND EXISTS (
      SELECT 1
      FROM public.user_roles AS ur
      WHERE ur.user_id = p_user_id
        AND ur.role = p_role
        AND ur.status = 'active'
    );
$$;

REVOKE ALL ON FUNCTION private.is_account_active(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.has_active_role(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.has_active_role((SELECT auth.uid()), 'admin')
    OR private.has_active_role((SELECT auth.uid()), 'super_admin');
$$;

CREATE OR REPLACE FUNCTION public.is_merchant_owner(merchant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_admin()
    OR (
      private.has_active_role((SELECT auth.uid()), 'merchant')
      AND EXISTS (
        SELECT 1
        FROM public.merchants AS m
        WHERE m.id = $1
          AND m.owner_id = (SELECT auth.uid())
          AND m.approval_status = 'approved'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_merchant_member(merchant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_merchant_owner($1)
    OR (
      private.has_active_role((SELECT auth.uid()), 'merchant_staff')
      AND EXISTS (
        SELECT 1
        FROM public.merchant_staff_memberships AS ms
        JOIN public.merchants AS m ON m.id = ms.merchant_id
        WHERE ms.merchant_id = $1
          AND ms.user_id = (SELECT auth.uid())
          AND ms.status = 'active'
          AND m.approval_status = 'approved'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_rider_user(rider_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.has_active_role((SELECT auth.uid()), 'rider')
    AND EXISTS (
      SELECT 1
      FROM public.riders AS r
      WHERE r.id = $1
        AND r.user_id = (SELECT auth.uid())
        AND r.approval_status = 'approved'
    );
$$;

CREATE OR REPLACE FUNCTION public.is_order_group_customer(group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.has_active_role((SELECT auth.uid()), 'customer')
    AND EXISTS (
      SELECT 1
      FROM public.order_groups AS g
      WHERE g.id = $1
        AND g.customer_id = (SELECT auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION public.is_order_group_rider(group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.has_active_role((SELECT auth.uid()), 'rider')
    AND EXISTS (
      SELECT 1
      FROM public.delivery_jobs AS dj
      JOIN public.delivery_assignments AS da ON da.delivery_job_id = dj.id
      JOIN public.riders AS r ON r.id = da.rider_id
      WHERE dj.order_group_id = $1
        AND r.user_id = (SELECT auth.uid())
        AND r.approval_status = 'approved'
        AND da.status = 'accepted'
    );
$$;

CREATE OR REPLACE FUNCTION public.current_user_usable_roles()
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    array_agg(DISTINCT CASE ur.role WHEN 'super_admin' THEN 'admin' ELSE ur.role END),
    ARRAY[]::text[]
  )
  FROM public.user_roles AS ur
  WHERE ur.user_id = (SELECT auth.uid())
    AND ur.status = 'active'
    AND private.is_account_active((SELECT auth.uid()))
    AND CASE ur.role
      WHEN 'rider' THEN EXISTS (
        SELECT 1 FROM public.riders AS r
        WHERE r.user_id = ur.user_id
          AND r.approval_status = 'approved'
      )
      WHEN 'merchant' THEN EXISTS (
        SELECT 1 FROM public.merchants AS m
        WHERE m.owner_id = ur.user_id
          AND m.approval_status = 'approved'
      )
      WHEN 'merchant_staff' THEN EXISTS (
        SELECT 1
        FROM public.merchant_staff_memberships AS ms
        JOIN public.merchants AS m ON m.id = ms.merchant_id
        WHERE ms.user_id = ur.user_id
          AND ms.status = 'active'
          AND m.approval_status = 'approved'
      )
      ELSE ur.role IN ('customer', 'support', 'admin', 'super_admin')
    END;
$$;

REVOKE ALL ON FUNCTION public.current_user_usable_roles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_usable_roles() TO authenticated;

DROP POLICY IF EXISTS addresses_all_own ON public.customer_addresses;
CREATE POLICY addresses_all_own
  ON public.customer_addresses
  FOR ALL
  TO authenticated
  USING (
    (customer_id = (SELECT auth.uid())
      AND private.has_active_role((SELECT auth.uid()), 'customer'))
    OR public.is_admin()
  )
  WITH CHECK (
    (customer_id = (SELECT auth.uid())
      AND private.has_active_role((SELECT auth.uid()), 'customer'))
    OR public.is_admin()
  );

DROP POLICY IF EXISTS support_customer_insert ON public.support_tickets;
CREATE POLICY support_customer_insert
  ON public.support_tickets
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (customer_id = (SELECT auth.uid())
      AND private.has_active_role((SELECT auth.uid()), 'customer'))
    OR public.is_admin()
  );

DROP POLICY IF EXISTS push_devices_owner_manage ON public.push_devices;
CREATE POLICY push_devices_owner_manage
  ON public.push_devices
  FOR ALL
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND private.has_active_role((SELECT auth.uid()), role)
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND private.has_active_role((SELECT auth.uid()), role)
  );

DROP POLICY IF EXISTS merchant_staff_memberships_participant_read ON public.merchant_staff_memberships;
CREATE POLICY merchant_staff_memberships_participant_read
  ON public.merchant_staff_memberships
  FOR SELECT
  TO authenticated
  USING (
    (user_id = (SELECT auth.uid())
      AND private.has_active_role((SELECT auth.uid()), 'merchant_staff'))
    OR public.is_merchant_owner(merchant_id)
  );

-- Every Auth user, including legacy accounts, must retain a customer role.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'name'), ''),
      ''
    ),
    NEW.email,
    COALESCE(
      NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'phone'), ''),
      NULLIF(BTRIM(NEW.phone), '')
    ),
    COALESCE(
      NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'avatar_url'), ''),
      NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'picture'), '')
    )
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'customer')
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

INSERT INTO public.profiles (id, full_name, email)
SELECT
  u.id,
  COALESCE(
    NULLIF(BTRIM(u.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(BTRIM(u.raw_user_meta_data ->> 'name'), ''),
    ''
  ),
  u.email
FROM auth.users AS u
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role)
SELECT p.id, 'customer'
FROM public.profiles AS p
ON CONFLICT (user_id, role) DO NOTHING;

CREATE OR REPLACE FUNCTION public.guard_customer_order_group()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_active_role(NEW.customer_id, 'customer') THEN
    RAISE EXCEPTION 'An active customer account is required to place an order'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS order_groups_customer_role_guard ON public.order_groups;
CREATE TRIGGER order_groups_customer_role_guard
BEFORE INSERT OR UPDATE OF customer_id ON public.order_groups
FOR EACH ROW EXECUTE FUNCTION public.guard_customer_order_group();

CREATE OR REPLACE FUNCTION public.guard_merchant_self_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_customer_id uuid;
BEGIN
  SELECT g.customer_id
  INTO v_customer_id
  FROM public.order_groups AS g
  WHERE g.id = NEW.order_group_id;

  IF v_customer_id IS NULL THEN
    RAISE EXCEPTION 'The customer order group was not found'
      USING ERRCODE = '23503';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.merchants AS m
    WHERE m.id = NEW.merchant_id
      AND m.owner_id = v_customer_id
  ) OR EXISTS (
    SELECT 1
    FROM public.merchant_staff_memberships AS ms
    WHERE ms.merchant_id = NEW.merchant_id
      AND ms.user_id = v_customer_id
      AND ms.status = 'active'
  ) THEN
    RAISE EXCEPTION 'You cannot place an order at your own store'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_merchant_self_order_guard ON public.orders;
CREATE TRIGGER orders_merchant_self_order_guard
BEFORE INSERT OR UPDATE OF order_group_id, merchant_id ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.guard_merchant_self_order();

CREATE OR REPLACE FUNCTION public.guard_rider_self_delivery()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_customer_id uuid;
  v_rider_user_id uuid;
  v_rider_status text;
BEGIN
  SELECT g.customer_id
  INTO v_customer_id
  FROM public.delivery_jobs AS dj
  JOIN public.order_groups AS g ON g.id = dj.order_group_id
  WHERE dj.id = NEW.delivery_job_id;

  SELECT r.user_id, r.approval_status
  INTO v_rider_user_id, v_rider_status
  FROM public.riders AS r
  WHERE r.id = NEW.rider_id;

  IF v_customer_id IS NULL OR v_rider_user_id IS NULL THEN
    RAISE EXCEPTION 'The delivery job or rider was not found'
      USING ERRCODE = '23503';
  END IF;

  IF v_customer_id = v_rider_user_id THEN
    RAISE EXCEPTION 'A rider cannot be assigned their own customer order'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status = 'accepted'
     AND (
       v_rider_status <> 'approved'
       OR NOT private.has_active_role(v_rider_user_id, 'rider')
     ) THEN
    RAISE EXCEPTION 'An active, approved rider account is required'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS delivery_assignments_rider_self_guard ON public.delivery_assignments;
CREATE TRIGGER delivery_assignments_rider_self_guard
BEFORE INSERT OR UPDATE OF delivery_job_id, rider_id, status ON public.delivery_assignments
FOR EACH ROW EXECUTE FUNCTION public.guard_rider_self_delivery();

CREATE OR REPLACE FUNCTION public.set_rider_availability(p_is_online boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_rider_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in is required' USING ERRCODE = '28000';
  END IF;

  SELECT r.id
  INTO v_rider_id
  FROM public.riders AS r
  WHERE r.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rider profile was not found' USING ERRCODE = '42501';
  END IF;

  IF p_is_online AND (
    NOT private.has_active_role(v_user_id, 'rider')
    OR NOT EXISTS (
      SELECT 1 FROM public.riders AS r
      WHERE r.id = v_rider_id
        AND r.approval_status = 'approved'
    )
  ) THEN
    RAISE EXCEPTION 'Only an active, approved rider can go online'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.riders
  SET is_online = p_is_online,
      updated_at = now()
  WHERE id = v_rider_id;

  RETURN p_is_online;
END;
$$;

REVOKE ALL ON FUNCTION public.set_rider_availability(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_rider_availability(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_role_status(
  p_target_user uuid,
  p_role text,
  p_status text,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access is required' USING ERRCODE = '42501';
  END IF;
  IF p_target_user IS NULL
     OR p_role IS NULL
     OR p_role NOT IN ('customer', 'merchant', 'merchant_staff', 'rider', 'support', 'admin', 'super_admin')
     OR p_status IS NULL
     OR p_status NOT IN ('active', 'suspended')
     OR p_reason IS NULL
     OR char_length(btrim(p_reason)) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Choose a valid role status and provide a reason (3 to 1000 characters)'
      USING ERRCODE = '22023';
  END IF;
  IF v_actor = p_target_user AND p_status = 'suspended' THEN
    RAISE EXCEPTION 'Administrators cannot suspend their own account or role'
      USING ERRCODE = '42501';
  END IF;
  IF p_status = 'suspended' AND p_role IN ('admin', 'super_admin')
     AND (
       SELECT count(*)
       FROM public.user_roles AS ur
       WHERE ur.role IN ('admin', 'super_admin')
         AND ur.status = 'active'
         AND private.is_account_active(ur.user_id)
     ) <= 1 THEN
    RAISE EXCEPTION 'The last active administrator cannot be suspended'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.user_roles
  SET status = p_status,
      status_reason = btrim(p_reason),
      status_updated_at = now(),
      status_updated_by = v_actor
  WHERE user_id = p_target_user
    AND role = p_role;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The account does not have that role'
      USING ERRCODE = 'P0002';
  END IF;

  IF p_role = 'rider' AND p_status = 'suspended' THEN
    UPDATE public.riders SET is_online = false, updated_at = now()
    WHERE user_id = p_target_user;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, metadata)
  VALUES (
    v_actor,
    CASE WHEN p_status = 'suspended' THEN 'account_role_suspended' ELSE 'account_role_reinstated' END,
    'user_role',
    p_target_user::text || ':' || p_role,
    jsonb_build_object('role', p_role, 'status', p_status, 'reason', btrim(p_reason))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_role_status(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_role_status(uuid, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_account_status(
  p_target_user uuid,
  p_status text,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access is required' USING ERRCODE = '42501';
  END IF;
  IF p_target_user IS NULL
     OR p_status IS NULL
     OR p_status NOT IN ('active', 'suspended')
     OR p_reason IS NULL
     OR char_length(btrim(p_reason)) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Choose a valid account status and provide a reason (3 to 1000 characters)'
      USING ERRCODE = '22023';
  END IF;
  IF v_actor = p_target_user AND p_status = 'suspended' THEN
    RAISE EXCEPTION 'Administrators cannot suspend their own account'
      USING ERRCODE = '42501';
  END IF;
  IF p_status = 'suspended'
     AND EXISTS (
       SELECT 1 FROM public.user_roles AS ur
       WHERE ur.user_id = p_target_user
         AND ur.role IN ('admin', 'super_admin')
         AND ur.status = 'active'
     )
     AND (
       SELECT count(*)
       FROM public.user_roles AS ur
       WHERE ur.role IN ('admin', 'super_admin')
         AND ur.status = 'active'
         AND ur.user_id <> p_target_user
         AND private.is_account_active(ur.user_id)
     ) = 0 THEN
    RAISE EXCEPTION 'The last active administrator cannot be suspended'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles
  SET account_status = p_status,
      account_status_reason = btrim(p_reason),
      account_status_updated_at = now(),
      account_status_updated_by = v_actor
  WHERE id = p_target_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The account was not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_status = 'suspended' THEN
    UPDATE public.riders SET is_online = false, updated_at = now()
    WHERE user_id = p_target_user;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, metadata)
  VALUES (
    v_actor,
    CASE WHEN p_status = 'suspended' THEN 'account_suspended' ELSE 'account_reinstated' END,
    'account',
    p_target_user::text,
    jsonb_build_object('status', p_status, 'reason', btrim(p_reason))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_account_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_account_status(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_review_partner_application(
  p_application_id uuid,
  p_decision text,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := (SELECT auth.uid());
  v_application public.partner_applications%rowtype;
  v_service_area_id uuid;
  v_merchant_id uuid;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access is required' USING ERRCODE = '42501';
  END IF;
  IF p_application_id IS NULL
     OR p_decision IS NULL
     OR p_decision NOT IN ('approved', 'rejected')
     OR p_reason IS NULL
     OR char_length(btrim(p_reason)) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Choose a valid application decision and provide a reason (3 to 1000 characters)'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_application
  FROM public.partner_applications
  WHERE id = p_application_id
  FOR UPDATE;
  IF NOT FOUND OR v_application.user_id IS NULL THEN
    RAISE EXCEPTION 'This application is not linked to a customer account'
      USING ERRCODE = 'P0002';
  END IF;
  IF v_application.type NOT IN ('rider', 'merchant') THEN
    RAISE EXCEPTION 'Only rider and merchant applications can be approved here'
      USING ERRCODE = '22023';
  END IF;
  IF v_application.status NOT IN ('pending', 'contacted') THEN
    RAISE EXCEPTION 'This application has already been reviewed'
      USING ERRCODE = '22023';
  END IF;

  IF v_application.type = 'rider' THEN
    SELECT sa.id INTO v_service_area_id
    FROM public.service_areas AS sa
    WHERE lower(sa.city) = lower(btrim(coalesce(v_application.community, '')))
      AND sa.is_active
    LIMIT 1;

    IF p_decision = 'approved' THEN
      INSERT INTO public.riders (user_id, approval_status, service_area_id)
      VALUES (v_application.user_id, 'approved', v_service_area_id)
      ON CONFLICT (user_id) DO UPDATE
      SET approval_status = 'approved',
          service_area_id = coalesce(excluded.service_area_id, public.riders.service_area_id),
          updated_at = now();
      INSERT INTO public.user_roles (user_id, role)
      VALUES (v_application.user_id, 'rider')
      ON CONFLICT (user_id, role) DO NOTHING;
    END IF;
  ELSE
    SELECT m.id INTO v_merchant_id
    FROM public.merchants AS m
    WHERE m.owner_id = v_application.user_id
    ORDER BY m.created_at
    LIMIT 1
    FOR UPDATE;
    IF v_merchant_id IS NULL THEN
      RAISE EXCEPTION 'Merchant onboarding must be submitted before this application can be reviewed'
        USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.merchants
    SET approval_status = p_decision,
        rejection_reason = CASE WHEN p_decision = 'rejected' THEN btrim(p_reason) ELSE NULL END,
        updated_at = now()
    WHERE id = v_merchant_id;
    UPDATE public.stores
    SET is_approved = (p_decision = 'approved'),
        updated_at = now()
    WHERE merchant_id = v_merchant_id;

    IF p_decision = 'approved' THEN
      INSERT INTO public.user_roles (user_id, role)
      VALUES (v_application.user_id, 'merchant')
      ON CONFLICT (user_id, role) DO NOTHING;
    END IF;
  END IF;

  UPDATE public.partner_applications
  SET status = p_decision,
      admin_notes = btrim(p_reason)
  WHERE id = v_application.id;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, metadata)
  VALUES (
    v_actor,
    'partner_application_reviewed',
    'partner_application',
    v_application.id::text,
    jsonb_build_object(
      'user_id', v_application.user_id,
      'type', v_application.type,
      'decision', p_decision,
      'reason', btrim(p_reason)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_partner_application(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_partner_application(uuid, text, text) TO authenticated;

REVOKE INSERT (
  id, ref_code, type, full_name, phone, email, community, details,
  plate_number, photo_paths, source, page_path, user_id
) ON TABLE public.partner_applications FROM anon;
DROP POLICY IF EXISTS partner_applications_public_insert ON public.partner_applications;
DROP POLICY IF EXISTS partner_applications_customer_insert ON public.partner_applications;
CREATE POLICY partner_applications_customer_insert
  ON public.partner_applications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND private.has_active_role((SELECT auth.uid()), 'customer')
    AND status = 'pending'
    AND type IN ('rider', 'merchant', 'partner')
    AND char_length(btrim(full_name)) BETWEEN 1 AND 160
    AND char_length(btrim(phone)) BETWEEN 7 AND 24
    AND char_length(btrim(email)) BETWEEN 3 AND 254
    AND (community IS NULL OR char_length(community) <= 120)
    AND jsonb_typeof(details) = 'object'
    AND cardinality(photo_paths) <= 5
    AND char_length(source) BETWEEN 1 AND 120
    AND char_length(page_path) BETWEEN 1 AND 2048
  );