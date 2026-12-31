'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { getRoleDestination, getRoleLabel, type UserRole } from '@/lib/auth/roles';

const ROLE_STORAGE_PREFIX = 'vigilxpress:last-role:';

function roleForPath(pathname: string, roles: readonly UserRole[]): UserRole | null {
  if (pathname.startsWith('/merchant') && roles.includes('merchant')) return 'merchant';
  if (pathname.startsWith('/rider') && roles.includes('rider')) return 'rider';
  if (pathname.startsWith('/admin') && roles.includes('admin')) return 'admin';
  if ((pathname.startsWith('/orders') || pathname.startsWith('/account')) && roles.includes('customer')) return 'customer';
  return null;
}

export function RoleSwitcher({
  userId,
  roles,
  activeRole,
}: {
  userId?: string;
  roles: readonly UserRole[];
  activeRole?: UserRole | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [rememberedRole, setRememberedRole] = useState<UserRole | null>(null);
  const storageKey = userId ? `${ROLE_STORAGE_PREFIX}${userId}` : '';
  useEffect(() => {
    if (!storageKey) return;
    try {
      const stored = window.localStorage.getItem(storageKey);
      setRememberedRole(stored && roles.includes(stored as UserRole) ? stored as UserRole : null);
    } catch {
      setRememberedRole(null);
    }
  }, [roles, storageKey]);
  if (!userId || roles.length < 2) return null;

  const currentRole = roleForPath(pathname, roles) || activeRole || rememberedRole || roles[0];

  return (
    <div className="space-y-1.5" aria-label="Switch role">
      <p className="px-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
        Switch role
      </p>
      <div className="grid gap-1">
        {roles.map((role) => (
          <button
            key={role}
            type="button"
            aria-current={role === currentRole ? 'true' : undefined}
            onClick={() => {
              try {
                window.localStorage.setItem(storageKey, role);
              } catch {
                // Role navigation remains available when browser storage is disabled.
              }
              router.push(getRoleDestination(role));
              router.refresh();
            }}
            className={`flex min-h-11 w-full items-center justify-between rounded-lg px-2.5 text-left text-sm font-medium transition-colors ${
              role === currentRole
                ? 'bg-brand-500/15 text-brand-700 dark:text-brand-300'
                : 'text-neutral-700 hover:bg-black/5 dark:text-neutral-200 dark:hover:bg-white/10'
            }`}
          >
            <span>{getRoleLabel(role)}</span>
            {role === currentRole && <span className="text-xs">Current</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
