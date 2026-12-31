import 'server-only';
import { requireRole, RoleAuthorizationError } from '@/lib/auth/require-role';
import type { MerchantMemberRole } from './constants';

export interface MerchantRecord {
  id: string;
  owner_id: string;
  business_name: string;
  approval_status: 'pending' | 'approved' | 'rejected' | 'suspended';
  category: string | null;
  town: string | null;
  address: string | null;
  phone: string | null;
  whatsapp_number: string | null;
  rejection_reason: string | null;
  is_demo: boolean;
}

export interface StoreRecord {
  id: string;
  merchant_id: string;
  slug: string;
  name: string;
  category: string;
  description: string;
  town: string | null;
  address: string | null;
  phone: string | null;
  whatsapp_number: string | null;
  is_open: boolean;
  is_approved: boolean;
  busy_mode: boolean;
  busy_extra_minutes: number;
  default_prep_minutes: number;
  is_demo: boolean;
}

export interface MerchantContext {
  supabase: Awaited<ReturnType<typeof requireRole>>['supabase'];
  user: { id: string; email?: string | null };
  roles: string[];
  memberRole: MerchantMemberRole;
  merchant: MerchantRecord;
  store: StoreRecord | null;
}

/**
 * Resolves the authenticated merchant owner or active staff member strictly through requireRole().
 * - Pass { ownerOnly: true } for bank details, earnings, store settings writes, and full product CRUD.
 * - Never leaks another merchant's records (RLS + explicit merchant_id scoping).
 */
export async function getMerchantContext(
  options: { ownerOnly?: boolean } = {}
): Promise<MerchantContext> {
  const { supabase, user, roles } = await requireRole(
    options.ownerOnly ? 'merchant_owner' : 'merchant'
  );

  // 1. Prefer an owned merchant record first
  const { data: ownedMerchant, error: ownedError } = await supabase
    .from('merchants')
    .select('id, owner_id, business_name, approval_status, category, town, address, phone, whatsapp_number, rejection_reason, is_demo')
    .eq('owner_id', user.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (ownedError) {
    throw new RoleAuthorizationError('Unable to load your merchant account.', 500);
  }

  let merchant = ownedMerchant as MerchantRecord | null;
  let memberRole: MerchantMemberRole = 'owner';

  // 2. Otherwise check active merchant_staff_memberships (blocked if ownerOnly)
  if (!merchant) {
    if (options.ownerOnly) {
      throw new RoleAuthorizationError('Only the store owner can access this section.', 403);
    }
    const { data: membership, error: memberError } = await supabase
      .from('merchant_staff_memberships')
      .select('merchant_id, status')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (memberError) {
      throw new RoleAuthorizationError('Unable to verify staff store membership.', 500);
    }
    if (!membership?.merchant_id) {
      throw new RoleAuthorizationError('No active merchant store is linked to your account.', 403);
    }

    const { data: staffMerchant, error: staffMerchantError } = await supabase
      .from('merchants')
      .select('id, owner_id, business_name, approval_status, category, town, address, phone, whatsapp_number, rejection_reason, is_demo')
      .eq('id', membership.merchant_id)
      .maybeSingle();

    if (staffMerchantError || !staffMerchant) {
      throw new RoleAuthorizationError('Unable to load assigned store.', 403);
    }

    merchant = staffMerchant as MerchantRecord;
    memberRole = 'staff';
  }

  if (options.ownerOnly && memberRole !== 'owner') {
    throw new RoleAuthorizationError('Only the store owner can access this section.', 403);
  }

  const { data: storeData } = await supabase
    .from('stores')
    .select('id, merchant_id, slug, name, category, description, town, address, phone, whatsapp_number, is_open, is_approved, busy_mode, busy_extra_minutes, default_prep_minutes, is_demo')
    .eq('merchant_id', merchant.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  return {
    supabase,
    user,
    roles,
    memberRole,
    merchant,
    store: (storeData as StoreRecord | null) ?? null,
  };
}

export function getFirstName(fullName?: string | null): string {
  const clean = (fullName || '').trim();
  if (!clean) return 'Customer';
  return clean.split(/\s+/)[0] || 'Customer';
}
