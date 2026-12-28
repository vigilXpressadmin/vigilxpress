-- Account profiles, requested partner roles, and admin approval controls.

ALTER TABLE public.profiles
	ADD COLUMN IF NOT EXISTS email text;

ALTER TABLE public.stores
	ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE public.profiles
	ADD COLUMN IF NOT EXISTS avatar_url text,
	ADD COLUMN IF NOT EXISTS requested_role text NOT NULL DEFAULT 'customer',
	ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'active';

ALTER TABLE public.profiles
	ALTER COLUMN requested_role SET DEFAULT 'customer',
	ALTER COLUMN approval_status SET DEFAULT 'active';

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conrelid = 'public.profiles'::regclass
			AND conname = 'profiles_requested_role_check'
	) THEN
		ALTER TABLE public.profiles
			ADD CONSTRAINT profiles_requested_role_check
			CHECK (requested_role IN ('customer', 'rider', 'merchant'));
	END IF;

	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conrelid = 'public.profiles'::regclass
			AND conname = 'profiles_approval_status_check'
	) THEN
		ALTER TABLE public.profiles
			ADD CONSTRAINT profiles_approval_status_check
			CHECK (approval_status IN ('active', 'pending', 'approved', 'rejected'));
	END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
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
	EXCEPTION WHEN OTHERS THEN
		RAISE WARNING 'handle_new_user could not provision an account row';
	END;

	RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
	AFTER INSERT ON auth.users
	FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

INSERT INTO public.profiles (id, full_name, email, phone, avatar_url)
SELECT
	u.id,
	COALESCE(
		NULLIF(BTRIM(u.raw_user_meta_data ->> 'full_name'), ''),
		NULLIF(BTRIM(u.raw_user_meta_data ->> 'name'), ''),
		''
	),
	u.email,
	COALESCE(
		NULLIF(BTRIM(u.raw_user_meta_data ->> 'phone'), ''),
		NULLIF(BTRIM(u.phone), '')
	),
	COALESCE(
		NULLIF(BTRIM(u.raw_user_meta_data ->> 'avatar_url'), ''),
		NULLIF(BTRIM(u.raw_user_meta_data ->> 'picture'), '')
	)
FROM auth.users AS u
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'customer'
FROM auth.users AS u
ON CONFLICT (user_id, role) DO NOTHING;

CREATE OR REPLACE FUNCTION public.request_account_role(requested text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
	caller_id uuid := (SELECT auth.uid());
BEGIN
	IF caller_id IS NULL THEN
		RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000';
	END IF;

	IF requested IS NULL OR requested NOT IN ('rider', 'merchant') THEN
		RAISE EXCEPTION 'Only rider or merchant access can be requested' USING ERRCODE = '22023';
	END IF;

	IF EXISTS (
		SELECT 1
		FROM public.user_roles AS ur
		WHERE ur.user_id = caller_id
			AND ur.role = requested
	) THEN
		RETURN 'approved';
	END IF;

	UPDATE public.profiles
	SET requested_role = requested,
			approval_status = 'pending'
	WHERE id = caller_id;

	IF NOT FOUND THEN
		RAISE EXCEPTION 'Account profile is not available';
	END IF;

	RETURN 'pending';
END;
$$;

REVOKE ALL ON FUNCTION public.request_account_role(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_account_role(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_account(target_user uuid, decision text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
	account_requested_role text;
BEGIN
	IF NOT COALESCE(public.is_admin(), false) THEN
		RAISE EXCEPTION 'Administrator access is required' USING ERRCODE = '42501';
	END IF;

	IF decision IS NULL OR decision NOT IN ('approved', 'rejected') THEN
		RAISE EXCEPTION 'Decision must be approved or rejected' USING ERRCODE = '22023';
	END IF;

	SELECT p.requested_role
	INTO account_requested_role
	FROM public.profiles AS p
	WHERE p.id = target_user
	FOR UPDATE;

	IF NOT FOUND THEN
		RAISE EXCEPTION 'Account profile was not found';
	END IF;

	IF account_requested_role NOT IN ('rider', 'merchant') THEN
		RAISE EXCEPTION 'This account has no approvable role request';
	END IF;

	IF decision = 'approved' THEN
		INSERT INTO public.user_roles (user_id, role)
		VALUES (target_user, account_requested_role)
		ON CONFLICT (user_id, role) DO NOTHING;
	END IF;

	UPDATE public.profiles
	SET approval_status = decision
	WHERE id = target_user;

	UPDATE public.partner_applications
	SET status = decision
	WHERE user_id = target_user
		AND type = account_requested_role;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_account(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_account(uuid, text) TO authenticated;

ALTER TABLE public.partner_applications
	ADD COLUMN IF NOT EXISTS user_id uuid;

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conrelid = 'public.partner_applications'::regclass
			AND conname = 'partner_applications_user_id_fkey'
	) THEN
		ALTER TABLE public.partner_applications
			ADD CONSTRAINT partner_applications_user_id_fkey
			FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
	END IF;
END;
$$;

GRANT INSERT (
	id, ref_code, type, full_name, phone, email, community, details,
	plate_number, photo_paths, source, page_path, user_id
) ON TABLE public.partner_applications TO anon, authenticated;

DROP POLICY IF EXISTS partner_applications_user_id_insert_guard
	ON public.partner_applications;
CREATE POLICY partner_applications_user_id_insert_guard
	ON public.partner_applications
	AS RESTRICTIVE
	FOR INSERT
	TO anon, authenticated
	WITH CHECK (
		user_id IS NULL OR user_id = (SELECT auth.uid())
	);

DROP POLICY IF EXISTS partner_applications_user_select_own
	ON public.partner_applications;
CREATE POLICY partner_applications_user_select_own
	ON public.partner_applications
	FOR SELECT
	TO authenticated
	USING (user_id = (SELECT auth.uid()));

REVOKE UPDATE ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (
	id, full_name, email, phone, created_at, avatar_url, requested_role, approval_status
) ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT UPDATE (full_name, phone, avatar_url)
	ON TABLE public.profiles TO authenticated;

DROP POLICY IF EXISTS accounts_profiles_update_own_safe ON public.profiles;
CREATE POLICY accounts_profiles_update_own_safe
	ON public.profiles
	FOR UPDATE
	TO authenticated
	USING (id = (SELECT auth.uid()))
	WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS accounts_profiles_admin_select ON public.profiles;
CREATE POLICY accounts_profiles_admin_select
	ON public.profiles
	FOR SELECT
	TO authenticated
	USING (public.is_admin());

DROP POLICY IF EXISTS accounts_user_roles_admin_select ON public.user_roles;
CREATE POLICY accounts_user_roles_admin_select
	ON public.user_roles
	FOR SELECT
	TO authenticated
	USING (public.is_admin());

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
	ON TABLE public.user_roles FROM PUBLIC, anon, authenticated;
REVOKE ALL
	ON TABLE public.user_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_roles TO authenticated;

ALTER TABLE public.stores
	ALTER COLUMN is_approved SET DEFAULT false;

DROP POLICY IF EXISTS accounts_stores_owner_select ON public.stores;
CREATE POLICY accounts_stores_owner_select
	ON public.stores
	FOR SELECT
	TO authenticated
	USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS accounts_stores_admin_select ON public.stores;
CREATE POLICY accounts_stores_admin_select
	ON public.stores
	FOR SELECT
	TO authenticated
	USING (public.is_admin());

DROP POLICY IF EXISTS accounts_stores_admin_update ON public.stores;
CREATE POLICY accounts_stores_admin_update
	ON public.stores
	FOR UPDATE
	TO authenticated
	USING (public.is_admin())
	WITH CHECK (public.is_admin());
