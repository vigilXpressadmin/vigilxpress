'use client';

import React, { useState, useEffect } from 'react';
import { type DashboardRole } from '@/lib/dashboard/menu';
import { DashboardSidebar } from './sidebar';
import { DashboardTopbar } from './topbar';
import { DashboardBreadcrumb } from './breadcrumb';
import { BottomNav, StatusChip } from '@/components/ui/design-system';
import { useUserSession } from '@/lib/auth/use-user-session';
import { SITE } from '@/lib/site';
import { ShoppingBag, UtensilsCrossed, Wallet, Store, Bike, User } from 'lucide-react';

interface DashboardShellProps {
  role: DashboardRole;
  children: React.ReactNode;
}

export function DashboardShell({ role, children }: DashboardShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, loading } = useUserSession();
  const isMerchantStaffOnly = role === 'merchant' &&
    Boolean(user?.roles?.includes('merchant_staff')) &&
    !user?.roles?.includes('merchant') &&
    !user?.roles?.includes('admin');
  const isPendingPartner = (role === 'merchant' || role === 'rider') &&
    user?.requestedRole === role &&
    (user.approvalStatus === 'pending' || user.approvalStatus === 'rejected');
  const bottomNavItems = role === 'merchant'
    ? (isMerchantStaffOnly
        ? [
            { label: 'Orders', href: '/merchant/orders', icon: ShoppingBag },
            { label: 'Menu', href: '/merchant/products', icon: UtensilsCrossed },
            { label: 'Store', href: '/merchant/settings', icon: Store },
          ]
        : [
            { label: 'Orders', href: '/merchant/orders', icon: ShoppingBag },
            { label: 'Menu', href: '/merchant/products', icon: UtensilsCrossed },
            { label: 'Earnings', href: '/merchant/wallet', icon: Wallet },
            { label: 'Store', href: '/merchant/settings', icon: Store },
          ])
    : role === 'rider'
      ? [
          { label: 'Jobs', href: '/rider/jobs', icon: Bike },
          { label: 'Active', href: '/rider/active', icon: ShoppingBag },
          { label: 'Earnings', href: '/rider/earnings', icon: Wallet },
          { label: 'Profile', href: '/rider/profile', icon: User },
        ]
      : [];

  // Mounted pattern from components/Navbar.tsx — NO document.body mutation!
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <div className="min-h-screen bg-soft text-ink font-sans antialiased">
      {/* Sidebar (Desktop fixed rail + Mobile drawer) */}
      <DashboardSidebar
        role={role}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        hideMerchantEarnings={isMerchantStaffOnly}
      />

      {/* Topbar */}
      <DashboardTopbar
        role={role}
        collapsed={collapsed}
        onOpenMobile={() => setMobileOpen(true)}
      />

      {/* Main Content Area: pc-container / pc-content */}
      <main
        className={`transition-[padding] duration-200 min-h-screen bg-soft pt-20 pb-28 p-4 sm:p-6 md:pb-8 lg:p-8 ${
          collapsed ? 'lg:pl-[96px]' : 'lg:pl-[284px]'
        }`}
      >
        <div className="max-w-7xl mx-auto">
          {/* Breadcrumb auto-generated from usePathname */}
          <DashboardBreadcrumb role={role} />

          {/* Child page contents */}
          {loading ? (
            <div className="mx-auto max-w-xl rounded-2xl border border-line bg-white p-6 text-sm text-neutral-600" role="status" aria-live="polite">
              Loading your workspace…
            </div>
          ) : isPendingPartner && role === 'rider' ? (
            <section className="mx-auto max-w-xl rounded-2xl border border-line bg-white p-6 shadow-sm sm:p-8">
              <StatusChip status={user.approvalStatus} />
              <h1 className="mt-4 text-2xl font-extrabold tracking-tight">
                {user.approvalStatus === 'pending' ? 'Your application is being reviewed' : 'Your application needs an update'}
              </h1>
              <p className="mt-3 text-sm text-neutral-600">
                We are checking your identity and required documents. We will let you know when your rider account is ready.
              </p>
              <p className="mt-3 text-sm text-neutral-600">
                Need help? Email <a className="font-semibold text-brand-700 underline" href={`mailto:${SITE.email}`}>{SITE.email}</a>.
              </p>
            </section>
          ) : <div className="space-y-6">{children}</div>}
        </div>
      </main>
      {bottomNavItems.length > 0 && !(isPendingPartner && role === 'merchant') && (
        <BottomNav items={bottomNavItems} />
      )}
    </div>
  );
}

export default DashboardShell;
