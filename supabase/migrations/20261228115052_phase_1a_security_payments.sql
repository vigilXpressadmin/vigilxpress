alter table public.delivery_jobs add column if not exists delivered_at timestamptz;

-- Additive VigilXpress Phase 1A schema and access-policy hardening.

alter table public.profiles
  add column if not exists email text;

alter table public.merchants
  add column if not exists is_demo boolean not null default false;

alter table public.stores
  add column if not exists merchant_id uuid references public.merchants(id) on delete cascade,
  add column if not exists owner_id uuid references public.profiles(id) on delete cascade,
  add column if not exists is_demo boolean not null default false;

update public.stores as s
set merchant_id = m.id
from public.merchants as m
where s.merchant_id is null
  and s.owner_id = m.owner_id;

update public.stores as s
set owner_id = m.owner_id
from public.merchants as m
where s.owner_id is null
  and s.merchant_id = m.id;

alter table public.products
  add column if not exists merchant_id uuid references public.merchants(id) on delete cascade,
  add column if not exists is_demo boolean not null default false;

update public.products as p
set merchant_id = s.merchant_id
from public.stores as s
where p.merchant_id is null
  and p.store_id = s.id;

alter table public.orders
  add column if not exists is_demo boolean not null default false;

update public.merchants as m
set is_demo = true
where exists (
  select 1
  from public.stores as s
  where s.merchant_id = m.id
    and s.name in (
      'Mama Risikat''s Kitchen',
      'Suya Spot Oke-Ilewo',
      'Sunrise Kitchen & Grill',
      'Green Basket Groceries',
      'Sweet Tooth Cafe & Bakery',
      'Campus Bites & Fast Food'
    )
);

update public.stores
set is_demo = true
where name in (
  'Mama Risikat''s Kitchen',
  'Suya Spot Oke-Ilewo',
  'Sunrise Kitchen & Grill',
  'Green Basket Groceries',
  'Sweet Tooth Cafe & Bakery',
  'Campus Bites & Fast Food'
);

update public.products as p
set is_demo = true
where exists (
  select 1 from public.stores as s
  where s.id = p.store_id and s.is_demo
);

update public.orders as o
set is_demo = true
where exists (
  select 1
  from public.stores as s
  where s.id = o.store_id and s.is_demo
);

alter table public.user_roles
  drop constraint if exists user_roles_role_check;

alter table public.user_roles
  add constraint user_roles_role_check
  check (role in ('customer', 'merchant', 'merchant_staff', 'rider', 'support', 'admin', 'super_admin'));

create table if not exists public.merchant_staff_memberships (
  user_id uuid not null references public.profiles(id) on delete cascade,
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  primary key (user_id, merchant_id)
);

create table if not exists public.merchant_hours (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  opens_at time,
  closes_at time,
  is_closed boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  unique (merchant_id, day_of_week),
  check (is_closed or (opens_at is not null and closes_at is not null))
);

create table if not exists public.rider_documents (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.riders(id) on delete cascade,
  type text not null check (type in ('photo', 'identity', 'licence', 'vehicle', 'guarantor', 'other')),
  storage_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'expired')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (rider_id, type, storage_path)
);

create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('customer', 'merchant', 'merchant_staff', 'rider', 'support', 'admin')),
  token text not null unique,
  platform text not null check (platform in ('web', 'android', 'ios')),
  last_seen timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.api_rate_limits (
  bucket text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  updated_at timestamptz not null default now()
);

alter table public.riders
  add column if not exists service_area_id uuid references public.service_areas(id) on delete set null;

alter table public.delivery_zones
  add column if not exists distance_band text,
  add column if not exists fee_min_naira integer,
  add column if not exists fee_max_naira integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'delivery_zones_distance_band_check'
      and conrelid = 'public.delivery_zones'::regclass
  ) then
    alter table public.delivery_zones
      add constraint delivery_zones_distance_band_check
      check (distance_band is null or distance_band in ('within_3km', '3_to_6km', 'town_to_town'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'delivery_zones_fee_range_check'
      and conrelid = 'public.delivery_zones'::regclass
  ) then
    alter table public.delivery_zones
      add constraint delivery_zones_fee_range_check
      check (
        (fee_min_naira is null and fee_max_naira is null)
        or (
          fee_min_naira is not null and fee_max_naira is not null
          and fee_min_naira >= 0 and fee_max_naira >= fee_min_naira
        )
      );
  end if;
end;
$$;

insert into public.service_areas (city, state, is_active)
values
  ('Ikenne', 'Ogun', true),
  ('Sagamu', 'Ogun', true),
  ('Ilisan', 'Ogun', true),
  ('Iperu', 'Ogun', true),
  ('Odogbolu', 'Ogun', true)
on conflict (city, state) do nothing;

create unique index if not exists delivery_zones_service_band_uidx
  on public.delivery_zones (service_area_id, distance_band)
  where distance_band is not null;

insert into public.delivery_zones (
  service_area_id, name, distance_band, fee_min_naira, fee_max_naira, fee_kobo, is_active
)
select sa.id, bands.name, bands.distance_band, bands.fee_min, bands.fee_max, bands.fee_min * 100, true
from public.service_areas as sa
cross join (values
  ('Within 3 km', 'within_3km', 800, 1000),
  ('3-6 km', '3_to_6km', 1200, 1500),
  ('Town to town', 'town_to_town', 1800, 2500)
) as bands(name, distance_band, fee_min, fee_max)
where lower(sa.city) in ('ikenne', 'sagamu', 'ilisan', 'ilishan', 'iperu', 'odogbolu')
on conflict (service_area_id, distance_band) where distance_band is not null
do update set
  name = excluded.name,
  fee_min_naira = coalesce(public.delivery_zones.fee_min_naira, excluded.fee_min_naira),
  fee_max_naira = coalesce(public.delivery_zones.fee_max_naira, excluded.fee_max_naira),
  fee_kobo = coalesce(public.delivery_zones.fee_kobo, excluded.fee_kobo),
  is_active = true;

alter table public.financial_settings enable row level security;

insert into public.financial_settings (key, value)
values
  ('service_fee_naira', '{"amount":100}'::jsonb),
  ('merchant_commission_pct', '{"amount":12}'::jsonb),
  ('rider_share_pct', '{"amount":80}'::jsonb)
on conflict (key) do nothing;

alter table public.ledger_entries
  drop constraint if exists ledger_entries_entry_type_check;

alter table public.ledger_entries
  add constraint ledger_entries_entry_type_check
  check (entry_type in (
    'payment_capture', 'merchant_allocation', 'platform_commission',
    'rider_delivery', 'refund', 'reversal', 'settlement_hold',
    'settlement_release', 'adjustment'
  ));

alter table public.payments
  add column if not exists method text not null default 'paystack';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'payments_method_check'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_method_check
      check (method in ('paystack', 'manual_transfer'));
  end if;
end;
$$;

alter table public.order_groups
  add column if not exists delivery_fee_kobo integer not null default 0 check (delivery_fee_kobo >= 0),
  add column if not exists service_fee_kobo integer not null default 0 check (service_fee_kobo >= 0);

alter table public.delivery_jobs
  add column if not exists delivery_zone_id uuid references public.delivery_zones(id) on delete set null,
  add column if not exists delivery_fee_kobo integer not null default 0 check (delivery_fee_kobo >= 0),
  add column if not exists pin_attempts smallint not null default 0 check (pin_attempts between 0 and 5),
  add column if not exists pin_locked_until timestamptz,
  add column if not exists pin_revealed_at timestamptz;

create table if not exists public.delivery_pin_attempts (
  id uuid primary key default gen_random_uuid(),
  delivery_job_id uuid not null references public.delivery_jobs(id) on delete cascade,
  rider_id uuid references public.riders(id) on delete set null,
  succeeded boolean not null,
  attempted_at timestamptz not null default now()
);

create index if not exists delivery_pin_attempts_job_time_idx
  on public.delivery_pin_attempts (delivery_job_id, attempted_at desc);

create index if not exists delivery_assignments_rider_status_idx
  on public.delivery_assignments (rider_id, status);

create index if not exists merchant_staff_memberships_merchant_idx
  on public.merchant_staff_memberships (merchant_id, user_id)
  where status = 'active';

-- Role predicates are SECURITY DEFINER only to avoid recursive RLS lookups.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles as ur
    where ur.user_id = (select auth.uid())
      and ur.role in ('admin', 'super_admin')
  );
$$;

create or replace function public.is_merchant_owner(merchant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.merchants as m
    where m.id = $1 and m.owner_id = (select auth.uid())
  ) or public.is_admin();
$$;

create or replace function public.is_merchant_member(merchant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_merchant_owner($1) or exists (
    select 1 from public.merchant_staff_memberships as ms
    where ms.merchant_id = $1
      and ms.user_id = (select auth.uid())
      and ms.status = 'active'
      and exists (
        select 1 from public.user_roles as ur
        where ur.user_id = ms.user_id and ur.role = 'merchant_staff'
      )
  );
$$;

create or replace function public.is_rider_user(rider_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.riders as r
    where r.id = $1 and r.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_order_group_customer(group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.order_groups as g
    where g.id = $1 and g.customer_id = (select auth.uid())
  );
$$;

create or replace function public.is_order_group_merchant_member(group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.orders as o
    where o.order_group_id = $1 and public.is_merchant_member(o.merchant_id)
  );
$$;

create or replace function public.is_order_group_rider(group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.delivery_jobs as dj
    join public.delivery_assignments as da on da.delivery_job_id = dj.id
    join public.riders as r on r.id = da.rider_id
    where dj.order_group_id = $1
      and r.user_id = (select auth.uid())
      and da.status = 'accepted'
  );
$$;

create or replace function public.is_delivery_participant(job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
    or exists (
      select 1 from public.delivery_jobs as dj
      join public.order_groups as g on g.id = dj.order_group_id
      where dj.id = $1 and g.customer_id = (select auth.uid())
    )
    or exists (
      select 1 from public.delivery_jobs as dj
      join public.orders as o on o.order_group_id = dj.order_group_id
      where dj.id = $1 and public.is_merchant_member(o.merchant_id)
    )
    or exists (
      select 1
      from public.delivery_jobs as dj
      join public.delivery_assignments as da on da.delivery_job_id = dj.id
      join public.riders as r on r.id = da.rider_id
      where dj.id = $1
        and r.user_id = (select auth.uid())
        and (
          da.status = 'accepted'
          or (
            da.status = 'offered'
            and r.is_online
            and dj.delivery_zone_id is not null
            and r.service_area_id = (
              select dz.service_area_id from public.delivery_zones as dz
              where dz.id = dj.delivery_zone_id
            )
          )
        )
        and r.approval_status = 'approved'
    );
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_merchant_owner(uuid) from public, anon;
revoke all on function public.is_merchant_member(uuid) from public, anon;
revoke all on function public.is_rider_user(uuid) from public, anon;
revoke all on function public.is_order_group_customer(uuid) from public, anon;
revoke all on function public.is_order_group_merchant_member(uuid) from public, anon;
revoke all on function public.is_order_group_rider(uuid) from public, anon;
revoke all on function public.is_delivery_participant(uuid) from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.is_merchant_owner(uuid) to authenticated, service_role;
grant execute on function public.is_merchant_member(uuid) to authenticated, service_role;
grant execute on function public.is_rider_user(uuid) to authenticated, service_role;
grant execute on function public.is_order_group_customer(uuid) to authenticated, service_role;
grant execute on function public.is_order_group_merchant_member(uuid) to authenticated, service_role;
grant execute on function public.is_order_group_rider(uuid) to authenticated, service_role;
grant execute on function public.is_delivery_participant(uuid) to authenticated, service_role;

alter table public.merchant_staff_memberships enable row level security;
alter table public.merchant_hours enable row level security;
alter table public.rider_documents enable row level security;
alter table public.push_devices enable row level security;
alter table public.delivery_jobs enable row level security;
alter table public.delivery_stops enable row level security;
alter table public.delivery_assignments enable row level security;
alter table public.delivery_proofs enable row level security;
alter table public.notification_outbox enable row level security;
alter table public.delivery_pin_attempts enable row level security;
alter table public.api_rate_limits enable row level security;

drop policy if exists order_groups_customer_insert on public.order_groups;
drop policy if exists order_groups_customer_update on public.order_groups;
drop policy if exists orders_customer_insert on public.orders;
drop policy if exists orders_customer_update on public.orders;
drop policy if exists order_items_customer_insert on public.order_items;
drop policy if exists payments_customer_insert on public.payments;
drop policy if exists payments_customer_update on public.payments;
drop policy if exists order_events_customer_insert on public.order_events;
drop policy if exists delivery_rider_read on public.delivery_assignments;

drop policy if exists stores_public_approved on public.stores;
drop policy if exists stores_merchant_update on public.stores;
drop policy if exists products_public_approved on public.products;
drop policy if exists products_merchant_read on public.products;
drop policy if exists products_merchant_manage on public.products;
drop policy if exists merchants_owner_read on public.merchants;
drop policy if exists merchants_owner_update on public.merchants;
drop policy if exists orders_customer_read on public.orders;
drop policy if exists order_items_order_read on public.order_items;
drop policy if exists order_events_read_participants on public.order_events;
drop policy if exists order_groups_customer_read on public.order_groups;
drop policy if exists payments_customer_read on public.payments;
drop policy if exists ledger_merchant_read_own on public.ledger_entries;
drop policy if exists settlements_merchant_read on public.merchant_settlements;

create policy merchants_participant_read on public.merchants
  for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_merchant_member(id));

create policy merchants_public_approved on public.merchants
  for select to anon, authenticated
  using (approval_status = 'approved' and not is_demo);

create policy riders_self_read on public.riders
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

create policy delivery_pin_attempts_admin_read on public.delivery_pin_attempts
  for select to authenticated
  using (public.is_admin());

create policy stores_public_approved on public.stores
  for select to anon, authenticated
  using (
    is_approved and not is_demo and exists (
      select 1 from public.merchants as m
      where m.id = merchant_id and m.approval_status = 'approved' and not m.is_demo
    )
  );

create policy stores_merchant_read on public.stores
  for select to authenticated
  using (public.is_merchant_member(merchant_id));

create policy stores_admin_read on public.stores
  for select to authenticated
  using (public.is_admin());

create policy stores_admin_update on public.stores
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy stores_merchant_update on public.stores
  for update to authenticated
  using (public.is_merchant_member(merchant_id))
  with check (public.is_merchant_member(merchant_id));

create policy products_public_approved on public.products
  for select to anon, authenticated
  using (
    is_approved and is_available and not is_demo
    and exists (
      select 1 from public.stores as s
      join public.merchants as m on m.id = s.merchant_id
      where s.id = store_id and s.is_approved and not s.is_demo
        and m.approval_status = 'approved' and not m.is_demo
    )
  );

create policy products_merchant_read on public.products
  for select to authenticated
  using (public.is_merchant_member(merchant_id));

create policy products_merchant_manage on public.products
  for all to authenticated
  using (public.is_merchant_member(merchant_id))
  with check (
    public.is_merchant_member(merchant_id)
    and exists (
      select 1 from public.stores as s
      where s.id = store_id and s.merchant_id = products.merchant_id
    )
  );

create policy order_groups_customer_read on public.order_groups
  for select to authenticated
  using (
    customer_id = (select auth.uid())
    or public.is_admin()
    or public.is_order_group_merchant_member(id)
  );

create policy orders_participant_read on public.orders
  for select to authenticated
  using (
    public.is_order_group_customer(order_group_id)
    or public.is_merchant_member(merchant_id)
    or public.is_admin()
    or public.is_order_group_rider(order_group_id)
  );

create policy order_items_participant_read on public.order_items
  for select to authenticated
  using (
    exists (
      select 1 from public.orders as o
      where o.id = order_id
        and (
          public.is_merchant_member(o.merchant_id)
          or public.is_order_group_customer(o.order_group_id)
          or public.is_admin()
        )
    )
  );

create policy order_events_participant_read on public.order_events
  for select to authenticated
  using (
    public.is_admin()
    or public.is_order_group_customer(order_group_id)
    or exists (
      select 1 from public.orders as o
      where o.id = order_id and public.is_merchant_member(o.merchant_id)
    )
    or exists (
      select 1 from public.orders as o
      where o.id = order_id and public.is_order_group_rider(o.order_group_id)
    )
  );

create policy payments_customer_read on public.payments
  for select to authenticated
  using (
    public.is_order_group_customer(order_group_id) or public.is_admin()
  );

create policy ledger_participant_read on public.ledger_entries
  for select to authenticated
  using (
    public.is_admin()
    or account_id in (
      select la.id from public.ledger_accounts as la
      join public.merchants as m on la.owner_type = 'merchant' and la.owner_id = m.id
      where public.is_merchant_member(m.id)
    )
    or account_id in (
      select la.id from public.ledger_accounts as la
      join public.riders as r on la.owner_type = 'rider' and la.owner_id = r.id
      where r.user_id = (select auth.uid())
    )
  );

create policy settlements_merchant_read on public.merchant_settlements
  for select to authenticated
  using (public.is_merchant_member(merchant_id) or public.is_admin());

create policy delivery_jobs_participant_read on public.delivery_jobs
  for select to authenticated
  using (public.is_delivery_participant(id));

create policy delivery_stops_participant_read on public.delivery_stops
  for select to authenticated
  using (public.is_delivery_participant(delivery_job_id));

create policy delivery_assignments_participant_read on public.delivery_assignments
  for select to authenticated
  using (public.is_delivery_participant(delivery_job_id));

create policy delivery_proofs_participant_read on public.delivery_proofs
  for select to authenticated
  using (public.is_delivery_participant(delivery_job_id));

create policy notification_outbox_recipient_read on public.notification_outbox
  for select to authenticated
  using (recipient_id = (select auth.uid()) or public.is_admin());

create policy merchant_staff_memberships_participant_read on public.merchant_staff_memberships
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_merchant_owner(merchant_id));

create policy merchant_staff_memberships_admin_manage on public.merchant_staff_memberships
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy merchant_hours_public_read on public.merchant_hours
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.merchants as m
      where m.id = merchant_id and m.approval_status = 'approved' and not m.is_demo
    )
  );

create policy merchant_hours_merchant_manage on public.merchant_hours
  for all to authenticated
  using (public.is_merchant_member(merchant_id))
  with check (public.is_merchant_member(merchant_id));

create policy rider_documents_owner_read on public.rider_documents
  for select to authenticated
  using (
    exists (select 1 from public.riders as r where r.id = rider_id and r.user_id = (select auth.uid()))
    or public.is_admin()
  );

create policy push_devices_owner_manage on public.push_devices
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.user_roles as ur
      where ur.user_id = (select auth.uid()) and ur.role = push_devices.role
    )
  );

create policy financial_settings_admin_read on public.financial_settings
  for select to authenticated
  using (public.is_admin());

create policy delivery_zones_admin_update on public.delivery_zones
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke insert, update, delete, truncate, references, trigger
  on public.order_groups, public.orders, public.order_items, public.payments,
     public.order_events, public.payment_events, public.ledger_entries,
     public.delivery_jobs, public.delivery_stops, public.delivery_assignments,
     public.delivery_proofs, public.delivery_pin_attempts, public.notification_outbox,
     public.audit_logs, public.financial_settings, public.api_rate_limits
  from public, anon, authenticated;

grant select on public.order_groups, public.orders, public.order_items, public.payments,
  public.order_events, public.payment_events, public.ledger_entries,
  public.delivery_jobs, public.delivery_stops, public.delivery_assignments,
  public.delivery_proofs, public.notification_outbox, public.audit_logs
  to authenticated;

revoke insert, update, delete, truncate, references, trigger
  on public.merchants, public.riders
  from public, anon, authenticated;
revoke select on public.merchants from public, anon, authenticated;
grant select on public.merchants to authenticated;
revoke select on public.riders from public, anon, authenticated;
grant select (id, user_id, approval_status, is_online, service_area_id)
  on public.riders to authenticated;
grant select (id, business_name, approval_status, is_demo)
  on public.merchants to anon;
revoke select on public.stores from public, anon, authenticated;
grant select on public.stores to authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.stores from public, anon, authenticated;
grant update (slug, name, category, description, is_open)
  on public.stores to authenticated;
grant select (
  id, merchant_id, slug, name, category, description, is_open, is_approved, is_demo
) on public.stores to anon;

revoke insert, update, delete, truncate, references, trigger
  on public.products from public, anon, authenticated;
grant insert (store_id, merchant_id, category_id, name, description, price_kobo, image_path, is_available),
  update (store_id, merchant_id, category_id, name, description, price_kobo, image_path, is_available),
  delete on public.products to authenticated;

revoke all on public.rider_documents from public, anon, authenticated;
grant select on public.rider_documents to authenticated;

revoke all on public.delivery_jobs from public, anon, authenticated;
grant select (
  id, order_group_id, status, delivery_zone_id, delivery_fee_kobo, created_at, updated_at, delivered_at
) on public.delivery_jobs to authenticated;

revoke all on public.financial_settings from public, anon, authenticated;
grant select on public.financial_settings to authenticated;

revoke insert, update, delete, truncate, references, trigger on public.delivery_zones
  from public, anon, authenticated;
grant select on public.delivery_zones to anon, authenticated;
grant update (name, fee_kobo, distance_band, fee_min_naira, fee_max_naira, is_active, min_order_kobo)
  on public.delivery_zones to authenticated;

revoke insert, update, delete, truncate, references, trigger on public.push_devices
  from public, anon, authenticated;
grant select, insert, update, delete on public.push_devices to authenticated;

revoke insert, update, delete, truncate, references, trigger
  on public.merchant_staff_memberships, public.merchant_hours
  from public, anon, authenticated;
grant select on public.merchant_staff_memberships, public.merchant_hours to authenticated;
grant insert, update, delete on public.merchant_hours to authenticated;
grant select on public.delivery_pin_attempts to authenticated;

revoke all on public.api_rate_limits from public, anon, authenticated;

revoke insert, update, delete, truncate, references, trigger on public.delivery_pin_attempts
  from public, anon, authenticated;
grant select on public.delivery_pin_attempts to authenticated;