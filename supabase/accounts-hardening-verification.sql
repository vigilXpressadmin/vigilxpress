-- Read-only verification: returns one JSONB cell with actual and expected state.
WITH
table_privileges AS (
	SELECT COALESCE(
		jsonb_agg(
			jsonb_build_object(
				'table', table_name,
				'grantee', grantee,
				'privilege', privilege_type
			)
			ORDER BY table_name, grantee, privilege_type
		),
		'[]'::jsonb
	) AS actual
	FROM information_schema.role_table_grants
	WHERE table_schema = 'public'
		AND table_name IN ('profiles', 'user_roles', 'stores')
		AND grantee IN ('PUBLIC', 'anon', 'authenticated')
),
column_privileges AS (
	SELECT COALESCE(
		jsonb_agg(
			jsonb_build_object(
				'table', c.relname,
				'column', a.attname,
				'grantee', client_roles.grantee,
				'select', has_column_privilege(client_roles.grantee, c.oid, a.attname, 'SELECT'),
				'insert', has_column_privilege(client_roles.grantee, c.oid, a.attname, 'INSERT'),
				'update', has_column_privilege(client_roles.grantee, c.oid, a.attname, 'UPDATE'),
				'references', has_column_privilege(client_roles.grantee, c.oid, a.attname, 'REFERENCES')
			)
			ORDER BY c.relname, client_roles.grantee, a.attnum
		),
		'[]'::jsonb
	) AS actual
	FROM pg_class AS c
	JOIN pg_namespace AS n ON n.oid = c.relnamespace
	JOIN pg_attribute AS a ON a.attrelid = c.oid
	CROSS JOIN (VALUES ('anon'::text), ('authenticated'::text)) AS client_roles(grantee)
	WHERE n.nspname = 'public'
		AND c.relname IN ('profiles', 'user_roles', 'stores')
		AND c.relkind IN ('r', 'p')
		AND a.attnum > 0
		AND NOT a.attisdropped
),
function_privileges AS (
	SELECT COALESCE(
		jsonb_agg(
			jsonb_build_object(
				'function', format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)),
				'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
				'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE')
			)
			ORDER BY p.oid::regprocedure::text
		),
		'[]'::jsonb
	) AS actual
	FROM pg_proc AS p
	JOIN pg_namespace AS n ON n.oid = p.pronamespace
	WHERE n.nspname = 'public'
		AND p.prokind = 'f'
		AND p.proname IN (
			'is_admin',
			'handle_new_user',
			'request_account_role',
			'approve_account'
		)
),
trigger_status AS (
	SELECT (
		SELECT jsonb_build_object(
			'name', t.tgname,
			'table', format('%I.%I', n.nspname, c.relname),
			'function', format('%I.%I(%s)', pn.nspname, p.proname, pg_get_function_identity_arguments(p.oid)),
			'enabled', t.tgenabled IN ('O', 'A'),
			'definition', pg_get_triggerdef(t.oid, true)
		)
		FROM pg_trigger AS t
		JOIN pg_class AS c ON c.oid = t.tgrelid
		JOIN pg_namespace AS n ON n.oid = c.relnamespace
		JOIN pg_proc AS p ON p.oid = t.tgfoid
		JOIN pg_namespace AS pn ON pn.oid = p.pronamespace
		WHERE n.nspname = 'auth'
			AND c.relname = 'users'
			AND t.tgname = 'on_auth_user_created'
			AND NOT t.tgisinternal
	) AS actual
)
SELECT jsonb_build_object(
	'table_privileges', jsonb_build_object(
		'actual', table_privileges.actual,
		'expected', jsonb_build_array(
			jsonb_build_object('table', 'profiles', 'grants', jsonb_build_array('authenticated: SELECT')),
			jsonb_build_object('table', 'user_roles', 'grants', jsonb_build_array('authenticated: SELECT')),
			jsonb_build_object('table', 'stores', 'grants', jsonb_build_array('anon: SELECT', 'authenticated: SELECT', 'authenticated: UPDATE'))
		)
	),
	'column_privileges', jsonb_build_object(
		'actual', column_privileges.actual,
		'expected', jsonb_build_array(
			jsonb_build_object('table', 'profiles', 'anon', 'no privileges', 'authenticated', 'SELECT all columns; UPDATE full_name, phone, avatar_url only'),
			jsonb_build_object('table', 'user_roles', 'anon', 'no privileges', 'authenticated', 'SELECT all columns only'),
			jsonb_build_object('table', 'stores', 'anon', 'SELECT all columns only', 'authenticated', 'SELECT and UPDATE all columns')
		)
	),
	'function_execute_privileges', jsonb_build_object(
		'actual', function_privileges.actual,
		'expected', jsonb_build_array(
			jsonb_build_object('function', 'public.is_admin()', 'anon_execute', false, 'authenticated_execute', true),
			jsonb_build_object('function', 'public.handle_new_user()', 'anon_execute', false, 'authenticated_execute', false),
			jsonb_build_object('function', 'public.request_account_role(requested text)', 'anon_execute', false, 'authenticated_execute', true),
			jsonb_build_object('function', 'public.approve_account(target_user uuid, decision text)', 'anon_execute', false, 'authenticated_execute', true)
		)
	),
	'on_auth_user_created_trigger', jsonb_build_object(
		'actual', trigger_status.actual,
		'expected', jsonb_build_object(
			'name', 'on_auth_user_created',
			'table', 'auth.users',
			'function', 'public.handle_new_user()',
			'enabled', true
		)
	)
) AS verification;