import type { Role } from '@/lib/types';

export type UserRole = 'customer' | 'merchant' | 'merchant_staff' | 'rider' | 'support' | 'admin';

export function normalizeUserRoles(rows: readonly ({ role: string } | string)[]): UserRole[] {
  const roles = new Set<UserRole>();

  for (const entry of rows) {
    const role = typeof entry === 'string' ? entry : entry.role;
    if (role === 'super_admin' || role === 'admin') {
      roles.add('admin');
    } else if (
      role === 'customer' ||
      role === 'merchant' ||
      role === 'merchant_staff' ||
      role === 'rider' ||
      role === 'support'
    ) {
      roles.add(role);
    }
  }

  return [...roles];
}

export function getRoleDestination(role: UserRole): string {
  switch (role) {
    case 'merchant':
    case 'merchant_staff':
      return '/merchant';
    case 'rider':
      return '/rider';
    case 'admin':
      return '/admin';
    case 'customer':
      return '/stores';
    case 'support':
      return '/account';
  }
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'merchant':
    case 'merchant_staff':
      return 'Merchant';
    case 'rider':
      return 'Rider';
    case 'admin':
      return 'Admin';
    case 'customer':
      return 'Customer';
    case 'support':
      return 'Support';
  }
}

export function getPrimaryUserRole(roles: readonly UserRole[]): UserRole {
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('merchant')) return 'merchant';
  if (roles.includes('merchant_staff')) return 'merchant_staff';
  if (roles.includes('rider')) return 'rider';
  if (roles.includes('support')) return 'support';
  return 'customer';
}

export function hasRole(roles: readonly Role[] | null | undefined, role: Role): boolean {
  return Boolean(roles?.includes(role));
}

export function canAccessDashboard(
  roles: readonly Role[] | null | undefined,
  dashboard: 'merchant' | 'rider' | 'admin'
): boolean {
  return hasRole(roles, dashboard) ||
    (dashboard === 'merchant' && hasRole(roles, 'merchant_staff'));
}
