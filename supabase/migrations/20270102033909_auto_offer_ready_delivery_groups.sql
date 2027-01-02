CREATE OR REPLACE FUNCTION private.offer_ready_delivery_group()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_customer_id uuid;
  v_group_status text;
  v_job record;
BEGIN
  SELECT og.customer_id, og.status
  INTO v_customer_id, v_group_status
  FROM public.order_groups AS og
  WHERE og.id = NEW.order_group_id
  FOR UPDATE;
  IF NOT FOUND OR v_group_status <> 'paid' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.orders AS o
    WHERE o.order_group_id = NEW.order_group_id
      AND o.status <> 'ready_for_pickup'
  ) THEN
    RETURN NEW;
  END IF;

  FOR v_job IN
    SELECT dj.id, dz.service_area_id
    FROM public.delivery_jobs AS dj
    JOIN public.delivery_zones AS dz ON dz.id = dj.delivery_zone_id
    JOIN public.service_areas AS sa ON sa.id = dz.service_area_id
    WHERE dj.order_group_id = NEW.order_group_id
      AND dj.status = 'pending_assignment'
      AND dz.is_active
      AND sa.is_active
    FOR UPDATE OF dj
  LOOP
    INSERT INTO public.delivery_assignments (
      delivery_job_id,
      rider_id,
      status,
      offered_at
    )
    SELECT
      v_job.id,
      r.id,
      'offered',
      now()
    FROM public.riders AS r
    WHERE r.approval_status = 'approved'
      AND r.is_online
      AND r.service_area_id = v_job.service_area_id
      AND r.user_id <> v_customer_id
      AND private.has_active_role(r.user_id, 'rider')
      AND NOT EXISTS (
        SELECT 1
        FROM public.delivery_assignments AS existing
        WHERE existing.delivery_job_id = v_job.id
          AND existing.rider_id = r.id
          AND existing.status IN ('offered', 'accepted')
      );
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.offer_ready_delivery_group() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER offer_delivery_group_when_ready
AFTER UPDATE OF status ON public.orders
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'ready_for_pickup')
EXECUTE FUNCTION private.offer_ready_delivery_group();
