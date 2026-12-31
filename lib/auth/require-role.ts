import 'server-only';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { normalizeUserRoles } from '@/lib/auth/roles';
import type { Role } from '@/lib/types';

export class RoleAuthorizationError extends Error {
  constructor(
    message: string,
    public readonly status: 401 | 403 | 500
  ) {
    super(message);
    this.name = 'RoleAuthorizationError';
  }
}

export type RequiredRole = Role | 'merchant_owner';

export async function requireRole(requiredRole: RequiredRole | readonly RequiredRole[]) {
  const supabase = await createClient();
  const { data: userResult, error: userError } = await supabase.auth.getUser();
  if (userError) {
    throw new RoleAuthorizationError('Unable to verify the current session.', 500);
  }
  if (!userResult.user) {
    throw new RoleAuthorizationError('Sign in is required.', 401);
  }

  const { data: roleNames, error: rolesError } = await supabase.rpc('current_user_usable_roles');
  if (rolesError) {
    throw new RoleAuthorizationError('Unable to verify account permissions.', 500);
  }

  const roles = normalizeUserRoles(roleNames || []);
  const required = Array.isArray(requiredRole) ? requiredRole : [requiredRole];
  const hasRole = required.some((role) => {
    if (role === 'merchant_owner') {
      return roles.includes('merchant');
    }
    if (role === 'merchant') {
      return roles.includes('merchant') || roles.includes('merchant_staff');
    }
    return roles.includes(role);
  });
  if (!hasRole) {
    throw new RoleAuthorizationError('Your account does not have permission for this action.', 403);
  }

  return { supabase, user: userResult.user, roles };
}

export function roleErrorResponse(error: unknown) {
  if (error instanceof RoleAuthorizationError) {
    return Response.json({ error: error.message }, { status: error.status });
  }

  export async function requirePageRole(
    requiredRole: RequiredRole | readonly RequiredRole[],
    pathname: string
  ) {
    try {
      return await requireRole(requiredRole);
    } catch (error) {
      if (!(error instanceof RoleAuthorizationError)) throw error;
      if (error.status === 401) redirect(`/login?next=${encodeURIComponent(pathname)}`);
      if (error.status === 403) redirect('/continue');
      throw error;
    }
  }
  return null;
}
