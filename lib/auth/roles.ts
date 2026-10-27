import type { Role } from '@/lib/types';

export type UserRole = 'customer' | 'merchant' | 'rider' | 'admin';

export function normalizeUserRoles(rows: readonly { role: string }[]): UserRole[] {
  const roles = new Set<UserRole>();

  for (const row of rows) {
    if (row.role === 'super_admin' || row.role === 'admin') {
      roles.add('admin');
    } else if (row.role === 'customer' || row.role === 'merchant' || row.role === 'rider') {
      roles.add(row.role);
    }
  }

  return [...roles];
}

export function getPrimaryUserRole(roles: readonly UserRole[]): UserRole {
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('merchant')) return 'merchant';
  if (roles.includes('rider')) return 'rider';
  return 'customer';
}

export function hasRole(roles: readonly Role[] | null | undefined, role: Role): boolean {
  return Boolean(roles?.includes(role));
}

export function canAccessDashboard(
  roles: readonly Role[] | null | undefined,
  dashboard: 'merchant' | 'rider' | 'admin'
): boolean {
  return hasRole(roles, dashboard);
}
