import { DashboardShell } from '@/components/dashboard/shell';
import { requirePageRole } from '@/lib/auth/require-role';

export const metadata = {
  title: 'Admin Operations',
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePageRole('admin', '/admin');
  return <DashboardShell role="admin">{children}</DashboardShell>;
}
