-- DEV ONLY. NEVER RUN THIS FILE AGAINST PRODUCTION.
-- Gives an existing account an approved rider profile in active Ikenne service area.
-- Edit v_email below before running this file in the DEV project SQL Editor.

BEGIN;

DO $$
DECLARE
  v_email text := 'rider+dev@gmail.com';
  v_user_id uuid;
  v_service_area_id uuid;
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

  UPDATE public.profiles
  SET requested_role = 'rider',
      approval_status = 'approved'
  WHERE id = v_user_id;

  INSERT INTO public.user_roles (user_id, role, status, status_reason, status_updated_at)
  VALUES (v_user_id, 'rider', 'active', NULL, now())
  ON CONFLICT (user_id, role) DO UPDATE
  SET status = 'active',
      status_reason = NULL,
      status_updated_at = now(),
      status_updated_by = NULL;

  INSERT INTO public.riders (
    user_id, approval_status, is_online, service_area_id, plate_number
  )
  VALUES (
    v_user_id, 'approved', false, v_service_area_id, 'DEV-RIDER-01'
  )
  ON CONFLICT (user_id) DO UPDATE
  SET approval_status = 'approved',
      is_online = false,
      service_area_id = EXCLUDED.service_area_id,
      plate_number = EXCLUDED.plate_number,
      updated_at = now();
END;
$$;

COMMIT;

SELECT 'DEV rider profile is approved and ready to go online.' AS result;
