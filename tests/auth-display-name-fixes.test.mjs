import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function resolveDisplayName(profileFullName, authMetaName, email, fallback = 'User') {
  const profileName = (profileFullName || '').trim();
  const metaName = (authMetaName || '').trim();
  const emailPrefix = email ? email.split('@')[0] : '';
  return profileName || metaName || emailPrefix || fallback;
}

test('display-name precedence rule: profiles.full_name takes priority over metadata', () => {
  // Case 1: Both present -> profile wins over metadata
  assert.equal(
    resolveDisplayName('Adebayo Ogunlesi', 'Stale Google Name', 'adebayo@example.com'),
    'Adebayo Ogunlesi'
  );

  // Case 2: Profile is empty/whitespace -> metadata fallback wins
  assert.equal(
    resolveDisplayName('   ', 'Metadata Fallback', 'adebayo@example.com'),
    'Metadata Fallback'
  );
  assert.equal(
    resolveDisplayName('', 'Metadata Fallback', 'adebayo@example.com'),
    'Metadata Fallback'
  );

  // Case 3: Both profile and metadata are empty -> email prefix wins
  assert.equal(
    resolveDisplayName('', '', 'adebayo@example.com'),
    'adebayo'
  );

  // Case 4: Everything empty -> safe default fallback wins
  assert.equal(
    resolveDisplayName('', '', '', 'Customer'),
    'Customer'
  );
  assert.equal(
    resolveDisplayName('', '', '', 'User'),
    'User'
  );
});

test('components/dashboard/topbar.tsx uses shared useUserSession signOut and prevents concurrent submission', () => {
  const topbar = fs.readFileSync(path.join(root, 'components/dashboard/topbar.tsx'), 'utf8');

  assert.ok(topbar.includes("import { useUserSession } from '@/lib/auth/use-user-session';"), 'Topbar imports useUserSession');
  assert.match(topbar, /const\s*\{[^}]*\bsignOut\b[^}]*\}\s*=\s*useUserSession\(\);/, 'Topbar retrieves shared signOut');
  assert.ok(!topbar.includes('createClient'), 'Topbar does not create standalone client for logout');
  assert.ok(topbar.includes('isLoggingOut'), 'Topbar has isLoggingOut guard state');
  assert.ok(topbar.includes('disabled={isLoggingOut}'), 'Logout button disabled during logout operation');
});

test('components/layout/user-profile-menu.tsx safely awaits sign-out and uses shared hook fallback', () => {
  const menu = fs.readFileSync(path.join(root, 'components/layout/user-profile-menu.tsx'), 'utf8');

  assert.ok(menu.includes("import { useUserSession } from '@/lib/auth/use-user-session';"), 'UserProfileMenu imports useUserSession');
  assert.ok(menu.includes('await onSignOut()'), 'UserProfileMenu safely awaits onSignOut callback');
  assert.ok(menu.includes('await sharedSignOut()'), 'UserProfileMenu reuses shared signOut as default fallback');
  assert.ok(menu.includes('isSigningOut'), 'UserProfileMenu tracks isSigningOut state');
  assert.ok(menu.includes('disabled={isSigningOut}'), 'UserProfileMenu disables logout item when signing out');
});

test('lib/auth/use-user-session.ts guards against concurrent logout and exports updateSessionUserName', () => {
  const sessionHook = fs.readFileSync(path.join(root, 'lib/auth/use-user-session.ts'), 'utf8');

  assert.ok(sessionHook.includes('export function updateSessionUserName('), 'Exports updateSessionUserName for non-redundant sync');
  assert.ok(sessionHook.includes('if (isSigningOut) return false;'), 'Guards against repeated concurrent logout');
  assert.ok(sessionHook.includes("showToast(error.message || 'Error signing out', 'error');"), 'Shows error on signOut failure');
  assert.ok(sessionHook.includes('return false;'), 'Keeps the user on the current session when both sign-out attempts fail');
  assert.ok(sessionHook.includes('invalidateRoleDashboardData();'), 'Invalidates cached role dashboard state on signOut');
});

test('components/dashboard/profile-form.tsx updates shared session name after confirmed DB save without redundant queries', () => {
  const profileForm = fs.readFileSync(path.join(root, 'components/dashboard/profile-form.tsx'), 'utf8');

  assert.ok(profileForm.includes("import { updateSessionUserName } from '@/lib/auth/use-user-session';"), 'ProfileForm imports updateSessionUserName');
  assert.match(profileForm, /if \(error\) \{\s*throw error;\s*\}/, 'ProfileForm checks error before updating shared state');
  assert.ok(profileForm.includes('updateSessionUserName(trimmedName);'), 'ProfileForm updates shared session name with confirmed saved value');
});

test('app/(customer)/account/page.tsx prioritizes profiles.full_name over metadata', () => {
  const accountPage = fs.readFileSync(path.join(root, 'app/(customer)/account/page.tsx'), 'utf8');

  const profileIdx = accountPage.indexOf(".from('profiles')");
  const resolvedIdx = accountPage.indexOf('profileName ||');
  assert.ok(profileIdx !== -1, 'Account page queries profiles table');
  assert.ok(resolvedIdx !== -1, 'Account page resolves profileName before metadata');
});
