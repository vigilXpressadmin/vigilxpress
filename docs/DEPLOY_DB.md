# Database deployment and Phase 1A verification

This guide covers a DEV Supabase project first, then a later production rollout.
Do not run local Supabase commands: Docker is not required for these steps.

## Existing migration baseline

The repository migration baseline had been repaired for the known clean-project
failures: `0009_order_payment_policies.sql` no longer contains unsupported
`CREATE POLICY IF NOT EXISTS` statements, and the accounts migration now adds
missing `profiles.email` and `stores.owner_id` compatibility columns before use.
The Phase 1A migrations remain additive and are applied after the repaired baseline.

An existing DEV or production project may already have its own migration history.
Do not mark remote versions as applied or skip old versions. Inspect
`supabase migration list --linked` and reconcile any baseline differences before
pushing. Do not edit applied migration versions on a remote project as a substitute
for a forward migration.

## 1. Prepare a disposable DEV project

1. Create a new Supabase project from the dashboard. Record its project ref, database
   password, project URL, publishable key (or legacy anon key), and service-role key.
2. Keep the project empty of production data. The SQL test script inserts temporary
   `auth.users` and business fixtures inside a transaction.
3. Install or use Supabase CLI 2.117.0 or later. From the repository root, run:

   ```powershell
   supabase --version
   supabase login
   supabase link --project-ref <DEV_PROJECT_REF>
   ```

   If PowerShell blocks the globally installed `supabase.ps1`, run the same CLI
   commands through `cmd /c`, for example:

   ```powershell
   cmd /c "supabase link --project-ref <DEV_PROJECT_REF>"
   ```

   Enter the DEV database password when the CLI prompts for it.
4. Review the remote migration history:

   ```powershell
   supabase migration list --linked
   ```

   Confirm the local repaired baseline matches the remote project's intended schema
   before attempting a fresh push.
5. After the baseline is reconciled, preview the pending versions and apply them:

   ```powershell
   supabase db push --linked --dry-run
   supabase db push --linked
   supabase migration list --linked
   ```

   Confirm that these versions are applied:

   - `20261228115052` — schema additions, role/RLS changes, service-fee settings,
     delivery fee bands, and protected rate-limit storage.
   - `20261228115308` — order/payment/PIN/dispatch RPCs and the server-only
     per-user rate limiter.

The dry run lists pending migrations but does not parse or execute their SQL. It is
not a substitute for the DEV push or the SQL behavior tests below.

## 2. Configure DEV application and Edge Function secrets

For the DEV deployment in Vercel (or the chosen host), set the values from the DEV
project:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | DEV project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | DEV publishable key; if unavailable, set `NEXT_PUBLIC_SUPABASE_ANON_KEY` instead |
| `SUPABASE_SERVICE_ROLE_KEY` | DEV service-role secret; server-side only, never `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_SITE_URL` | The DEV app's public URL, or `http://localhost:3000` for local app development |
| `NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY` | Paystack test public key |
| `PAYSTACK_SECRET_KEY` | Paystack test secret key |
| `NEXT_PUBLIC_SHOW_DEMO` | `true` only when intentionally previewing clearly labelled demo data; otherwise `false` |

Use the **Edge Functions** secret store for the DEV project as well. The payment
functions require `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`PAYSTACK_SECRET_KEY`, and `NEXT_PUBLIC_SITE_URL`. Set secrets without committing
them:

```powershell
supabase secrets set --project-ref <DEV_PROJECT_REF> `
  SUPABASE_URL=<DEV_SUPABASE_URL> `
  SUPABASE_SERVICE_ROLE_KEY=<DEV_SERVICE_ROLE_KEY> `
  PAYSTACK_SECRET_KEY=<PAYSTACK_TEST_SECRET> `
  NEXT_PUBLIC_SITE_URL=<DEV_APP_URL>
```

For local app development, copy `.env.example` to `.env.local`, fill in the same DEV
values, and never commit `.env.local`. In the Paystack test dashboard, configure the
webhook URL as `<DEV_APP_URL>/api/payments/webhook`.

Deploy the changed functions after configuring secrets:

```powershell
supabase functions deploy create-customer-payment --project-ref <DEV_PROJECT_REF>
supabase functions deploy verify-customer-payment --project-ref <DEV_PROJECT_REF>
supabase functions deploy paystack-webhook --project-ref <DEV_PROJECT_REF>
supabase functions deploy calculate-merchant-allocations --project-ref <DEV_PROJECT_REF>
```

`calculate-merchant-allocations` is retained as a disabled (410) compatibility
endpoint; settlement entries are now written by PIN verification.
Keep the service-role key in server/Edge Function settings only.

## 3. Run the DEV SQL security/workflow tests

1. Open **SQL Editor** in the DEV project.
2. Paste and run the complete [`supabase/tests/rls_tests.sql`](../supabase/tests/rls_tests.sql)
   script after both Phase 1A migrations are applied.
3. Require the final result row:

   ```text
   RLS and payment workflow checks passed; fixture transaction rolled back.
   ```

   The script checks customer/merchant/rider row isolation, rejected direct client
   writes, allowed order transitions, five-attempt PIN lockout, amount mismatch
   rejection, payment idempotency, DB-derived checkout pricing, request throttling,
   and admin transfer auditing. Its `ROLLBACK` removes its fixture rows.
4. In DEV only, also verify the app flows:
   - Create a customer order and inspect `order_groups.payable_kobo` and the
     initialized `payments` row. Change a client-supplied price in a request and
     confirm it does not affect the database total.
   - Use a Paystack test transaction. Confirm that a mismatched reference, amount,
     currency, or status is rejected, and that replaying a valid webhook does not
     create duplicate events.
   - Confirm the successful customer payment response displays the delivery PIN
     only to that signed-in customer. The raw PIN is not stored in the database.
   - Accept one offer from two rider sessions at the same time; only one should
     succeed. Confirm offline riders and riders outside the offer's service area
     cannot see/accept it.
   - Try direct client writes to orders, payments, order events, delivery
     assignments, and delivery proofs; each must fail. Confirm other customers'
     order rows are not visible.
   - With `NEXT_PUBLIC_SHOW_DEMO=false`, confirm no demo store is listed; when true,
     confirm every demo listing is labelled Demo and has no verified badge or rating.

## 4. Production rollout (only after DEV passes)

1. Back up the production database and confirm its migration history and schema.
   Do not assume production is in the same state as a clean project.
2. Add the production migrations through the normal reviewed deployment branch.
   Link the CLI to production only when intentionally releasing:

   ```powershell
   supabase link --project-ref <PRODUCTION_PROJECT_REF>
   supabase migration list --linked
   supabase db push --linked --dry-run
   ```

3. Confirm the dry-run includes only the expected reviewed migrations and that the
existing migration baseline is reconciled. Then run:

   ```powershell
   supabase db push --linked
   supabase migration list --linked
   ```

4. Set the production environment variables separately. Use the production
   Supabase URL, public key and service-role key, Paystack **live** keys, and
   `NEXT_PUBLIC_SHOW_DEMO=false`. Set equivalent Edge Function secrets on the
   production project and deploy the reviewed functions.
5. Smoke-test customer checkout, webhook verification, customer PIN display,
   rider offer acceptance and administrator transfer marking. Check Vercel and
   Supabase logs for errors before considering the rollout complete.

## Rollback notes

These are forward/additive migrations. Do not delete migration-history rows or
manually reverse the scripts in production. Disable the affected server route or
function and roll forward with a reviewed corrective migration if a production
issue occurs. Fee values can be edited through the admin-only
`admin_update_financial_setting` RPC and the admin-only delivery-zone update policy.
