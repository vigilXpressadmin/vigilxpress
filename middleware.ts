import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseBrowserCredentials } from '@/lib/supabase/env';
import { canAccessDashboard, getPrimaryUserRole, normalizeUserRoles } from '@/lib/auth/roles';

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });
  const path = request.nextUrl.pathname;
  const isProtectedPath =
    path.startsWith('/merchant') ||
    path.startsWith('/rider') ||
    path.startsWith('/admin') ||
    path.startsWith('/account') ||
    path === '/dashboard' ||
    path === '/customer-profile' ||
    path === '/rider-dashboard' ||
    path === '/checkout';

  // Obtain Supabase credentials safely without throwing
  const creds = getSupabaseBrowserCredentials({ throwOnMissing: false });

  if (!creds) {
    // Fail closed for protected routes: never allow access if credentials are missing
    if (isProtectedPath) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.searchParams.set('next', path);
      return NextResponse.redirect(url);
    }
    // Public marketing and browsing routes continue
    return response;
  }

  const supabase = createServerClient(
    creds.url,
    creds.anonKey,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) => {
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        }
      }
    }
  );

  // TODO: Bound middleware getUser and user_roles reads; middleware cannot reuse client-side timeouts.
  const { data: { user } } = await supabase.auth.getUser();

  if (isProtectedPath && !user) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', path);
    return NextResponse.redirect(url);
  }

  if (user) {
    const requiredRole = path.startsWith('/admin')
      ? 'admin'
      : path.startsWith('/merchant')
        ? 'merchant'
        : path.startsWith('/rider')
          ? 'rider'
          : path.startsWith('/account') || path === '/checkout' || path === '/customer-profile'
            ? 'customer'
            : null;

    if (requiredRole) {
      const { data: roleRows } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id);
      const roles = normalizeUserRoles(roleRows || []);
      const hasRequiredRole = requiredRole === 'customer'
        ? roles.includes('customer')
        : canAccessDashboard(roles, requiredRole);

      let canViewRequestStatus = false;
      if (!hasRequiredRole && (path === '/rider' || path === '/merchant')) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('requested_role, approval_status')
          .eq('id', user.id)
          .maybeSingle();
        const requestedForPath = path === '/rider' ? 'rider' : 'merchant';
        canViewRequestStatus = profile?.requested_role === requestedForPath &&
          (profile.approval_status === 'pending' || profile.approval_status === 'rejected');
      }

      if (!hasRequiredRole && !canViewRequestStatus) {
        const url = request.nextUrl.clone();
        url.pathname = '/dashboard';
        url.search = '';
        const redirectResponse = NextResponse.redirect(url);
        response.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie));
        return redirectResponse;
      }
    }
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/health).*)']
};