import { DashboardShell } from '@/components/dashboard/shell';
import { requirePageRole } from '@/lib/auth/require-role';

export const metadata = {
  title: 'Customer Account',
};

export default async function CustomerAccountLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePageRole('customer', '/account');
  return <DashboardShell role="customer">{children}</DashboardShell>;
}
