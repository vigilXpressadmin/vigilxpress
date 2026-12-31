import { DashboardShell } from '@/components/dashboard/shell';
import { InstallExperience } from '@/components/pwa/install-experience';
import { SITE } from '@/lib/site';

export const metadata = {
  title: { absolute: SITE.appNames.rider },
  manifest: '/rider/manifest.webmanifest',
  appleWebApp: { capable: true, title: SITE.appNames.rider, statusBarStyle: 'default' },
  icons: { apple: [{ url: '/rider/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }] },
};

export default function RiderLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <DashboardShell role="rider">{children}</DashboardShell>
      <InstallExperience appName={SITE.appNames.rider} workerUrl="/rider/sw.js" />
    </>
  );
}
