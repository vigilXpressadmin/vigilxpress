import { DashboardShell } from '@/components/dashboard/shell';
import { requirePageRole } from '@/lib/auth/require-role';

export const metadata = {
  title: 'My Orders',
};

export default async function CustomerOrdersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requirePageRole('customer', '/orders');
  return <DashboardShell role="customer">{children}</DashboardShell>;
}
