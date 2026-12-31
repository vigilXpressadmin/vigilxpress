-- Phase 2: Merchant App additive schema, owner-only bank storage, product-images bucket,
-- unacknowledged order attention flag, onboarding RPC, staff permission tightening, and realtime.

-- 1) Additive merchant contact/profile fields (non-sensitive; bank details live in separate owner-only table)
alter table public.merchants
  add column if not exists category text,
  add column if not exists town text,
  add column if not exists address text,
  add column if not exists phone text,
  add column if not exists whatsapp_number text,
  add column if not exists service_area_id uuid references public.service_areas(id) on delete set null,
  add column if not exists rejection_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.merchants'::regclass
      and conname = 'merchants_town_check'
  ) then
    alter table public.merchants
      add constraint merchants_town_check
      check (town is null or town in ('Ikenne', 'Sagamu', 'Ilisan', 'Iperu', 'Odogbolu'));
  end if;
end;
$$;

-- 2) Additive store operational fields (busy mode, default prep time, contact details)
alter table public.stores
  add column if not exists town text,
  add column if not exists address text,
  add column if not exists phone text,
  add column if not exists whatsapp_number text,
  add column if not exists busy_mode boolean not null default false,
  add column if not exists busy_extra_minutes smallint not null default 15,
  add column if not exists default_prep_minutes smallint not null default 20;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.stores'::regclass
      and conname = 'stores_town_check'
  ) then
    alter table public.stores
      add constraint stores_town_check
      check (town is null or town in ('Ikenne', 'Sagamu', 'Ilisan', 'Iperu', 'Odogbolu'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.stores'::regclass
      and conname = 'stores_busy_extra_minutes_check'
  ) then
    alter table public.stores
      add constraint stores_busy_extra_minutes_check
      check (busy_extra_minutes between 0 and 90);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.stores'::regclass
      and conname = 'stores_default_prep_minutes_check'
  ) then
    alter table public.stores
      add constraint stores_default_prep_minutes_check
      check (default_prep_minutes between 5 and 90);
  end if;
end;
$$;

grant select (
  id, merchant_id, slug, name, category, description, is_open, is_approved, is_demo,
  town, busy_mode, busy_extra_minutes, default_prep_minutes
) on public.stores to anon;

grant update (
  slug, name, category, description, is_open,
  town, address, phone, whatsapp_number, busy_mode, busy_extra_minutes, default_prep_minutes
) on public.stores to authenticated;

-- 3) Owner-only merchant bank details (strictly isolated from merchant_staff)
create table if not exists public.merchant_bank_accounts (
  merchant_id uuid primary key references public.merchants(id) on delete cascade,
  bank_name text not null check (char_length(btrim(bank_name)) between 2 and 120),
  bank_code text,
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name text not null check (char_length(btrim(account_name)) between 2 and 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_updated on public.merchant_bank_accounts;
create trigger set_updated
  before update on public.merchant_bank_accounts
  for each row execute function public.set_updated_at();

alter table public.merchant_bank_accounts enable row level security;

revoke all on public.merchant_bank_accounts from public, anon, authenticated;
grant select, insert, update on public.merchant_bank_accounts to authenticated;

drop policy if exists merchant_bank_accounts_owner_read on public.merchant_bank_accounts;
create policy merchant_bank_accounts_owner_read
  on public.merchant_bank_accounts
  for select
  to authenticated
  using (public.is_merchant_owner(merchant_id));

drop policy if exists merchant_bank_accounts_owner_insert on public.merchant_bank_accounts;
create policy merchant_bank_accounts_owner_insert
  on public.merchant_bank_accounts
  for insert
  to authenticated
  with check (public.is_merchant_owner(merchant_id));

drop policy if exists merchant_bank_accounts_owner_update on public.merchant_bank_accounts;
create policy merchant_bank_accounts_owner_update
  on public.merchant_bank_accounts
  for update
  to authenticated
  using (public.is_merchant_owner(merchant_id))
  with check (public.is_merchant_owner(merchant_id));

-- 4) Additive merchant workflow metadata on orders
alter table public.orders
  add column if not exists paid_at timestamptz,
  add column if not exists accepted_at timestamptz,
  add column if not exists prep_time_minutes smallint,
  add column if not exists rejected_reason text,
  add column if not exists needs_attention boolean not null default false,
  add column if not exists attention_flagged_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_prep_time_minutes_check'
  ) then
    alter table public.orders
      add constraint orders_prep_time_minutes_check
      check (prep_time_minutes is null or prep_time_minutes between 5 and 120);
  end if;
end;
$$;

update public.orders
set paid_at = coalesce(paid_at, updated_at, created_at)
where status = 'paid' and paid_at is null;

create or replace function public.orders_record_paid_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    new.paid_at := coalesce(new.paid_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists orders_record_paid_at on public.orders;
create trigger orders_record_paid_at
  before update of status on public.orders
  for each row execute function public.orders_record_paid_at();

revoke all on function public.orders_record_paid_at() from public, anon, authenticated;

create index if not exists orders_merchant_status_idx
  on public.orders (merchant_id, status, created_at desc);

create index if not exists orders_needs_attention_idx
  on public.orders (needs_attention, paid_at)
  where status = 'paid';

-- 5) Tighten staff vs owner RLS boundaries
-- Staff CANNOT read ledger entries (earnings) or settlements
drop policy if exists ledger_participant_read on public.ledger_entries;
create policy ledger_participant_read
  on public.ledger_entries
  for select
  to authenticated
  using (
    public.is_admin()
    or account_id in (
      select la.id from public.ledger_accounts as la
      join public.merchants as m on la.owner_type = 'merchant' and la.owner_id = m.id
      where public.is_merchant_owner(m.id)
    )
    or account_id in (
      select la.id from public.ledger_accounts as la
      join public.riders as r on la.owner_type = 'rider' and la.owner_id = r.id
      where r.user_id = (select auth.uid())
    )
  );

drop policy if exists settlements_merchant_read on public.merchant_settlements;
create policy settlements_merchant_read
  on public.merchant_settlements
  for select
  to authenticated
  using (public.is_merchant_owner(merchant_id) or public.is_admin());

-- Staff CANNOT edit store profile/settings, merchant hours, or full product catalog directly
drop policy if exists stores_merchant_update on public.stores;
create policy stores_merchant_update
  on public.stores
  for update
  to authenticated
  using (public.is_merchant_owner(merchant_id))
  with check (public.is_merchant_owner(merchant_id));

drop policy if exists merchant_hours_merchant_manage on public.merchant_hours;
create policy merchant_hours_merchant_manage
  on public.merchant_hours
  for all
  to authenticated
  using (public.is_merchant_owner(merchant_id))
  with check (public.is_merchant_owner(merchant_id));

drop policy if exists products_merchant_manage on public.products;
create policy products_merchant_manage
  on public.products
  for all
  to authenticated
  using (public.is_merchant_owner(merchant_id))
  with check (
    public.is_merchant_owner(merchant_id)
    and exists (
      select 1 from public.stores as s
      where s.id = store_id and s.merchant_id = products.merchant_id
    )
  );

-- Allow merchant owners to update only safe contact fields on their own merchants row
grant update (category, town, address, phone, whatsapp_number, service_area_id)
  on public.merchants to authenticated;

drop policy if exists merchants_owner_update on public.merchants;
create policy merchants_owner_update
  on public.merchants
  for update
  to authenticated
  using (public.is_merchant_owner(id))
  with check (public.is_merchant_owner(id));

-- Staff-safe RPC for toggling sold-out status ONLY (never alters price, name, or approval)
create or replace function public.set_product_availability(
  p_product_id uuid,
  p_is_available boolean
)
returns public.products
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product public.products%rowtype;
begin
  if p_product_id is null or p_is_available is null then
    raise exception 'Product ID and availability value are required' using errcode = '22023';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'Product not found' using errcode = 'P0002';
  end if;

  if not public.is_merchant_member(v_product.merchant_id) then
    raise exception 'You do not have permission to update this product' using errcode = '42501';
  end if;

  update public.products
  set is_available = p_is_available,
      updated_at = now()
  where id = p_product_id
  returning * into v_product;

  return v_product;
end;
$$;

revoke all on function public.set_product_availability(uuid, boolean) from public, anon;
grant execute on function public.set_product_availability(uuid, boolean) to authenticated, service_role;

-- 6) Enhance transition_order to record prep_time_minutes, accepted_at, rejected_reason,
-- clear needs_attention on accept, and block unapproved merchants from acting on orders.
create or replace function public.transition_order(
  p_order_id uuid,
  p_to_status text,
  p_metadata jsonb default '{}'::jsonb
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_to text;
  v_from text;
  v_actor uuid := (select auth.uid());
  v_is_system boolean := coalesce((select auth.jwt() ->> 'role') = 'service_role', false);
  v_is_admin boolean := public.is_admin();
  v_is_merchant boolean;
  v_is_merchant_approved boolean;
  v_is_rider boolean;
  v_prep_minutes smallint;
  v_reject_reason text;
begin
  if p_to_status is null then
    raise exception 'An order status is required' using errcode = '22023';
  end if;
  v_to := case upper(p_to_status)
    when 'MERCHANT_ACCEPTED' then 'accepted'
    when 'REJECTED' then 'refund_pending'
    when 'ARRIVING' then 'in_transit'
    else lower(p_to_status)
  end;
  if v_to not in ('paid', 'accepted', 'refund_pending', 'preparing', 'ready_for_pickup',
                  'rider_assigned', 'picked_up', 'in_transit', 'cancelled', 'refunded') then
    raise exception 'Unsupported order status transition target' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  v_is_merchant := public.is_merchant_member(v_order.merchant_id);
  select exists (
    select 1 from public.merchants as m
    where m.id = v_order.merchant_id and m.approval_status = 'approved'
  ) into v_is_merchant_approved;

  v_is_rider := exists (
    select 1
    from public.delivery_jobs as dj
    join public.delivery_assignments as da on da.delivery_job_id = dj.id
    join public.riders as r on r.id = da.rider_id
    where dj.order_group_id = v_order.order_group_id
      and r.user_id = v_actor
      and da.status = 'accepted'
  );

  if v_to = 'paid' then
    if not v_is_system then
      raise exception 'Only verified payment processing can mark an order paid'
        using errcode = '42501';
    end if;
  elsif v_to = 'accepted' then
    if v_order.status <> 'paid' or not v_is_merchant then
      raise exception 'Only the order merchant can accept a paid order' using errcode = '42501';
    end if;
    if not v_is_merchant_approved and not v_is_admin then
      raise exception 'Merchant account must be approved before accepting orders' using errcode = '42501';
    end if;
    if p_metadata ? 'prep_time_minutes' and (p_metadata ->> 'prep_time_minutes') ~ '^[0-9]+$' then
      v_prep_minutes := (p_metadata ->> 'prep_time_minutes')::smallint;
      if v_prep_minutes < 5 or v_prep_minutes > 120 then
        raise exception 'Preparation time must be between 5 and 120 minutes' using errcode = '22023';
      end if;
    end if;
  elsif v_to = 'refund_pending' then
    if v_order.status <> 'paid' or not v_is_merchant then
      raise exception 'Only the order merchant can reject a newly paid order' using errcode = '42501';
    end if;
    if not v_is_merchant_approved and not v_is_admin then
      raise exception 'Merchant account must be approved before rejecting orders' using errcode = '42501';
    end if;
    v_reject_reason := nullif(left(btrim(coalesce(p_metadata ->> 'reason', '')), 200), '');
  elsif v_to = 'preparing' then
    if v_order.status <> 'accepted' or not v_is_merchant then
      raise exception 'Only the order merchant can start preparation' using errcode = '42501';
    end if;
    if not v_is_merchant_approved and not v_is_admin then
      raise exception 'Merchant account must be approved before updating orders' using errcode = '42501';
    end if;
  elsif v_to = 'ready_for_pickup' then
    if v_order.status <> 'preparing' or not v_is_merchant then
      raise exception 'Only the order merchant can mark it ready' using errcode = '42501';
    end if;
    if not v_is_merchant_approved and not v_is_admin then
      raise exception 'Merchant account must be approved before updating orders' using errcode = '42501';
    end if;
  elsif v_to = 'rider_assigned' then
    if v_order.status <> 'ready_for_pickup' or not (v_is_system or v_is_admin) then
      raise exception 'Only dispatch or an administrator can assign the rider' using errcode = '42501';
    end if;
  elsif v_to = 'picked_up' then
    if v_order.status <> 'rider_assigned' or not v_is_rider then
      raise exception 'Only the assigned rider can confirm pickup' using errcode = '42501';
    end if;
  elsif v_to = 'in_transit' then
    if v_order.status <> 'picked_up' or not v_is_rider then
      raise exception 'Only the assigned rider can mark the delivery in transit' using errcode = '42501';
    end if;
  elsif v_to = 'cancelled' then
    if v_order.status <> 'payment_pending' or (v_actor is distinct from (
      select g.customer_id from public.order_groups as g where g.id = v_order.order_group_id
    )) then
      if not v_is_admin then
        raise exception 'Order cannot be cancelled by this user at this stage' using errcode = '42501';
      end if;
    end if;
  elsif v_to = 'refunded' then
    if not v_is_admin then
      raise exception 'Only an administrator can mark an order refunded' using errcode = '42501';
    end if;
  end if;

  v_from := v_order.status;
  perform pg_catalog.set_config('vigilxpress.allow_order_status_change', 'yes', true);
  update public.orders
  set status = v_to,
      paid_at = case when v_to = 'paid' then coalesce(paid_at, now()) else paid_at end,
      accepted_at = case when v_to = 'accepted' then now() else accepted_at end,
      prep_time_minutes = case when v_to = 'accepted' then coalesce(v_prep_minutes, prep_time_minutes, 20) else prep_time_minutes end,
      rejected_reason = case when v_to = 'refund_pending' then coalesce(v_reject_reason, rejected_reason) else rejected_reason end,
      needs_attention = case when v_to in ('accepted', 'refund_pending') then false else needs_attention end,
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  insert into public.order_events (
    order_id, order_group_id, from_status, to_status, actor_id, metadata
  )
  values (
    v_order.id, v_order.order_group_id, v_from, v_to, v_actor,
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('requested_status', p_to_status)
  );
  return v_order;
end;
$$;

revoke all on function public.transition_order(uuid, text, jsonb) from public, anon;
grant execute on function public.transition_order(uuid, text, jsonb) to authenticated, service_role;

-- 7) Idempotent 60-second unacknowledged order attention marker for Phase 4 push & admin
create or replace function public.flag_order_needs_attention(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_actor uuid := (select auth.uid());
  v_is_system boolean := coalesce((select auth.jwt() ->> 'role') = 'service_role', false);
  v_is_admin boolean := public.is_admin();
  v_paid_time timestamptz;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  if not (v_is_system or v_is_admin or public.is_merchant_member(v_order.merchant_id)) then
    raise exception 'You do not have permission to flag this order' using errcode = '42501';
  end if;

  if v_order.status <> 'paid' or v_order.needs_attention then
    return v_order;
  end if;

  v_paid_time := coalesce(v_order.paid_at, v_order.updated_at, v_order.created_at);
  if now() - v_paid_time < interval '60 seconds' then
    return v_order;
  end if;

  update public.orders
  set needs_attention = true,
      attention_flagged_at = now(),
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  insert into public.order_events (
    order_id, order_group_id, from_status, to_status, actor_id, metadata
  )
  values (
    v_order.id, v_order.order_group_id, 'paid', 'paid', v_actor,
    jsonb_build_object(
      'event', 'needs_attention',
      'reason', 'unacknowledged_60s',
      'paid_at', v_paid_time
    )
  );

  return v_order;
end;
$$;

revoke all on function public.flag_order_needs_attention(uuid) from public, anon;
grant execute on function public.flag_order_needs_attention(uuid) to authenticated, service_role;

-- 8) Merchant onboarding RPC (owner role only; always sets pending status until admin approves)
create or replace function public.submit_merchant_onboarding(
  p_business_name text,
  p_category text,
  p_town text,
  p_address text,
  p_phone text,
  p_whatsapp_number text,
  p_hours jsonb,
  p_bank_name text,
  p_bank_code text,
  p_account_number text,
  p_account_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_merchant public.merchants%rowtype;
  v_store public.stores%rowtype;
  v_service_area_id uuid;
  v_slug text;
  v_hour jsonb;
  v_day smallint;
  v_is_closed boolean;
  v_opens time;
  v_closes time;
  v_ref_code text;
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;

  -- Merchant staff cannot onboard a business or submit owner bank details
  if exists (
    select 1 from public.user_roles as ur
    where ur.user_id = v_user_id and ur.role = 'merchant_staff'
  ) and not exists (
    select 1 from public.user_roles as ur
    where ur.user_id = v_user_id and ur.role = 'merchant'
  ) then
    raise exception 'Only a business owner can submit merchant onboarding and bank details'
      using errcode = '42501';
  end if;

  if p_business_name is null or char_length(btrim(p_business_name)) not between 2 and 120 then
    raise exception 'Enter a valid business name (2 to 120 characters)' using errcode = '22023';
  end if;
  if p_category is null or char_length(btrim(p_category)) not between 2 and 60 then
    raise exception 'Choose a business category' using errcode = '22023';
  end if;
  if p_town is null or p_town not in ('Ikenne', 'Sagamu', 'Ilisan', 'Iperu', 'Odogbolu') then
    raise exception 'Choose one of the supported Ogun State towns' using errcode = '22023';
  end if;
  if p_address is null or char_length(btrim(p_address)) not between 5 and 300 then
    raise exception 'Enter your full store address' using errcode = '22023';
  end if;
  if p_phone is null or char_length(btrim(p_phone)) not between 7 and 24 then
    raise exception 'Enter a valid phone number' using errcode = '22023';
  end if;
  if p_whatsapp_number is null or char_length(btrim(p_whatsapp_number)) not between 7 and 24 then
    raise exception 'Enter a valid WhatsApp number' using errcode = '22023';
  end if;
  if p_bank_name is null or char_length(btrim(p_bank_name)) not between 2 and 120 then
    raise exception 'Enter your bank name' using errcode = '22023';
  end if;
  if p_account_number is null or p_account_number !~ '^[0-9]{10}$' then
    raise exception 'Account number must be 10 digits' using errcode = '22023';
  end if;
  if p_account_name is null or char_length(btrim(p_account_name)) not between 2 and 160 then
    raise exception 'Enter the account name' using errcode = '22023';
  end if;

  select sa.id into v_service_area_id
  from public.service_areas as sa
  where lower(sa.city) = lower(p_town)
    and sa.is_active
  limit 1;

  select * into v_merchant
  from public.merchants
  where owner_id = v_user_id
  order by created_at asc
  limit 1
  for update;

  if not found then
    insert into public.merchants (
      owner_id, business_name, approval_status, category, town,
      address, phone, whatsapp_number, service_area_id, is_demo
    )
    values (
      v_user_id, btrim(p_business_name), 'pending', btrim(p_category), p_town,
      btrim(p_address), btrim(p_phone), btrim(p_whatsapp_number), v_service_area_id, false
    )
    returning * into v_merchant;
  else
    -- Approved merchants keep approval_status; pending/rejected stay pending on resubmit
    update public.merchants
    set business_name = btrim(p_business_name),
        category = btrim(p_category),
        town = p_town,
        address = btrim(p_address),
        phone = btrim(p_phone),
        whatsapp_number = btrim(p_whatsapp_number),
        service_area_id = v_service_area_id,
        approval_status = case
          when approval_status = 'approved' then 'approved'
          when approval_status = 'suspended' then 'suspended'
          else 'pending'
        end,
        rejection_reason = case
          when approval_status = 'rejected' then null
          else rejection_reason
        end,
        updated_at = now()
    where id = v_merchant.id
    returning * into v_merchant;
  end if;

  select * into v_store
  from public.stores
  where merchant_id = v_merchant.id
  order by created_at asc
  limit 1
  for update;

  if not found then
    v_slug := regexp_replace(lower(btrim(p_business_name)), '[^a-z0-9]+', '-', 'g');
    v_slug := trim(both '-' from v_slug);
    if v_slug = '' then
      v_slug := 'store';
    end if;
    v_slug := v_slug || '-' || substr(replace(v_merchant.id::text, '-', ''), 1, 6);

    insert into public.stores (
      merchant_id, owner_id, slug, name, category, description,
      town, address, phone, whatsapp_number, is_open, is_approved, is_demo
    )
    values (
      v_merchant.id, v_user_id, v_slug, btrim(p_business_name), btrim(p_category), '',
      p_town, btrim(p_address), btrim(p_phone), btrim(p_whatsapp_number),
      false, false, false
    )
    returning * into v_store;
  else
    update public.stores
    set name = btrim(p_business_name),
        category = btrim(p_category),
        town = p_town,
        address = btrim(p_address),
        phone = btrim(p_phone),
        whatsapp_number = btrim(p_whatsapp_number),
        updated_at = now()
    where id = v_store.id
    returning * into v_store;
  end if;

  if jsonb_typeof(p_hours) = 'array' then
    for v_hour in select value from jsonb_array_elements(p_hours)
    loop
      v_day := (v_hour ->> 'day_of_week')::smallint;
      if v_day not between 0 and 6 then
        raise exception 'Opening hours day_of_week must be between 0 and 6' using errcode = '22023';
      end if;
      v_is_closed := coalesce((v_hour ->> 'is_closed')::boolean, false);
      if v_is_closed then
        v_opens := null;
        v_closes := null;
      else
        v_opens := nullif(btrim(coalesce(v_hour ->> 'opens_at', '')), '')::time;
        v_closes := nullif(btrim(coalesce(v_hour ->> 'closes_at', '')), '')::time;
        if v_opens is null or v_closes is null then
          raise exception 'Open days must include opening and closing times' using errcode = '22023';
        end if;
      end if;

      insert into public.merchant_hours (merchant_id, day_of_week, opens_at, closes_at, is_closed, is_demo)
      values (v_merchant.id, v_day, v_opens, v_closes, v_is_closed, false)
      on conflict (merchant_id, day_of_week) do update
      set opens_at = excluded.opens_at,
          closes_at = excluded.closes_at,
          is_closed = excluded.is_closed;
    end loop;
  end if;

  insert into public.merchant_bank_accounts (
    merchant_id, bank_name, bank_code, account_number, account_name
  )
  values (
    v_merchant.id, btrim(p_bank_name), nullif(btrim(coalesce(p_bank_code, '')), ''),
    p_account_number, btrim(p_account_name)
  )
  on conflict (merchant_id) do update
  set bank_name = excluded.bank_name,
      bank_code = excluded.bank_code,
      account_number = excluded.account_number,
      account_name = excluded.account_name,
      updated_at = now();

  if v_merchant.approval_status = 'pending' then
    update public.profiles
    set requested_role = 'merchant',
        approval_status = 'pending'
    where id = v_user_id
      and not exists (
        select 1 from public.user_roles as ur
        where ur.user_id = v_user_id and ur.role = 'merchant'
      );

    if not exists (
      select 1 from public.partner_applications as pa
      where pa.user_id = v_user_id and pa.type = 'merchant'
    ) then
      v_ref_code := 'VX-MER-' || translate(upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)), '01IO', '2345');
      insert into public.partner_applications (
        ref_code, type, status, full_name, phone, email, community, details,
        source, page_path, user_id
      )
      select
        v_ref_code, 'merchant', 'pending',
        coalesce(nullif(btrim(pr.full_name), ''), btrim(p_business_name)),
        btrim(p_phone),
        coalesce(nullif(btrim(pr.email), ''), 'pending@vigilxpress.local'),
        p_town,
        jsonb_build_object(
          'business_name', btrim(p_business_name),
          'category', btrim(p_category),
          'town', p_town,
          'address', btrim(p_address),
          'whatsapp_number', btrim(p_whatsapp_number),
          'merchant_id', v_merchant.id,
          'store_id', v_store.id
        ),
        'merchant_onboarding',
        '/merchant',
        v_user_id
      from public.profiles as pr
      where pr.id = v_user_id;
    end if;
  end if;

  return jsonb_build_object(
    'merchant_id', v_merchant.id,
    'store_id', v_store.id,
    'approval_status', v_merchant.approval_status
  );
end;
$$;

revoke all on function public.submit_merchant_onboarding(
  text, text, text, text, text, text, jsonb, text, text, text, text
) from public, anon;
grant execute on function public.submit_merchant_onboarding(
  text, text, text, text, text, text, jsonb, text, text, text, text
) to authenticated;

-- 9) Supabase Storage bucket for product images (public read, merchant-owner folder write)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  1048576,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists product_images_public_read on storage.objects;
create policy product_images_public_read
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'product-images');

drop policy if exists product_images_owner_insert on storage.objects;
create policy product_images_owner_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'product-images'
    and cardinality(storage.foldername(name)) >= 1
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_merchant_owner(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists product_images_owner_update on storage.objects;
create policy product_images_owner_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'product-images'
    and cardinality(storage.foldername(name)) >= 1
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_merchant_owner(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'product-images'
    and cardinality(storage.foldername(name)) >= 1
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_merchant_owner(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists product_images_owner_delete on storage.objects;
create policy product_images_owner_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'product-images'
    and cardinality(storage.foldername(name)) >= 1
    and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_merchant_owner(((storage.foldername(name))[1])::uuid)
  );

-- 10) Enable Supabase Realtime on public.orders for live merchant order alerts
do $$
begin
  alter publication supabase_realtime add table public.orders;
exception
  when duplicate_object then null;
  when undefined_object then null;
end;
$$;
