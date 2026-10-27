-- 1) Admin helper, matched to public.user_roles (user_id, role)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.role in ('admin', 'super_admin')
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 2) Applications table
create table if not exists public.partner_applications (
  id uuid primary key default gen_random_uuid(),
  ref_code text not null unique,
  type text not null check (type in ('rider', 'merchant', 'partner')),
  status text not null default 'pending'
    check (status in ('pending', 'contacted', 'approved', 'rejected')),
  full_name text not null
    check (char_length(btrim(full_name)) between 1 and 160),
  phone text not null
    check (char_length(btrim(phone)) between 7 and 24),
  email text not null
    check (char_length(btrim(email)) between 3 and 254),
  community text
    check (community is null or char_length(community) <= 120),
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  plate_number text
    check (plate_number is null or plate_number ~ '^[A-Z0-9]{5,10}$'),
  photo_paths text[] not null default '{}'
    check (cardinality(photo_paths) <= 5),
  source text not null default 'unknown'
    check (char_length(source) between 1 and 120),
  page_path text not null default '/'
    check (char_length(page_path) between 1 and 2048),
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  admin_notes text
    check (admin_notes is null or char_length(admin_notes) <= 4000),
  constraint partner_applications_ref_code_matches_type check (
    (type = 'rider' and ref_code ~ '^VX-RDR-[A-HJ-NP-Z2-9]{6}$')
    or (type = 'merchant' and ref_code ~ '^VX-MER-[A-HJ-NP-Z2-9]{6}$')
    or (type = 'partner' and ref_code ~ '^VX-PTN-[A-HJ-NP-Z2-9]{6}$')
  )
);

create index if not exists partner_applications_plate_number_idx
  on public.partner_applications (plate_number)
  where plate_number is not null;

alter table public.partner_applications enable row level security;

revoke all on table public.partner_applications from public, anon, authenticated;
grant insert (
  id, ref_code, type, full_name, phone, email, community, details,
  plate_number, photo_paths, source, page_path
) on table public.partner_applications to anon, authenticated;
grant select on table public.partner_applications to authenticated;
grant update (status, admin_notes) on table public.partner_applications to authenticated;

drop policy if exists partner_applications_public_insert on public.partner_applications;
create policy partner_applications_public_insert
  on public.partner_applications
  for insert
  to anon, authenticated
  with check (
    status = 'pending'
    and type in ('rider', 'merchant', 'partner')
    and char_length(btrim(full_name)) between 1 and 160
    and char_length(btrim(phone)) between 7 and 24
    and char_length(btrim(email)) between 3 and 254
    and (community is null or char_length(community) <= 120)
    and jsonb_typeof(details) = 'object'
    and cardinality(photo_paths) <= 5
    and char_length(source) between 1 and 120
    and char_length(page_path) between 1 and 2048
  );

drop policy if exists partner_applications_admin_select on public.partner_applications;
create policy partner_applications_admin_select
  on public.partner_applications
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists partner_applications_admin_update on public.partner_applications;
create policy partner_applications_admin_update
  on public.partner_applications
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 3) Private photo bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'partner-applications',
  'partner-applications',
  false,
  15728640,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists partner_applications_photo_insert on storage.objects;
create policy partner_applications_photo_insert
  on storage.objects
  for insert
  to anon, authenticated
  with check (
    bucket_id = 'partner-applications'
    and cardinality(storage.foldername(name)) = 1
    and (storage.foldername(name))[1] ~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and storage.filename(name) ~* '^[a-z0-9_-]+\.(jpg|jpeg|png|webp)$'
  );

-- Admins can view the photos (needed for the admin Applications screen)
drop policy if exists partner_applications_photo_admin_select on storage.objects;
create policy partner_applications_photo_admin_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'partner-applications'
    and public.is_admin()
  );