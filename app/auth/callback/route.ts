import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { getSupabaseBrowserCredentials } from '@/lib/supabase/env';

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const nextParam = requestUrl.searchParams.get('next');
  const intent = requestUrl.searchParams.get('intent');
  const requestedRoleCookie = request.cookies.get('vx_requested_role')?.value;
  const requestedRole = requestedRoleCookie === 'rider' || requestedRoleCookie === 'merchant'
    ? requestedRoleCookie
    : null;
  const forwardedHost = request.headers.get('x-forwarded-host');
  const isLocalEnv = process.env.NODE_ENV === 'development';
  const origin = isLocalEnv || !forwardedHost ? requestUrl.origin : `https://${forwardedHost}`;

  if (code) {
    const creds = getSupabaseBrowserCredentials({ throwOnMissing: true });
    let destinationPath = '/stores';
    const response = NextResponse.redirect(new URL(destinationPath, origin));

    const supabase = createServerClient(
      creds!.url,
      creds!.anonKey,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
            cookiesToSet.forEach(({ name, value, options }) => {
              response.cookies.set(name, value, options);
            });
          },
        },
      }
    );

    // 1. Exchange auth code for persistent session
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error && data?.user) {
      let roleRequestPending = false;
      if (requestedRole && intent !== 'login') {
        const { data: requestStatus, error: requestError } = await supabase.rpc('request_account_role', {
          requested: requestedRole,
        });
        roleRequestPending = !requestError && requestStatus === 'pending';
      }

      const { data: roleRows, error: roleError } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', data.user.id);
      const roles = new Set(roleRows?.map((row) => row.role) || []);
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('requested_role, approval_status')
        .eq('id', data.user.id)
        .maybeSingle();

      if (
        intent === 'login' &&
        !roleError &&
        !profileError &&
        (!roleRows || roleRows.length === 0) &&
        !profile
      ) {
        try {
          await supabase.auth.signOut();
        } catch {
        }
        response.headers.set('Location', new URL('/login?error=no_account', origin).toString());
        response.cookies.delete('vx_requested_role');
        return response;
      }

      // 3. Determine redirect target based on explicit nextParam or resolved role
      const isGenericDashboardRequest =
        !nextParam ||
        nextParam === '/dashboard' ||
        nextParam === '/customer-profile' ||
        nextParam === '/rider-dashboard';

      if (
        !isGenericDashboardRequest &&
        nextParam?.startsWith('/') &&
        !nextParam.startsWith('//')
      ) {
        destinationPath = nextParam;
      } else {
        destinationPath = roles.has('admin') || roles.has('super_admin')
          ? '/admin'
          : roles.has('merchant')
            ? '/merchant'
            : roles.has('rider')
              ? '/rider'
              : (roleRequestPending && requestedRole) || (
                  profile?.requested_role &&
              (profile.requested_role === 'rider' || profile.requested_role === 'merchant') &&
              (profile.approval_status === 'pending' || profile.approval_status === 'rejected') &&
                  !roles.has(profile.requested_role)
                )
                ? `/${requestedRole || profile?.requested_role}`
                : '/dashboard';
      }

      const finalUrl = new URL(destinationPath, origin);
      // Update Location header directly so all session cookies attached to response are preserved
      response.headers.set('Location', finalUrl.toString());
      response.cookies.delete('vx_requested_role');
      return response;
    }
  }

  // Fallback error redirection
  return NextResponse.redirect(new URL('/login?error=oauth_exchange_failed', origin));
}
