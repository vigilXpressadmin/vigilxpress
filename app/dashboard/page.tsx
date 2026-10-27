import { redirect } from 'next/navigation';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getPrimaryUserRole, normalizeUserRoles } from '@/lib/auth/roles';

export const dynamic = 'force-dynamic';

export default async function DashboardDispatcherPage() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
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

  const { data: roleRows } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', user.id);

  const role = getPrimaryUserRole(normalizeUserRoles(roleRows || []));

  switch (role) {
    case 'admin':
      redirect('/admin');
    case 'merchant':
      redirect('/merchant');
    case 'rider':
      redirect('/rider');
    case 'customer':
    default:
      redirect('/account');
  }
}
