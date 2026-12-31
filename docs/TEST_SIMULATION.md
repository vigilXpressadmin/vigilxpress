# VigilXpress Phase 3 DEV simulation

This walkthrough is for the DEV project only. Confirm the Supabase dashboard
shows project ref `wnwghmxezppchoskyuot` before running any SQL. Do not use the
Production project. The scripts below are additive/idempotent DEV fixtures; none
of them creates auth users or sends a payment.

## Set up four accounts

Use Gmail plus-addresses so all four messages can arrive in one inbox while
Supabase treats them as different accounts:

1. Customer: `yourname+vx-customer@gmail.com`
2. Merchant: `yourname+vx-merchant@gmail.com`
3. Rider: `yourname+vx-rider@gmail.com`
4. Admin: `yourname+vx-admin@gmail.com`

Replace `yourname` with your Gmail name. Sign up each account in the DEV app and
confirm each email. Keep the customer account as a customer. From the merchant
account, submit the merchant application. From the rider account, complete the
rider onboarding form and upload an identity document, licence, bike papers and
selfie. Do not share passwords or document links in chat.

## Run the three DEV seeds in the Supabase SQL Editor

For each file below, first confirm the DEV project ref shown in the dashboard.
Open the file in VS Code, edit the `v_email` value at the top of its `DO` block
to the matching plus-address, copy the whole file, paste it into the DEV
project's SQL Editor, and click **Run**.

1. `supabase/seed/dev_admin.sql` — use the admin email. This grants the admin
   role to that existing profile.
2. Sign in as admin and approve the pending merchant and rider applications.
   The approvals page records the reason and updates the approved roles.
3. `supabase/seed/dev_test_merchant.sql` — use the merchant email. It reuses the
   account's merchant/store if onboarding created them, marks them approved and
   non-demo, and seeds three available products. The store starts closed so the
   merchant can open it in the app.
4. `supabase/seed/dev_rider.sql` — use the rider email. It ensures the account
   has an approved rider profile assigned to active Ikenne service area and is
   offline until the rider turns availability on.

If a seed reports that an ID or account is already owned by a different user,
stop and check that the email variables and DEV project are correct. Do not
delete or overwrite the conflicting rows to get past the error.

## Browser and device roles

- Laptop, Chrome profile **Admin**: admin approvals and dispatch.
- Laptop, Chrome profile **Merchant**: merchant menu and order actions.
- Laptop, private/incognito window: customer checkout and customer PIN display.
- Phone, Chrome or Safari: rider Jobs, Active, Earnings and Profile.

Use separate browser profiles so each role keeps its own session. For reliable
Paystack testing, use the customer window for checkout and the phone for rider
delivery.

## Nine-step test script

1. **Approve applications.** In the admin profile, open `/admin/approvals`,
   review the merchant and rider documents, enter a reason, and approve each.
   **Expected:** both applications leave the pending queue; the merchant can
   manage a store and the rider can use the online control after the rider seed.

2. **Prepare the store.** In the merchant profile, open `/merchant/products`,
   add one extra menu item, then open `/merchant/settings` and set the store
   open. **Expected:** the three seeded non-demo products and the new item are
   visible; the approved store is discoverable in Ikenne.

3. **Pay as customer.** In the private customer window, add a test product to
   the basket, use an Ikenne delivery address, and pay with Paystack test card
   `4084 0840 8408 4081`, any future expiry date, CVV `408`, and OTP `123456`
   if requested. **Expected:** one successful test payment and a paid order
   appear; no live money is moved.

4. **Accept and prepare.** In the merchant profile, open Orders, accept the
   paid order, start preparation, then mark it ready for pickup. **Expected:**
   each action advances only to the next valid status and the order timeline
   records the transitions.

5. **Dispatch and deliver.** In `/admin/orders`, send an offer to the approved,
   online rider in the order's zone. On the phone, accept the offer, go to the
   pickup, mark it picked up, mark it arriving, then enter the four-digit PIN
   shown in the customer's order details. **Expected:** the offer appears with
   its fee before acceptance; one rider wins; the PIN completes delivery.

6. **Check earnings.** On the phone, open `/rider/earnings`. **Expected:** the
   completed delivery appears in the breakdown and its credited amount is
   reflected in today, week and month totals.

7. **Check wrong-PIN lockout.** Create and pay for a second test order, have
   the merchant accept and mark it ready, and dispatch it to the rider. Enter
   an incorrect PIN five times. **Expected:** the fifth attempt reports the
   15-minute lockout; another attempt is rejected even if the correct PIN is
   entered during the lock.

8. **Check duplicate payment idempotency.** In DEV only, replay the same
   verified Paystack test webhook event/reference once using the configured
   webhook test/replay tool. Do not make a second card charge. **Expected:** the
   second delivery is not duplicated, the payment is not credited twice, and
   the original payment remains paid. If no webhook replay tool is configured,
   use the duplicate-event assertion in `supabase/tests/rls_tests.sql` instead.

9. **Check merchant rejection.** Create and pay for a third test order. Before
   accepting it, have the merchant reject it with a reason. **Expected:** the
   order moves to `refund_pending`, the rejection reason is saved in its
   timeline, and no rider offer is available for that order. A refund is not
   silently marked complete by this action.

## Safe scope and known test limits

- All three seed files are intended for the DEV SQL Editor only. Run them
  yourself; no migration, seed or deployment command is run by this guide.
- Paystack is expected to remain in TEST mode. Never use a real card.
- PIN-lockout testing needs a fresh second order because a successfully
  delivered order is already closed.
- The duplicate-payment replay needs a configured DEV webhook replay tool. The
  RLS test script covers the duplicate-event idempotency assertion if that tool
  is unavailable.
- A merchant rejection moves the order to `refund_pending`; it does not claim
  that an external refund has already been processed.
