import { NextResponse, type NextRequest } from 'next/server';

const PROTECTED_PREFIXES = [
  '/merchant',
  '/rider',
  '/admin',
  '/account',
  '/orders',
  '/checkout',
  '/dashboard',
  '/customer-profile',
  '/rider-dashboard',
];

const PUBLIC_PWA_ASSET_PATHS = new Set([
  '/manifest.webmanifest',
  '/sw.js',
  '/offline.html',
  '/merchant/manifest.webmanifest',
  '/merchant/sw.js',
  '/merchant/offline.html',
  '/rider/manifest.webmanifest',
  '/rider/sw.js',
  '/rider/offline.html',
]);

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPublicPwaAsset = PUBLIC_PWA_ASSET_PATHS.has(pathname) ||
    pathname.startsWith('/merchant/icons/') ||
    pathname.startsWith('/rider/icons/');
  if (isPublicPwaAsset) return NextResponse.next();

  const isProtectedPath = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const hasSupabaseSessionCookie = request.cookies
    .getAll()
    .some((cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('-auth-token'));

  if (isProtectedPath && !hasSupabaseSessionCookie) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/health).*)'],
};
