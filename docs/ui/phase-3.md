# Phase 3 UI brief

This brief is the acceptance checklist for rider operations, admin dispatch and
approvals. UI implementation must follow it; it does not authorize or describe
push notifications.

## Shared layout and interaction rules

- Reuse `DashboardShell`, its four-item rider `BottomNav`, and the components in
  `components/ui/design-system.tsx`. Keep the main content clear of the fixed
  bottom navigation and safe-area inset.
- Use the existing spacing tokens at 4/8/12/16/24px increments, the existing
  rounded-xl control/card treatment, and no more than two font weights in each
  screen section.
- Give each screen one visually dominant action. On mobile, keep its primary
  action in a sticky bar above the bottom navigation and safe area. Use at least
  48px controls; admin row actions remain contextual and keyboard reachable.
- Keep status-chip colours consistent with `StatusChip`. Format money with
  `en-NG` Naira formatting. Use clear, plain Nigerian English.
- Every live screen needs a skeleton, a useful empty state, a retryable error
  state, a successful-action confirmation and an offline state. Do not treat
  missing data as a success.
- Keep motion to 150–200ms, honor reduced-motion preferences, show visible
  focus, preserve AA contrast, and prevent horizontal page scrolling at 360px.
- Use fixed image ratios for document previews. Never show a rider document using
  a public URL; admins open a time-limited signed URL only after authorization.

## Rider onboarding and Profile — `/rider/profile`

**Layout:** A single-column profile form in the rider dashboard shell. Sections:
name and phone (existing profile), plate number, bank details, then four
document rows: identity, licence, bike papers and selfie. Each row shows file
type/size constraints and its review status. Keep the submit/save action sticky
above the bottom navigation.

**Primary action:** `Submit for approval` before approval; `Save changes` after
approval.

**States and exact copy:**

- Loading: `Loading your rider profile…`
- No rider application: heading `Rider profile`; helper `Add your details and documents to apply for rider access.`
- Required fields missing: `Complete the required fields and add all four documents.`
- Unsupported or oversized file: `Choose a JPEG, PNG, WebP or PDF file up to 1 MB.`
- Uploading: `Uploading {document name}…`; compress image files before upload.
- Saving: `Submitting your application…`
- Submitted/pending: heading `Pending approval`; body `Your documents are with our team for review. You cannot go online until your rider account is approved.`
- Rejected: heading `Changes needed`; body `Your application was not approved: {reason}. Update the details or documents and submit again.`
- Approved: heading `Rider profile`; status `Approved`; success `Your profile has been saved.`
- Load/save error: `We could not load or save your rider profile. Check your connection and try again.` Action `Try again`.
- Offline: banner `You’re offline. Your changes will not be sent until you reconnect.`
- Logout: button `Log out`; success `You have been logged out.`
- Install help: heading `Install the rider app`; body `Add VigilXpress to your home screen for quicker access.`

## Rider Jobs — `/rider/jobs`

**Layout:** Availability and location-permission explanation at top, followed by
open offer cards. Each card shows pickup name and area, drop-off area, distance,
fee, a 30-second countdown, and separate Accept/Decline controls. Offer fee is
visible before accepting. Keep availability and offer actions at least 48px.

**Primary action:** `Go online` when approved and offline; otherwise `Accept job`
on the active offer card.

**States and exact copy:**

- Loading: `Checking your rider status…`
- Unapproved: heading `Pending approval`; body `You cannot go online until your rider account is approved.`
- Location explanation: `Location is used only while you are online to share your live position with dispatch. Allow location to receive nearby jobs.`
- Permission denied: `Location access is off. Allow location in your browser settings, then try again.` Action `Try again`.
- Offline: status `Offline`; body `Go online to receive delivery offers.`
- Connecting: `Connecting to dispatch…`
- Online, no offers: heading `You’re online`; body `No jobs nearby right now. Keep this screen open and we’ll show new offers here.`
- Offer: heading `New delivery offer`; labels `Pickup`, `Drop-off`, `Distance`, `Your fee`; countdown `Offer closes in {seconds}s`; actions `Accept` and `Decline`.
- Accepting: `Accepting job…`
- Accepted: `Job accepted. Open Active to continue.`
- Lost race: `This job was taken by another rider.`
- Expired: `This offer has expired. Stay online for another job.`
- Declined: `Offer declined.`
- Error: `We could not update your jobs. Check your connection and try again.` Action `Try again`.
- Offline: `You’re offline. Reconnect to receive live job offers.`

## Rider Active delivery — `/rider/active`

**Layout:** Active order summary (collapsible), a four-step status indicator
(`Go to pickup`, `Picked up`, `Arriving`, `Enter PIN`), pickup/drop-off areas,
and Navigate, Call and WhatsApp links for merchant and customer. GPS is active
only while the rider is online and has an active delivery. Delivery completion
is available only through the 4-digit PIN pad.

**Primary action:** The next valid transition button; at the final step,
`Verify PIN`.

**States and exact copy:**

- Loading: `Loading your active delivery…`
- No active job: heading `No active delivery`; body `Accepted jobs will appear here.` Action `View Jobs`.
- Assigned: step `Go to pickup`; action `Confirm pickup`.
- Pickup success: `Pickup confirmed. Head to the customer.`
- Picked up: step `Picked up`; action `Mark as arriving`.
- In transit: step `Arriving`; action `Enter PIN`.
- PIN prompt: heading `Enter delivery PIN`; body `Ask the customer for their 4-digit PIN.` Action `Verify PIN`.
- Invalid PIN: `That PIN is incorrect. {attempts} attempts remaining.`
- Locked: `PIN entry is locked for 15 minutes after too many incorrect attempts.`
- Delivered: `Delivery completed. Your earnings have been updated.`
- Concurrent/stale transition: `This delivery has changed. Refresh to see the latest status.` Action `Refresh`.
- Error: `We could not update this delivery. Check your connection and try again.` Action `Try again`.
- Offline: `You’re offline. Status changes and location updates are paused.`

## Rider Earnings — `/rider/earnings`

**Layout:** Today, week and month totals above a per-delivery ledger breakdown.
Rows include delivery date, order reference and credited amount.

**Primary action:** `Refresh earnings`.

**States and exact copy:**

- Loading: `Loading your earnings…`
- Empty: heading `No delivery earnings yet`; body `Completed deliveries will appear here after the customer confirms the PIN.`
- Loaded: labels `Today`, `This week`, `This month`, and `Delivery earnings`; amounts use Naira formatting.
- Error: `We could not load your earnings. Try again.` Action `Try again`.
- Offline: `You’re offline. Showing the last loaded earnings, if available.`

## Admin Approvals — `/admin/approvals`

**Layout:** Tabs `Merchants` and `Riders`; a queue row opens applicant details and
document review. Rider documents are opened through short-lived signed URLs.
Approve/reject uses a reason field and a confirmation step.

**Primary action:** `Review application`; inside the review panel, one of
`Approve` or `Reject`.

**States and exact copy:**

- Loading: `Loading applications…`
- Empty merchant tab: `No merchant applications are waiting for review.`
- Empty rider tab: `No rider applications are waiting for review.`
- Error: `We could not load applications. Try again.` Action `Try again`.
- Document loading: `Opening document…`
- Document unavailable: `This document could not be opened. Try again.` Action `Try again`.
- Missing reason: `Add a reason before submitting your decision.`
- Approving: `Approving application…`
- Approved: `Application approved.`
- Rejecting: `Rejecting application…`
- Rejected: `Application rejected. The reason has been saved.`
- Offline: `You’re offline. Application decisions cannot be submitted.`

## Admin Orders and manual dispatch — `/admin/orders`

**Layout:** Attention queue above live orders table; filters for status, town and
attention; row details include `order_events` timeline. Assignment dialog lists
only approved, online riders in the order’s zone. Transfer dialog collects a
reference and note. Keep the table usable at tablet widths without page-level
horizontal overflow.

**Primary action:** `Assign rider` on a ready order needing dispatch; other row
actions remain visible but secondary.

**States and exact copy:**

- Loading: `Loading orders…`
- Empty: heading `No orders yet`; body `Orders will appear here when customers check out.`
- No filter matches: `No orders match these filters.` Action `Clear filters`.
- Attention: chip `Needs attention`.
- No eligible riders: `No approved online riders are available in this delivery zone.`
- Assigning: `Sending offer to {rider name}…`
- Assigned/offer sent: `Rider offer sent. The rider must accept it before pickup.`
- Transfer validation: `Enter a transfer reference and a short note.`
- Marking paid: `Recording transfer…`
- Transfer success: `Transfer recorded and payment marked as paid.`
- Timeline loading: `Loading order timeline…`
- Error: `We could not load or update orders. Try again.` Action `Try again`.
- Offline: `You’re offline. Live order updates are paused.`

## Admin Riders — `/admin/riders`

**Layout:** Searchable rider table with name, phone, plate, zone, approval,
online status and last-seen time. A row opens profile/document status and
suspend/reinstate controls with a required reason.

**Primary action:** `Suspend rider` or `Reinstate rider`, depending on current
status.

**States and exact copy:**

- Loading: `Loading riders…`
- Empty: heading `No riders found`; body `Approved rider profiles will appear here.`
- Error: `We could not load riders. Try again.` Action `Try again`.
- Online: `Online`; offline: `Offline`; unknown location: `Last seen unavailable`.
- Missing reason: `Add a reason before changing rider access.`
- Suspending: `Suspending rider…`
- Suspended: `Rider access suspended.`
- Reinstating: `Reinstating rider…`
- Reinstated: `Rider access reinstated.`
- Offline: `You’re offline. Rider status may be out of date.`

## Global install and connectivity UI

- Install prompt appears once per app until dismissed or installed, is
  dismissible, and never covers the primary action or bottom navigation.
- Prompt title: `Install {app name}`; action `Install app`; dismiss label
  `Dismiss install prompt`.
- iPhone help: `In Safari, tap Share, scroll down and tap Add to Home Screen.`
- Android/Chrome help: `In Chrome, open the menu and choose Install app or Add to Home screen.`
- Offline banner: `You’re offline. Some actions are unavailable until you reconnect.`
- Reconnected status: `You’re back online.`

## Viewport and acceptance checklist

- Rider screens: capture at 360×800, 390×844 and 768×1024.
- Admin Approvals, Orders and Riders: capture at 360×800, 390×844,
  768×1024 and 1440×900.
- Cover loading, empty, error, success, offline, approval, permission-denied,
  race-lost and PIN-lockout states where applicable.
- At 360px, verify no horizontal page scroll, no clipped category/document
  labels, no banner overlap, no primary action hidden by the bottom navigation,
  stable image dimensions and visible keyboard focus.
- Verify prefers-reduced-motion, readable StatusChip colours, minimum 48px
  targets, Naira formatting, and the same responsive behavior on all rider roles.
