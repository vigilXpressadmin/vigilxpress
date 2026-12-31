-- Read-only live-schema inspection for the VIGILXpress accounts migration.
-- Run in the Supabase SQL Editor and return the results before applying a migration.

-- 1. Table existence and row-level security state for account-related tables.
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('profiles', 'user_roles', 'stores', 'partner_applications')
  and c.relkind in ('r', 'p')
order by c.relname;

-- 2. Live columns, types, defaults, and nullability.
select
  table_name,
  ordinal_position,
  column_name,
  data_type,
  udt_name,
  is_nullable,
  column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('profiles', 'user_roles', 'stores', 'partner_applications')
order by table_name, ordinal_position;

-- 3. Constraints and indexes that affect identity, role uniqueness, and app linkage.
select
  table_name,
  constraint_name,
  constraint_type,
  is_deferrable,
  initially_deferred
from information_schema.table_constraints
where table_schema = 'public'
  and table_name in ('profiles', 'user_roles', 'stores', 'partner_applications')
order by table_name, constraint_type, constraint_name;

select
  schemaname,
  tablename,
  indexname,
  indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in ('profiles', 'user_roles', 'stores', 'partner_applications')
order by tablename, indexname;

-- 4. Table and column privileges for the authenticated and anonymous API roles.
select
  table_name,
  grantee,
  privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('profiles', 'user_roles', 'stores', 'partner_applications')
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, privilege_type;

select
  table_name,
  column_name,
  grantee,
  privilege_type
from information_schema.column_privileges
where table_schema = 'public'
  and table_name in ('profiles', 'user_roles', 'stores', 'partner_applications')
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, column_name, privilege_type;

-- 5. Every non-internal trigger currently attached to auth.users.
select
  t.tgname as trigger_name,
  pg_get_triggerdef(t.oid, true) as trigger_definition,
  p.oid::regprocedure as trigger_function,
  pg_get_functiondef(p.oid) as function_definition,
  t.tgenabled as enabled_state
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_proc p on p.oid = t.tgfoid
where n.nspname = 'auth'
  and c.relname = 'users'
  and not t.tgisinternal
order by t.tgname;

-- 6. Policies on the four tables relevant to profile edits and approval submissions.
select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles', 'user_roles', 'stores', 'partner_applications')
order by tablename, policyname;

-- 7. All currently defined functions in public, including security and function body.
select
  p.oid::regprocedure as function_identity,
  pg_get_function_result(p.oid) as result_type,
  l.lanname as language,
  p.prosecdef as security_definer,
  p.provolatile as volatility,
  p.proconfig as function_settings,
  pg_get_functiondef(p.oid) as function_definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
join pg_language l on l.oid = p.prolang
where n.nspname = 'public'
  and p.prokind in ('f', 'p')
order by p.oid::regprocedure::text;