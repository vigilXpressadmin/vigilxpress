CREATE TABLE public.order_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_group_id uuid NOT NULL REFERENCES public.order_groups(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (
    char_length(body) BETWEEN 1 AND 500
    AND body = btrim(body)
    AND body ~ '[^[:space:]]'
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX order_chat_messages_group_created_idx
  ON public.order_chat_messages (order_group_id, created_at, id);

ALTER TABLE public.order_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_chat_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.order_chat_messages TO authenticated;

CREATE OR REPLACE FUNCTION private.is_order_chat_participant(p_order_group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND (
      public.is_order_group_customer(p_order_group_id)
      OR public.is_order_group_merchant_member(p_order_group_id)
      OR public.is_order_group_rider(p_order_group_id)
    );
$$;

CREATE OR REPLACE FUNCTION private.can_send_order_chat(p_order_group_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_group_status text;
BEGIN
  IF NOT private.is_order_chat_participant(p_order_group_id) THEN
    RETURN false;
  END IF;

  SELECT og.status
  INTO v_group_status
  FROM public.order_groups AS og
  WHERE og.id = p_order_group_id
  FOR UPDATE;
  IF NOT FOUND OR v_group_status NOT IN ('paid', 'partially_refunded') THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.orders AS o
    WHERE o.order_group_id = p_order_group_id
      AND o.status NOT IN ('delivered', 'cancelled', 'refunded', 'exception')
  );
END;
$$;

REVOKE ALL ON FUNCTION private.is_order_chat_participant(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.can_send_order_chat(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_order_chat_participant(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_send_order_chat(uuid) TO authenticated;

CREATE POLICY order_chat_messages_participant_read
  ON public.order_chat_messages
  FOR SELECT
  TO authenticated
  USING (private.is_order_chat_participant(order_group_id));

CREATE POLICY order_chat_messages_participant_send
  ON public.order_chat_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND private.can_send_order_chat(order_group_id)
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'order_chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.order_chat_messages;
  END IF;
END;
$$;