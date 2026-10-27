-- Restrict client table privileges and harden auth-user provisioning.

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
		RAISE WARNING 'handle_new_user provisioning error. SQLSTATE=%, SQLERRM=%', SQLSTATE, SQLERRM;
	END;

	RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES (
	id, full_name, email, phone, created_at, avatar_url, requested_role, approval_status
) ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name, phone, avatar_url)
	ON TABLE public.profiles TO authenticated;

REVOKE ALL ON TABLE public.user_roles FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES (id, user_id, role, created_at)
	ON TABLE public.user_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_roles TO authenticated;

REVOKE ALL ON TABLE public.stores FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES (id, owner_id, name, is_approved, created_at)
	ON TABLE public.stores FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.stores TO anon, authenticated;
GRANT UPDATE ON TABLE public.stores TO authenticated;