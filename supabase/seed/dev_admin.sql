-- DEV ONLY. NEVER RUN THIS FILE AGAINST PRODUCTION.
-- Grants the admin role to an existing account; no auth user is created here.
-- Edit v_email below before running this file in the DEV project SQL Editor.

BEGIN;

DO $$
DECLARE
  v_email text := 'admin+dev@gmail.com';
  v_user_id uuid;
BEGIN
  SELECT p.id INTO v_user_id
  FROM public.profiles AS p
  WHERE lower(p.email) = lower(btrim(v_email))
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'No existing VigilXpress profile found for %', v_email;
  END IF;

  INSERT INTO public.user_roles (user_id, role, status, status_reason, status_updated_at)
  VALUES (v_user_id, 'admin', 'active', NULL, now())
  ON CONFLICT (user_id, role) DO UPDATE
  SET status = 'active',
      status_reason = NULL,
      status_updated_at = now(),
      status_updated_by = NULL;
END;
$$;

COMMIT;

SELECT 'DEV admin role granted to the configured existing account.' AS result;
