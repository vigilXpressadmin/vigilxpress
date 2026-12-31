-- Point pgcrypto calls at the extensions schema.
do $fn$
declare
  f record;
begin
  for f in
    select pg_get_functiondef(p.oid) as def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prokind = 'f'
      and p.prosrc ~ 'public\.(crypt|gen_salt|gen_random_bytes|digest|hmac)\s*\('
  loop
    execute regexp_replace(f.def,
      'public\.(crypt|gen_salt|gen_random_bytes|digest|hmac)\s*\(',
      'extensions.\1(', 'g');
  end loop;
end
$fn$;