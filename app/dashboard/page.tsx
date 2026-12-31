import { redirect } from 'next/navigation';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getRoleDestination, normalizeUserRoles } from '@/lib/auth/roles';
import { getSupabaseBrowserCredentials } from '@/lib/supabase/env';

export const dynamic = 'force-dynamic';

export default async function DashboardDispatcherPage() {
  const cookieStore = await cookies();
  const credentials = getSupabaseBrowserCredentials({ throwOnMissing: true });
  if (!credentials) {
    throw new Error('Supabase credentials are unavailable.');
  }
  const supabase = createServerClient(
    credentials.url,
    credentials.anonKey,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll() {
          // Read-only server component
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?next=/dashboard');
  }

  const { data: roleNames, error } = await supabase.rpc('current_user_usable_roles');
  if (error) throw new Error('Unable to verify account permissions.');
  const roles = normalizeUserRoles(roleNames || []);
  if (roles.length === 0) redirect('/continue');
  redirect(roles.length > 1 ? '/continue' : getRoleDestination(roles[0]));
}
