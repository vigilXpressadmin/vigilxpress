import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const migrationName = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .find((name) => name.includes('phase_3_rider_admin_dispatch'));

assert.ok(migrationName, 'Phase 3 rider/dispatch migration exists');

const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations', migrationName),
  'utf8'
);
const autoOfferMigrationName = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .find((name) => name.includes('auto_offer_ready_delivery_groups'));
assert.ok(autoOfferMigrationName, 'Automatic rider-offer migration exists');
const autoOfferMigration = fs.readFileSync(
  path.join(root, 'supabase/migrations', autoOfferMigrationName),
  'utf8'
);
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('automatic offers wait for every paid group order to be ready', () => {
  assert.match(autoOfferMigration, /create or replace function private\.offer_ready_delivery_group/i);
  assert.match(autoOfferMigration, /from public\.order_groups as og[\s\S]*where og\.id = new\.order_group_id\s+for update/i);
  assert.match(autoOfferMigration, /v_group_status <> 'paid'/i);
  assert.match(autoOfferMigration, /o\.status <> 'ready_for_pickup'/i);
  assert.match(autoOfferMigration, /dj\.status = 'pending_assignment'[\s\S]*dz\.is_active[\s\S]*sa\.is_active/i);
  assert.match(autoOfferMigration, /create trigger offer_delivery_group_when_ready[\s\S]*after update of status on public\.orders[\s\S]*new\.status = 'ready_for_pickup'/i);
});

test('automatic offers target eligible zoned riders, exclude the customer, and avoid duplicate live offers', () => {
  assert.match(autoOfferMigration, /r\.approval_status = 'approved'[\s\S]*r\.is_online[\s\S]*r\.service_area_id = v_job\.service_area_id/i);
  assert.match(autoOfferMigration, /r\.user_id <> v_customer_id[\s\S]*private\.has_active_role\(r\.user_id, 'rider'\)/i);
  assert.match(autoOfferMigration, /existing\.delivery_job_id = v_job\.id[\s\S]*existing\.rider_id = r\.id[\s\S]*existing\.status in \('offered', 'accepted'\)/i);
  assert.match(migration, /create or replace function public\.accept_delivery_offer[\s\S]*for update[\s\S]*update public\.delivery_assignments[\s\S]*else 'cancelled' end/i);
});

test('rider onboarding reuses rider and document tables and keeps applicants pending', () => {
  assert.match(migration, /create table if not exists public\.rider_bank_accounts/i);
  assert.doesNotMatch(migration, /create table if not exists public\.(delivery_jobs|delivery_assignments|riders|rider_documents)\b/i);
  assert.match(migration, /create or replace function public\.submit_rider_onboarding/i);
  assert.match(migration, /'VX-RDR-' \|\| translate\(upper\(substr\(md5\(gen_random_uuid\(\)::text\), 1, 6\)\), '01', 'AB'\)/i);
  assert.match(migration, /private\.has_active_role\(v_user_id, 'customer'\)/i);
  assert.match(migration, /insert into public\.riders \(user_id, approval_status, is_online, service_area_id, plate_number\)\s*values \(v_user_id, 'pending', false/i);
  assert.match(migration, /rider_documents \(rider_id, type, storage_path, status\)\s*values \(v_rider\.id, v_document ->> 'type', v_document ->> 'path', 'pending'\)/i);
});

test('install prompt flows with page content outside apps with bottom navigation', () => {
  const installExperience = read('components/pwa/install-experience.tsx');
  assert.match(installExperience, /const fixedInstallPrompt = pathname\.startsWith\('\/rider'\) \|\| pathname\.startsWith\('\/merchant'\)/);
  assert.match(installExperience, /fixedInstallPrompt \? 'fixed inset-x-3 bottom-\[calc\(7\.5rem\+env\(safe-area-inset-bottom\)\)\] z-40' : 'relative mx-3 my-4'/);
});

test('rider documents stay private, owner-folder scoped and size/type limited', () => {
  assert.match(migration, /'rider-documents',\s*'rider-documents',\s*false,\s*1048576/i);
  assert.match(migration, /array\['image\/jpeg', 'image\/png', 'image\/webp', 'application\/pdf'\]/i);
  assert.match(migration, /bucket_id = 'rider-documents'[\s\S]*storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/i);
  assert.match(migration, /create policy rider_documents_self_upload/i);
  assert.match(migration, /create policy rider_documents_self_read/i);
  assert.match(migration, /create policy rider_documents_admin_read[\s\S]*public\.is_admin\(\)/i);
  assert.match(migration, /create policy accounts_user_roles_own_rider_select[\s\S]*user_id = \(select auth\.uid\(\)\) and role = 'rider'/i);
});

test('manual dispatch is admin-only, zone-checked, locked and blocks self-assignment', () => {
  assert.match(migration, /create or replace function public\.admin_assign_rider/i);
  assert.match(migration, /if not public\.is_admin\(\) then/i);
  assert.match(migration, /from public\.riders as r[\s\S]*for update/i);
  assert.match(migration, /from public\.delivery_jobs as dj[\s\S]*for update/i);
  assert.match(migration, /a rider cannot be assigned their own customer order/i);
  assert.match(migration, /a rider cannot accept their own customer order/i);
  assert.match(migration, /dz\.service_area_id = v_rider\.service_area_id/i);
  assert.match(migration, /revoke all on function public\.admin_assign_rider\(uuid, uuid\) from public, anon/i);
});

test('live offers are limited to the approved online rider and expire after 30 seconds', () => {
  assert.match(migration, /create or replace function public\.is_rider_offer_visible/i);
  assert.match(migration, /da\.offered_at > now\(\) - interval '30 seconds'/i);
  assert.match(migration, /r\.is_online[\s\S]*r\.approval_status = 'approved'[\s\S]*dz\.service_area_id = r\.service_area_id/i);
  assert.match(migration, /create policy delivery_assignments_participant_read[\s\S]*public\.is_admin\(\)[\s\S]*rider_id in[\s\S]*status = 'accepted'[\s\S]*status = 'offered' and public\.is_rider_offer_visible\(delivery_job_id\)/i);
  assert.match(migration, /update public\.delivery_assignments[\s\S]*else 'cancelled' end/i);
  assert.match(migration, /alter publication supabase_realtime add table public\.delivery_jobs/i);
  assert.match(migration, /alter publication supabase_realtime add table public\.delivery_assignments/i);
});

test('location updates are bounded and only allowed during an active online delivery', () => {
  assert.match(migration, /create or replace function public\.update_rider_location/i);
  assert.match(migration, /now\(\) - interval '10 seconds'/i);
  assert.match(migration, /r\.approval_status = 'approved'[\s\S]*r\.is_online[\s\S]*da\.status = 'accepted'[\s\S]*dj\.status in \('assigned', 'picked_up', 'in_transit'\)/i);
});

test('earnings RPC returns only the authenticated rider’s credited delivery entries', () => {
  assert.match(migration, /create or replace function public\.rider_get_earnings/i);
  assert.match(migration, /r\.user_id = v_user_id[\s\S]*le\.entry_type = 'rider_delivery'[\s\S]*le\.direction = 'credit'/i);
  assert.match(migration, /revoke all on function public\.rider_get_earnings\(\) from public, anon/i);
});

test('rider and admin APIs enforce role checks and call the existing privileged RPCs', () => {
  const riderAction = read('app/api/rider/jobs/[id]/route.ts');
  const riderOrderAction = read('app/api/rider/orders/[id]/route.ts');
  const locationRoute = read('app/api/rider/location/route.ts');
  const earningsRoute = read('app/api/rider/earnings/route.ts');
  const assignRoute = read('app/api/admin/orders/assign/route.ts');
  const transferRoute = read('app/api/admin/orders/[id]/transfer/route.ts');
  const documentsRoute = read('app/api/admin/partner-applications/[id]/documents/route.ts');

  assert.match(riderAction, /requireRole\('rider'\)/);
  assert.match(riderAction, /accept_delivery_offer/);
  assert.match(riderAction, /decline_delivery_offer/);
  assert.match(riderOrderAction, /verify_delivery_pin/);
  assert.match(riderOrderAction, /transition_order/);
  assert.match(locationRoute, /update_rider_location/);
  assert.match(earningsRoute, /rider_get_earnings/);
  assert.match(assignRoute, /requireRole\('admin'\)/);
  assert.match(assignRoute, /admin_assign_rider/);
  assert.match(transferRoute, /requireRole\('admin'\)/);
  assert.match(transferRoute, /admin_mark_paid_by_transfer/);
  assert.match(documentsRoute, /requireRole\('admin'\)/);
  assert.match(documentsRoute, /createSignedUrls\(docs\.map\(\(document\) => document\.path\), 300\)/);
});

test('admin rider suspension and approval document controls use audited server routes', () => {
  const reviewRoute = read('app/api/admin/partner-applications/[id]/review/route.ts');
  const riderStatusRoute = read('app/api/admin/riders/[id]/status/route.ts');
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations', migrationName), 'utf8');

  assert.match(reviewRoute, /requireRole\('admin'\)/);
  assert.match(reviewRoute, /admin_review_partner_application/);
  assert.match(riderStatusRoute, /requireRole\('admin'\)/);
  assert.match(riderStatusRoute, /admin_set_rider_status/);
  assert.match(migration, /insert into public\.audit_logs[\s\S]*'rider_suspended'[\s\S]*'rider_reinstated'/i);
});
