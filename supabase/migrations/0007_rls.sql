alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.merchants enable row level security;
alter table public.stores enable row level security;
alter table public.riders enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.order_groups enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.ledger_accounts enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.refunds enable row level security;
alter table public.merchant_settlements enable row level security;
alter table public.delivery_jobs enable row level security;
alter table public.delivery_stops enable row level security;
alter table public.delivery_assignments enable row level security;
alter table public.delivery_proofs enable row level security;
alter table public.support_tickets enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notification_outbox enable row level security;
alter table public.service_areas enable row level security;
alter table public.delivery_zones enable row level security;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$ select exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and ur.role in ('admin','super_admin')) $$;
create or replace function public.is_merchant_owner(merchant_id uuid) returns boolean language sql stable security definer set search_path='' as $$ select exists (select 1 from public.merchants m where m.id = merchant_id and m.owner_id = (select auth.uid())) or public.is_admin() $$;
create or replace function public.is_rider_user(rider_id uuid) returns boolean language sql stable security definer set search_path='' as $$ select exists (select 1 from public.riders r where r.id = rider_id and r.user_id = (select auth.uid())) or public.is_admin() $$;

-- Private helper for checking merchant approval without
-- being blocked by the merchants table's own RLS policies.

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.is_merchant_approved(
    p_merchant_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.merchants AS m
        WHERE m.id = p_merchant_id
          AND m.approval_status = 'approved'
    );
$$;

REVOKE ALL ON FUNCTION private.is_merchant_approved(uuid)
FROM PUBLIC;

GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.is_merchant_approved(uuid)
TO anon, authenticated, service_role;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_merchant_owner(uuid) from public, anon;
revoke all on function public.is_rider_user(uuid) from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.is_merchant_owner(uuid) to authenticated, service_role;
grant execute on function public.is_rider_user(uuid) to authenticated, service_role;

create policy profiles_select_own_or_admin on public.profiles for select using (auth.uid() = id or public.is_admin());
create policy profiles_update_own on public.profiles for update using (auth.uid() = id or public.is_admin());
create policy roles_select_own_or_admin on public.user_roles for select using (auth.uid() = user_id or public.is_admin());
create policy addresses_all_own on public.customer_addresses for all using (auth.uid() = customer_id or public.is_admin()) with check (auth.uid() = customer_id or public.is_admin());
create policy merchants_owner_read on public.merchants for select using (owner_id = auth.uid() or public.is_admin());
create policy merchants_owner_update on public.merchants for update using (owner_id = auth.uid() or public.is_admin()) with check (owner_id = auth.uid() or public.is_admin());
-- Public users can see approved stores belonging to approved merchants.
DROP POLICY IF EXISTS stores_public_approved ON public.stores;

CREATE POLICY stores_public_approved
ON public.stores
FOR SELECT
TO anon, authenticated
USING (
    is_approved
    AND (SELECT private.is_merchant_approved(merchant_id))
);

-- Merchants and administrators can see their own stores.
DROP POLICY IF EXISTS stores_merchant_owner_read ON public.stores;

CREATE POLICY stores_merchant_owner_read
ON public.stores
FOR SELECT
TO authenticated
USING (
    public.is_merchant_owner(merchant_id)
);

DROP POLICY IF EXISTS stores_merchant_update ON public.stores;

CREATE POLICY stores_merchant_update
ON public.stores
FOR UPDATE
TO authenticated
USING (
    public.is_merchant_owner(merchant_id)
)
WITH CHECK (
    public.is_merchant_owner(merchant_id)
);

-- Public customers can only see available, approved products
-- from approved stores belonging to approved merchants.

DROP POLICY IF EXISTS products_public_approved
ON public.products;

CREATE POLICY products_public_approved
ON public.products
FOR SELECT
TO anon, authenticated
USING (
    is_approved
    AND is_available
    AND EXISTS (
        SELECT 1
        FROM public.stores AS s
        WHERE s.id = products.store_id
          AND s.is_approved
          AND (
              SELECT private.is_merchant_approved(s.merchant_id)
          )
    )
);

-- Authenticated merchants can manage their own products.
-- Administrators are also permitted through is_merchant_owner().

DROP POLICY IF EXISTS products_merchant_manage
ON public.products;

CREATE POLICY products_merchant_manage
ON public.products
FOR ALL
TO authenticated
USING (
    public.is_merchant_owner(
        (
            SELECT s.merchant_id
            FROM public.stores AS s
            WHERE s.id = products.store_id
        )
    )
)
WITH CHECK (
    public.is_merchant_owner(
        (
            SELECT s.merchant_id
            FROM public.stores AS s
            WHERE s.id = products.store_id
        )
    )
);

create policy categories_public_read on public.categories for select using (true);
create policy order_groups_customer_read on public.order_groups for select using (customer_id = auth.uid() or public.is_admin());
create policy orders_customer_read on public.orders for select using (exists (select 1 from public.order_groups g where g.id = order_group_id and g.customer_id = auth.uid()) or public.is_merchant_owner(merchant_id) or public.is_admin());
create policy order_items_order_read on public.order_items for select using (exists (select 1 from public.orders o where o.id = order_id and (exists (select 1 from public.order_groups g where g.id = o.order_group_id and g.customer_id = auth.uid()) or public.is_merchant_owner(o.merchant_id))) or public.is_admin());
create policy order_events_read_participants on public.order_events for select using (order_group_id in (select id from public.order_groups where customer_id = auth.uid()) or order_id in (select id from public.orders where public.is_merchant_owner(merchant_id)) or public.is_admin());
create policy payments_customer_read on public.payments for select using (exists (select 1 from public.order_groups g where g.id = order_group_id and g.customer_id = auth.uid()) or public.is_admin());
create policy payment_events_admin_read on public.payment_events for select using (public.is_admin());
create policy ledger_merchant_read_own on public.ledger_entries for select using ((account_id in (select la.id from public.ledger_accounts la join public.merchants m on m.id = la.owner_id where la.owner_type='merchant' and public.is_merchant_owner(m.id))) or public.is_admin());
create policy refunds_admin_read on public.refunds for select using (public.is_admin() or exists (select 1 from public.payments p join public.order_groups g on g.id = p.order_group_id where p.id = payment_id and g.customer_id = auth.uid()));
create policy settlements_merchant_read on public.merchant_settlements for select using (public.is_merchant_owner(merchant_id) or public.is_admin());
create policy delivery_rider_read on public.delivery_assignments for select using (public.is_rider_user(rider_id) or public.is_admin());
create policy support_customer_insert on public.support_tickets for insert with check (customer_id = auth.uid() or public.is_admin());
create policy audit_admin_read on public.audit_logs for select using (public.is_admin());
create policy service_areas_public_read on public.service_areas for select using (true);
create policy delivery_zones_public_read on public.delivery_zones for select using (true);
