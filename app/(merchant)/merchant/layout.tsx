import { DashboardShell } from '@/components/dashboard/shell';
import { SITE } from '@/lib/site';

export const metadata = {
  title: { absolute: SITE.appNames.business },
  manifest: '/merchant/manifest.webmanifest',
  appleWebApp: { capable: true, title: SITE.appNames.business, statusBarStyle: 'default' },
  icons: { apple: [{ url: '/merchant/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }] },
};

export default function MerchantLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <DashboardShell role="merchant">{children}</DashboardShell>
  );
}
