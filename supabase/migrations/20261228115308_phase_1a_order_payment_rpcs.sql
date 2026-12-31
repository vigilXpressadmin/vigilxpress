-- Atomic order/payment workflows. All status changes are function-only.

alter table public.payments
  add column if not exists method text not null default 'paystack';

alter table public.delivery_jobs
  add column if not exists delivered_at timestamptz;

create or replace function public.guard_order_status_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status
     and current_setting('vigilxpress.allow_order_status_change', true) is distinct from 'yes' then
    raise exception 'Order status may only be changed through approved workflow functions'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_status_guard on public.orders;
create trigger orders_status_guard
before update of status on public.orders
for each row execute function public.guard_order_status_update();

revoke all on function public.guard_order_status_update() from public, anon, authenticated;

create or replace function public.consume_api_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_bucket is null or length(p_bucket) not between 1 and 200
     or p_limit < 1 or p_limit > 1000
     or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Rate-limit parameters are invalid' using errcode = '22023';
  end if;

  insert into public.api_rate_limits (bucket, window_started_at, request_count, updated_at)
  values (p_bucket, now(), 1, now())
  on conflict (bucket) do update
  set window_started_at = case
        when public.api_rate_limits.window_started_at
          <= now() - make_interval(secs => p_window_seconds)
        then now()
        else public.api_rate_limits.window_started_at
      end,
      request_count = case
        when public.api_rate_limits.window_started_at
          <= now() - make_interval(secs => p_window_seconds)
        then 1
        else least(public.api_rate_limits.request_count + 1, p_limit + 1)
      end,
      updated_at = now()
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_api_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_api_rate_limit(text, integer, integer) to service_role;

create or replace function public.create_checkout_order(
  p_customer_id uuid,
  p_address jsonb,
  p_items jsonb,
  p_distance_band text
)
returns table (
  order_group_id uuid,
  payment_id uuid,
  reference text,
  amount_kobo integer,
  currency text,
  delivery_fee_kobo integer,
  service_fee_kobo integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group_id uuid := gen_random_uuid();
  v_payment_id uuid := gen_random_uuid();
  v_reference text := 'VX-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 24));
  v_area_id uuid;
  v_zone_id uuid;
  v_subtotal integer;
  v_delivery_fee integer;
  v_service_fee integer;
  v_total integer;
  v_item_count integer;
  v_store_count integer;
  v_item jsonb;
  v_product record;
  v_order_id uuid;
  v_order_subtotal integer;
begin
  if p_customer_id is null or not exists (
    select 1 from public.profiles as pr where pr.id = p_customer_id
  ) then
    raise exception 'A valid customer profile is required' using errcode = '22023';
  end if;
  if jsonb_typeof(p_address) is distinct from 'object'
     or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'A delivery address and at least one cart item are required'
      using errcode = '22023';
  end if;
  if p_distance_band not in ('within_3km', '3_to_6km', 'town_to_town') then
    raise exception 'Invalid delivery distance band' using errcode = '22023';
  end if;

  select sa.id into v_area_id
  from public.service_areas as sa
  where lower(sa.city) = lower(btrim(p_address ->> 'city'))
    and lower(sa.state) in ('ogun', '')
    and sa.is_active
  order by case when lower(sa.state) = 'ogun' then 0 else 1 end
  limit 1;
  if v_area_id is null then
    raise exception 'Delivery is not currently available in that town'
      using errcode = '22023';
  end if;

  select dz.id, dz.fee_min_naira * 100
    into v_zone_id, v_delivery_fee
  from public.delivery_zones as dz
  where dz.service_area_id = v_area_id
    and dz.distance_band = p_distance_band
    and dz.is_active
  limit 1;
  if v_zone_id is null or v_delivery_fee is null then
    raise exception 'No delivery fee is configured for that town and distance band'
      using errcode = '22023';
  end if;

  select count(*), count(distinct p.store_id), coalesce(sum(p.price_kobo * x.quantity), 0)
    into v_item_count, v_store_count, v_subtotal
  from jsonb_array_elements(p_items) as input(item)
  cross join lateral (
    select (input.item ->> 'quantity')::integer as quantity
  ) as x
  join public.products as p
    on p.id = (input.item ->> 'productId')::uuid
   and p.is_available
   and not p.is_demo
  join public.stores as s on s.id = p.store_id and s.is_approved and not s.is_demo
  join public.merchants as m on m.id = s.merchant_id
    and m.approval_status = 'approved' and not m.is_demo;

  if v_item_count <> jsonb_array_length(p_items) then
    raise exception 'One or more cart items are unavailable'
      using errcode = '22023';
  end if;
  if v_store_count < 1 then
    raise exception 'Cart has no eligible store items' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as input(item)
    where coalesce((input.item ->> 'quantity')::integer, 0) not between 1 and 50
  ) then
    raise exception 'Item quantity must be between 1 and 50' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_items) as input(item)
    join public.products as p on p.id = (input.item ->> 'productId')::uuid
    group by p.merchant_id
    having count(distinct p.store_id) > 1
  ) then
    raise exception 'A merchant may only contribute one store per checkout'
      using errcode = '22023';
  end if;

  select (fs.value ->> 'amount')::integer * 100
    into v_service_fee
  from public.financial_settings as fs
  where fs.key = 'service_fee_naira';
  if v_service_fee is null or v_service_fee < 0 then
    raise exception 'Service fee setting is missing or invalid';
  end if;
  v_total := v_subtotal + v_delivery_fee + v_service_fee;

  insert into public.order_groups (
    id, customer_id, status, idempotency_key, delivery_address,
    payable_kobo, currency, delivery_fee_kobo, service_fee_kobo
  )
  values (
    v_group_id, p_customer_id, 'payment_pending',
    'checkout:' || v_group_id::text, p_address,
    v_total, 'NGN', v_delivery_fee, v_service_fee
  );

  for v_product in
    select p.merchant_id, p.store_id, sum(p.price_kobo * (input.item ->> 'quantity')::integer)::integer as subtotal
    from jsonb_array_elements(p_items) as input(item)
    join public.products as p on p.id = (input.item ->> 'productId')::uuid
    group by p.merchant_id, p.store_id
  loop
    v_order_id := gen_random_uuid();
    v_order_subtotal := v_product.subtotal;
    insert into public.orders (
      id, order_group_id, merchant_id, store_id, status, subtotal_kobo, is_demo
    )
    values (
      v_order_id, v_group_id, v_product.merchant_id, v_product.store_id,
      'payment_pending', v_order_subtotal, false
    );

    for v_item in select value from jsonb_array_elements(p_items)
    loop
      select p.id, p.name, p.price_kobo, p.store_id
        into v_product
      from public.products as p
      where p.id = (v_item ->> 'productId')::uuid;
      if v_product.store_id = (
        select o.store_id from public.orders as o where o.id = v_order_id
      ) then
        insert into public.order_items (
          order_id, product_id, name_snapshot, unit_price_kobo, quantity, total_kobo
        )
        values (
          v_order_id, v_product.id, v_product.name, v_product.price_kobo,
          (v_item ->> 'quantity')::integer,
          v_product.price_kobo * (v_item ->> 'quantity')::integer
        );
      end if;
    end loop;
  end loop;

  insert into public.payments (
    id, order_group_id, provider, method, reference, amount_kobo,
    currency, status, idempotency_key
  )
  values (
    v_payment_id, v_group_id, 'paystack', 'paystack', v_reference,
    v_total, 'NGN', 'initialized', 'pay:' || v_reference
  );

  return query select v_group_id, v_payment_id, v_reference, v_total, 'NGN'::text,
    v_delivery_fee, v_service_fee;
end;
$$;

revoke all on function public.create_checkout_order(uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.create_checkout_order(uuid, jsonb, jsonb, text) to service_role;

create or replace function public.mark_payment_success(
  p_reference text,
  p_amount_kobo integer,
  p_currency text,
  p_provider_event_id text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments%rowtype;
  v_group public.order_groups%rowtype;
  v_order public.orders%rowtype;
  v_job_id uuid;
  v_zone_id uuid;
  v_pin text;
  v_random bytea;
  v_event_key text;
begin
  select * into v_payment
  from public.payments
  where reference = p_reference
  for update;
  if not found then
    raise exception 'Payment reference not found' using errcode = 'P0002';
  end if;
  if p_amount_kobo is distinct from v_payment.amount_kobo
     or p_currency is distinct from v_payment.currency
     or p_currency <> 'NGN' then
    raise exception 'Payment amount or currency does not match the stored payment'
      using errcode = '22023';
  end if;
  if v_payment.status = 'paid' then
    return jsonb_build_object('status', 'already_processed', 'order_group_id', v_payment.order_group_id);
  end if;
  if v_payment.status not in ('initialized', 'pending') then
    raise exception 'Payment is not in a verifiable state' using errcode = '22023';
  end if;
  if p_provider_event_id is not null and exists (
    select 1 from public.payment_events as pe where pe.provider_event_id = p_provider_event_id
  ) then
    return jsonb_build_object('status', 'already_processed', 'order_group_id', v_payment.order_group_id);
  end if;

  select * into v_group
  from public.order_groups
  where id = v_payment.order_group_id
  for update;
  if not found then
    raise exception 'Payment order group not found' using errcode = 'P0002';
  end if;
  select dz.id into v_zone_id
  from public.delivery_zones as dz
  join public.service_areas as sa on sa.id = dz.service_area_id
  where lower(sa.city) = lower(v_group.delivery_address ->> 'city')
    and dz.fee_min_naira * 100 = v_group.delivery_fee_kobo
    and dz.is_active
  order by dz.distance_band
  limit 1;
  if v_zone_id is null then
    raise exception 'No active delivery zone matches the stored order fee';
  end if;

  if not exists (
    select 1 from public.orders as o
    where o.order_group_id = v_group.id and o.status = 'payment_pending'
  ) then
    raise exception 'No pending orders exist for this payment';
  end if;

  update public.payments
  set status = 'paid', verified_at = now(), updated_at = now()
  where id = v_payment.id;

  update public.order_groups
  set status = 'paid', updated_at = now()
  where id = v_group.id;

  perform pg_catalog.set_config('vigilxpress.allow_order_status_change', 'yes', true);
  for v_order in
    select * from public.orders
    where order_group_id = v_group.id and status = 'payment_pending'
    for update
  loop
    update public.orders
    set status = 'paid', updated_at = now()
    where id = v_order.id;

    insert into public.order_events (
      order_id, order_group_id, from_status, to_status, actor_id, metadata
    )
    values (
      v_order.id, v_group.id, 'payment_pending', 'paid', null,
      jsonb_build_object('payment_reference', p_reference, 'source', 'verified_payment')
    );
  end loop;

  v_random := public.gen_random_bytes(4);
  v_pin := lpad((
    (
      (get_byte(v_random, 0)::bigint << 24) +
      (get_byte(v_random, 1)::bigint << 16) +
      (get_byte(v_random, 2)::bigint << 8) +
      get_byte(v_random, 3)::bigint
    ) % 10000
  )::text, 4, '0');
  select id into v_job_id
  from public.delivery_jobs
  where order_group_id = v_group.id
  order by created_at
  limit 1
  for update;

  if v_job_id is null then
    insert into public.delivery_jobs (
      order_group_id, status, customer_delivery_pin_hash,
      delivery_zone_id, delivery_fee_kobo
    )
    values (
      v_group.id, 'pending_assignment', public.crypt(v_pin, public.gen_salt('bf')),
      v_zone_id,
      v_group.delivery_fee_kobo
    )
    returning id into v_job_id;
  else
    update public.delivery_jobs
    set customer_delivery_pin_hash = public.crypt(v_pin, public.gen_salt('bf')),
        delivery_fee_kobo = v_group.delivery_fee_kobo,
        pin_attempts = 0,
        pin_locked_until = null,
        pin_revealed_at = null,
        delivery_zone_id = v_zone_id
    where id = v_job_id;
  end if;

  v_event_key := coalesce(p_provider_event_id, 'verify:' || p_reference);
  insert into public.payment_events (
    payment_id, provider_event_id, event_type, payload
  )
  values (
    v_payment.id, v_event_key, 'payment.verified', coalesce(p_payload, '{}'::jsonb)
  )
  on conflict (provider_event_id) do nothing;

  return jsonb_build_object(
    'status', 'paid',
    'order_group_id', v_group.id,
    'delivery_job_id', v_job_id
  );
end;
$$;

revoke all on function public.mark_payment_success(text, integer, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.mark_payment_success(text, integer, text, text, jsonb) to service_role;

create or replace function public.customer_get_delivery_pin(
  p_order_group_id uuid,
  p_customer_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group public.order_groups%rowtype;
  v_job public.delivery_jobs%rowtype;
  v_pin text;
  v_random bytea;
begin
  select * into v_group
  from public.order_groups
  where id = p_order_group_id and customer_id = p_customer_id
  for update;
  if not found then
    raise exception 'Order not found for this customer' using errcode = '42501';
  end if;
  if v_group.status not in ('paid', 'partially_refunded') then
    raise exception 'PIN is available only for a paid order';
  end if;
  select * into v_job
  from public.delivery_jobs
  where order_group_id = v_group.id
  order by created_at
  limit 1
  for update;
  if not found or v_job.status = 'delivered' then
    raise exception 'Delivery PIN is unavailable';
  end if;
  if v_job.pin_revealed_at is not null or v_job.pin_attempts > 0
     or (v_job.pin_locked_until is not null and v_job.pin_locked_until > now()) then
    return null;
  end if;

  v_random := public.gen_random_bytes(4);
  v_pin := lpad((
    (
      (get_byte(v_random, 0)::bigint << 24) +
      (get_byte(v_random, 1)::bigint << 16) +
      (get_byte(v_random, 2)::bigint << 8) +
      get_byte(v_random, 3)::bigint
    ) % 10000
  )::text, 4, '0');
  update public.delivery_jobs
  set customer_delivery_pin_hash = public.crypt(v_pin, public.gen_salt('bf')),
      pin_revealed_at = now()
  where id = v_job.id;
  return v_pin;
end;
$$;

revoke all on function public.customer_get_delivery_pin(uuid, uuid) from public, anon, authenticated;
grant execute on function public.customer_get_delivery_pin(uuid, uuid) to service_role;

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
  v_is_rider boolean;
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
  elsif v_to = 'refund_pending' then
    if v_order.status <> 'paid' or not v_is_merchant then
      raise exception 'Only the order merchant can reject a newly paid order' using errcode = '42501';
    end if;
  elsif v_to = 'preparing' then
    if v_order.status <> 'accepted' or not v_is_merchant then
      raise exception 'Only the order merchant can start preparation' using errcode = '42501';
    end if;
  elsif v_to = 'ready_for_pickup' then
    if v_order.status <> 'preparing' or not v_is_merchant then
      raise exception 'Only the order merchant can mark it ready' using errcode = '42501';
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
  set status = v_to, updated_at = now()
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

create or replace function public.accept_delivery_offer(p_delivery_job_id uuid)
returns public.delivery_assignments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_rider public.riders%rowtype;
  v_job public.delivery_jobs%rowtype;
  v_offer public.delivery_assignments%rowtype;
  v_order public.orders%rowtype;
begin
  select * into v_rider
  from public.riders as r
  where r.user_id = v_user_id and r.approval_status = 'approved' and r.is_online
  for update;
  if not found then
    raise exception 'An approved online rider account is required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.user_roles as ur
    where ur.user_id = v_user_id and ur.role = 'rider'
  ) then
    raise exception 'Rider role is required' using errcode = '42501';
  end if;

  select * into v_job
  from public.delivery_jobs as dj
  where dj.id = p_delivery_job_id and dj.status = 'pending_assignment'
  for update;
  if not found then
    raise exception 'Delivery offer is no longer available' using errcode = 'P0002';
  end if;

  if v_job.delivery_zone_id is null or not exists (
    select 1 from public.delivery_zones as dz
    where dz.id = v_job.delivery_zone_id and dz.service_area_id = v_rider.service_area_id
  ) then
    raise exception 'Delivery offer is outside the rider service area' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.orders
    where order_group_id = v_job.order_group_id and status = 'ready_for_pickup'
  ) then
    raise exception 'Delivery offer has no ready orders';
  end if;

  select * into v_offer
  from public.delivery_assignments as da
  where da.delivery_job_id = v_job.id
    and da.rider_id = v_rider.id
    and da.status = 'offered'
  for update;
  if not found then
    raise exception 'This rider has no active offer for the delivery' using errcode = '42501';
  end if;

  update public.delivery_assignments
  set status = case when id = v_offer.id then 'accepted' else 'cancelled' end,
      responded_at = now()
  where delivery_job_id = v_job.id and status = 'offered';
  update public.delivery_jobs
  set status = 'assigned', updated_at = now()
  where id = v_job.id;

  perform pg_catalog.set_config('vigilxpress.allow_order_status_change', 'yes', true);
  for v_order in
    select * from public.orders
    where order_group_id = v_job.order_group_id and status = 'ready_for_pickup'
    for update
  loop
    update public.orders set status = 'rider_assigned', updated_at = now()
    where id = v_order.id;
    insert into public.order_events (
      order_id, order_group_id, from_status, to_status, actor_id, metadata
    )
    values (
      v_order.id, v_job.order_group_id, 'ready_for_pickup', 'rider_assigned',
      v_user_id, jsonb_build_object('delivery_job_id', v_job.id, 'rider_id', v_rider.id)
    );
  end loop;

  select * into v_offer
  from public.delivery_assignments where id = v_offer.id;
  return v_offer;
end;
$$;

revoke all on function public.accept_delivery_offer(uuid) from public, anon;
grant execute on function public.accept_delivery_offer(uuid) to authenticated;

create or replace function public.verify_delivery_pin(
  p_order_id uuid,
  p_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_order public.orders%rowtype;
  v_job public.delivery_jobs%rowtype;
  v_rider_id uuid;
  v_attempts smallint;
  v_order_row public.orders%rowtype;
  v_group public.order_groups%rowtype;
  v_commission_pct numeric;
  v_rider_share_pct numeric;
  v_commission integer;
  v_rider_share integer;
  v_platform_account uuid;
  v_merchant_account uuid;
  v_rider_account uuid;
  v_platform_id constant uuid := '00000000-0000-0000-0000-000000000001';
  v_rider public.riders%rowtype;
  v_pin_valid boolean;
begin
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    raise exception 'A four-digit PIN is required' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.status not in ('picked_up', 'in_transit') then
    raise exception 'The order has not been picked up by its assigned rider'
      using errcode = '42501';
  end if;
  select * into v_group
  from public.order_groups as g
  where g.id = v_order.order_group_id;

  select dj.* into v_job
  from public.delivery_jobs as dj
  join public.delivery_assignments as da on da.delivery_job_id = dj.id
  join public.riders as r on r.id = da.rider_id
  where dj.order_group_id = v_group.id
    and r.user_id = v_user_id
    and da.status = 'accepted'
  order by dj.created_at
  limit 1
  for update of dj;
  if not found then
    raise exception 'Only the assigned rider can verify the delivery PIN' using errcode = '42501';
  end if;

  select r.id into v_rider_id
  from public.riders as r
  where r.user_id = v_user_id;

  if v_job.status = 'delivered' then
    return jsonb_build_object('status', 'already_delivered');
  end if;
  if v_job.status not in ('assigned', 'picked_up', 'in_transit') then
    raise exception 'Delivery is not in a state that can be completed'
      using errcode = '42501';
  end if;
  if v_job.pin_locked_until is not null and v_job.pin_locked_until > now() then
    return jsonb_build_object(
      'status', 'locked',
      'locked_until', v_job.pin_locked_until,
      'attempts_remaining', 0
    );
  end if;

  v_pin_valid := v_job.customer_delivery_pin_hash is not null
    and public.crypt(p_pin, v_job.customer_delivery_pin_hash) = v_job.customer_delivery_pin_hash;
  if not v_pin_valid then
    v_attempts := least(v_job.pin_attempts + 1, 5);
    update public.delivery_jobs
    set pin_attempts = v_attempts,
        pin_locked_until = case when v_attempts >= 5 then now() + interval '15 minutes' else null end
    where id = v_job.id;
    insert into public.delivery_pin_attempts (delivery_job_id, rider_id, succeeded)
    values (v_job.id, v_rider_id, false);
    return jsonb_build_object(
      'status', case when v_attempts >= 5 then 'locked' else 'invalid_pin' end,
      'attempts_remaining', greatest(5 - v_attempts, 0)
    );
  end if;

  insert into public.delivery_pin_attempts (delivery_job_id, rider_id, succeeded)
  values (v_job.id, v_rider_id, true);

  select (value ->> 'amount')::numeric into v_commission_pct
  from public.financial_settings where key = 'merchant_commission_pct';
  select (value ->> 'amount')::numeric into v_rider_share_pct
  from public.financial_settings where key = 'rider_share_pct';
  if v_commission_pct is null or v_commission_pct < 0 or v_commission_pct > 100
     or v_rider_share_pct is null or v_rider_share_pct < 0 or v_rider_share_pct > 100 then
    raise exception 'Financial split settings are missing or invalid';
  end if;
  if not exists (
    select 1 from public.orders
    where order_group_id = v_group.id and status in ('picked_up', 'in_transit')
  ) then
    raise exception 'No active order is ready to be settled';
  end if;

  insert into public.ledger_accounts (owner_type, owner_id)
  values ('platform', v_platform_id)
  on conflict (owner_type, owner_id) do nothing;
  select id into v_platform_account
  from public.ledger_accounts where owner_type = 'platform' and owner_id = v_platform_id;

  select * into v_rider from public.riders where id = v_rider_id;
  insert into public.ledger_accounts (owner_type, owner_id)
  values ('rider', v_rider.id)
  on conflict (owner_type, owner_id) do nothing;
  select id into v_rider_account
  from public.ledger_accounts where owner_type = 'rider' and owner_id = v_rider.id;

  for v_order_row in
    select * from public.orders
    where order_group_id = v_group.id and status in ('picked_up', 'in_transit')
    for update
  loop
    v_commission := trunc(v_order_row.subtotal_kobo * v_commission_pct / 100);
    insert into public.ledger_accounts (owner_type, owner_id)
    values ('merchant', v_order_row.merchant_id)
    on conflict (owner_type, owner_id) do nothing;
    select id into v_merchant_account
    from public.ledger_accounts
    where owner_type = 'merchant' and owner_id = v_order_row.merchant_id;

    insert into public.ledger_entries (
      account_id, order_group_id, order_id, entry_type, direction,
      amount_kobo, currency, idempotency_key, metadata
    )
    values
      (v_merchant_account, v_group.id, v_order_row.id, 'merchant_allocation', 'credit',
       v_order_row.subtotal_kobo - v_commission, 'NGN',
       'delivered:merchant:' || v_order_row.id::text,
       jsonb_build_object('commission_pct', v_commission_pct)),
      (v_platform_account, v_group.id, v_order_row.id, 'platform_commission', 'credit',
       v_commission, 'NGN', 'delivered:commission:' || v_order_row.id::text,
       jsonb_build_object('commission_pct', v_commission_pct))
    on conflict (idempotency_key) do nothing;

    perform pg_catalog.set_config('vigilxpress.allow_order_status_change', 'yes', true);
    update public.orders
    set status = 'delivered', merchant_allocation_kobo = subtotal_kobo - v_commission,
        updated_at = now()
    where id = v_order_row.id;
    insert into public.order_events (
      order_id, order_group_id, from_status, to_status, actor_id, metadata
    )
    values (
      v_order_row.id, v_group.id, v_order_row.status, 'delivered', v_user_id,
      jsonb_build_object('delivery_job_id', v_job.id, 'pin_verified', true)
    );
  end loop;

  v_rider_share := trunc(v_job.delivery_fee_kobo * v_rider_share_pct / 100);
  insert into public.ledger_entries (
    account_id, order_group_id, order_id, entry_type, direction,
    amount_kobo, currency, idempotency_key, metadata
  )
  values
    (v_rider_account, v_group.id, p_order_id, 'rider_delivery', 'credit',
     v_rider_share, 'NGN', 'delivered:rider:' || v_job.id::text,
     jsonb_build_object('rider_share_pct', v_rider_share_pct)),
    (v_platform_account, v_group.id, p_order_id, 'platform_commission', 'credit',
     v_job.delivery_fee_kobo - v_rider_share + v_group.service_fee_kobo, 'NGN',
     'delivered:platform-fees:' || v_job.id::text,
     jsonb_build_object('delivery_fee_kobo', v_job.delivery_fee_kobo,
                        'service_fee_kobo', v_group.service_fee_kobo))
  on conflict (idempotency_key) do nothing;

  update public.delivery_jobs
  set status = 'delivered', delivered_at = now(), customer_delivery_pin_hash = null,
  pin_attempts = 0, pin_locked_until = null, pin_revealed_at = null, updated_at = now()
  where id = v_job.id;
  update public.delivery_stops
  set status = 'completed'
  where delivery_job_id = v_job.id and status <> 'completed';

  return jsonb_build_object('status', 'delivered');
end;
$$;

revoke all on function public.verify_delivery_pin(uuid, text) from public, anon;
grant execute on function public.verify_delivery_pin(uuid, text) to authenticated;

create or replace function public.admin_mark_paid_by_transfer(
  p_order_id uuid,
  p_reference text,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_group public.order_groups%rowtype;
  v_payment_id uuid;
  v_pin text;
  v_job_id uuid;
  v_zone_id uuid;
  v_random bytea;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  if p_reference is null or length(btrim(p_reference)) not between 4 and 120 then
    raise exception 'A transfer reference is required' using errcode = '22023';
  end if;
  if p_note is null or length(btrim(p_note)) not between 3 and 1000 then
    raise exception 'An audit note is required' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.status <> 'payment_pending' then
    raise exception 'Only a pending order can be marked paid by transfer';
  end if;
  select * into v_group from public.order_groups where id = v_order.order_group_id for update;
  select dz.id into v_zone_id
  from public.delivery_zones as dz
  join public.service_areas as sa on sa.id = dz.service_area_id
  where lower(sa.city) = lower(v_group.delivery_address ->> 'city')
    and dz.fee_min_naira * 100 = v_group.delivery_fee_kobo
    and dz.is_active
  order by dz.distance_band
  limit 1;
  if v_zone_id is null then
    raise exception 'No active delivery zone matches the stored order fee';
  end if;

  if exists (
    select 1 from public.payments as p
    where p.reference = btrim(p_reference) and p.status = 'paid'
  ) then
    raise exception 'This transfer reference has already been used' using errcode = '23505';
  end if;
  if exists (
    select 1 from public.payments as p
    where p.order_group_id = v_group.id and p.status = 'paid'
  ) then
    raise exception 'This order group is already paid';
  end if;

  insert into public.payments (
    order_group_id, provider, method, reference, amount_kobo, currency,
    status, idempotency_key, verified_at
  )
  values (
    v_group.id, 'manual_transfer', 'manual_transfer', btrim(p_reference),
    v_group.payable_kobo, 'NGN', 'paid', 'manual-transfer:' || btrim(p_reference), now()
  )
  returning id into v_payment_id;

  update public.order_groups set status = 'paid', updated_at = now() where id = v_group.id;
  perform pg_catalog.set_config('vigilxpress.allow_order_status_change', 'yes', true);
  with paid_orders as (
    update public.orders set status = 'paid', updated_at = now()
    where order_group_id = v_group.id and status = 'payment_pending'
    returning id
  )
  insert into public.order_events (
    order_id, order_group_id, from_status, to_status, actor_id, metadata
  )
  select paid_orders.id, v_group.id, 'payment_pending', 'paid', (select auth.uid()),
    jsonb_build_object('method', 'manual_transfer', 'reference', btrim(p_reference))
  from paid_orders;

  v_random := public.gen_random_bytes(4);
  v_pin := lpad((
    (
      (get_byte(v_random, 0)::bigint << 24) +
      (get_byte(v_random, 1)::bigint << 16) +
      (get_byte(v_random, 2)::bigint << 8) +
      get_byte(v_random, 3)::bigint
    ) % 10000
  )::text, 4, '0');
  select id into v_job_id
  from public.delivery_jobs where order_group_id = v_group.id
  order by created_at limit 1 for update;
  if v_job_id is null then
    insert into public.delivery_jobs (
      order_group_id, status, customer_delivery_pin_hash, delivery_zone_id, delivery_fee_kobo
    )
    values (
      v_group.id, 'pending_assignment', public.crypt(v_pin, public.gen_salt('bf')),
      v_zone_id, v_group.delivery_fee_kobo
    );
  else
    update public.delivery_jobs
    set customer_delivery_pin_hash = public.crypt(v_pin, public.gen_salt('bf')),
        pin_attempts = 0, pin_locked_until = null, pin_revealed_at = null,
        delivery_zone_id = v_zone_id, delivery_fee_kobo = v_group.delivery_fee_kobo,
        updated_at = now()
    where id = v_job_id;
  end if;

  insert into public.payment_events (payment_id, event_type, payload)
  values (
    v_payment_id, 'payment.manual_transfer',
    jsonb_build_object('reference', btrim(p_reference), 'note', btrim(p_note))
  );
  insert into public.audit_logs (actor_id, action, entity, entity_id, metadata)
  values (
    (select auth.uid()), 'admin_mark_paid_by_transfer', 'order_group', v_group.id::text,
    jsonb_build_object('order_id', v_order.id, 'payment_id', v_payment_id,
                       'reference', btrim(p_reference), 'note', btrim(p_note))
  );
  return v_payment_id;
end;
$$;

revoke all on function public.admin_mark_paid_by_transfer(uuid, text, text) from public, anon;
grant execute on function public.admin_mark_paid_by_transfer(uuid, text, text) to authenticated;

create or replace function public.admin_update_financial_setting(
  p_key text,
  p_value jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  if p_key not in ('service_fee_naira', 'merchant_commission_pct', 'rider_share_pct')
     or jsonb_typeof(p_value) is distinct from 'object'
     or coalesce((p_value ->> 'amount')::numeric, -1) < 0 then
    raise exception 'Financial setting is invalid' using errcode = '22023';
  end if;
  if p_key = 'service_fee_naira'
     and (p_value ->> 'amount')::numeric <> trunc((p_value ->> 'amount')::numeric) then
    raise exception 'Service fee must be a whole number of naira' using errcode = '22023';
  end if;
  if p_key in ('merchant_commission_pct', 'rider_share_pct')
     and (p_value ->> 'amount')::numeric > 100 then
    raise exception 'Percentage must not exceed 100' using errcode = '22023';
  end if;
  insert into public.financial_settings (key, value, updated_at)
  values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.audit_logs (actor_id, action, entity, entity_id, metadata)
  values (
    (select auth.uid()), 'admin_update_financial_setting', 'financial_setting', p_key,
    jsonb_build_object('value', p_value)
  );
end;
$$;

revoke all on function public.admin_update_financial_setting(text, jsonb) from public, anon;
grant execute on function public.admin_update_financial_setting(text, jsonb) to authenticated;