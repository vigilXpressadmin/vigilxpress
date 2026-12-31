import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { getSupabaseBrowserCredentials } from '@/lib/supabase/env';
import { getRoleDestination, normalizeUserRoles } from '@/lib/auth/roles';

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const nextParam = requestUrl.searchParams.get('next');
  const intent = requestUrl.searchParams.get('intent');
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
      const { data: roleNames, error: roleError } = await supabase.rpc('current_user_usable_roles');
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', data.user.id)
        .maybeSingle();

      if (
        intent === 'login' &&
        !roleError &&
        !profileError &&
        (!roleNames || roleNames.length === 0) &&
        !profile
      ) {
        await supabase.auth.signOut();
        response.headers.set('Location', new URL('/login?error=no_account', origin).toString());
        return response;
      }

      const isGenericDashboardRequest =
        !nextParam ||
        nextParam === '/dashboard' ||
        nextParam === '/customer-profile' ||
        nextParam === '/rider-dashboard';
      const safeNext = !isGenericDashboardRequest && nextParam?.startsWith('/') && !nextParam.startsWith('//')
        ? nextParam
        : '';
      if (roleError || profileError) {
        response.headers.set('Location', new URL('/login?error=role_check_failed', origin).toString());
        return response;
      }
      const roles = normalizeUserRoles(roleNames || []);
      destinationPath = roles.length > 1
        ? `/continue${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ''}`
        : safeNext || getRoleDestination(roles[0] || 'customer');

      const finalUrl = new URL(destinationPath, origin);
      // Update Location header directly so all session cookies attached to response are preserved
      response.headers.set('Location', finalUrl.toString());
      return response;
    }
  }

  // Fallback error redirection
  return NextResponse.redirect(new URL('/login?error=oauth_exchange_failed', origin));
}
