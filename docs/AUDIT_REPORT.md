# Website Audit Report

## B1. Understand the business first

This site is a local Nigerian marketplace for food, grocery and everyday essentials, with a strong emphasis on delivery and order tracking. The likely customers are households, office teams, students and local communities in Ogun State, Nigeria, who want convenience, speed and trust. The primary conversion actions are browsing stores, adding items to cart, completing checkout, using WhatsApp for support, and registering as a rider or merchant. The route structure supports discovery and transactions, but trust-building and conversion polish are uneven in a few key places. The strongest commercial flow is checkout + order placement; the weakest areas are legal/SEO support, sticky conversion actions, and admin-specific trust guardrails.

## B2. Missing pages and route gaps

The current app router already contains a solid foundation for a consumer marketplace, but a few pages are still missing or incomplete for a launch-grade experience.

Status overview:

- Privacy Policy — Needed / Present: `app/(marketing)/privacy/page.tsx`
- Terms & Conditions — Needed / Present: `app/(marketing)/terms/page.tsx`
- Warranty & Returns / Refund Policy — Needed / Present: `app/(marketing)/refunds/page.tsx`
- Maintenance Plans / Service Contracts — Needed / Missing
- Service Areas / Locations — Needed / Missing in public marketing routes
- Brands We Carry — Optional / Missing
- Blog / Tips & Guides — Optional / Missing
- BTU / HP Calculator — Optional / Missing
- Careers / Technician Partnership — Optional / Missing
- Thank-you pages / success states — Needed / Missing
- Customer Login or Order Tracking — Optional / Present in account/order routes
- Custom 500/Error boundary page — Needed / Missing
- Catch-all NotFound — Present: `app/not-found.tsx`

### Route and content observations

- Public legal pages already exist and are linked from the footer (`components/Footer.tsx`), which is a good sign.
- The admin route exists (`app/(admin)/admin`), but there is no dedicated public landing page for service area coverage or maintenance plans.
- There is no global error boundary (`app/error.tsx`) to prevent a white-screen crash when an unhandled route or data issue occurs.
- `app/not-found.tsx` is wired and catches unmatched routes, which satisfies the catch-all requirement.
- The current brand and business metadata are centralized in `lib/site.ts`, but they do not include operational details such as address, hours, and service coverage, which limits local SEO and trust.

## B3. Missing features and content

### Audit findings

| Severity | Where | What is wrong | Fix | Effort |
| --- | --- | --- | --- | --- |
| Medium | `components/layout/floating-navbar.tsx`, `components/Footer.tsx`, `lib/site.ts` | The site has a footer CTA and social links, but no sticky WhatsApp floating button or persistent click-to-call pattern. This is a missed conversion opportunity on mobile. | Add a fixed bottom-right WhatsApp button using `waLink()` and a `tel:` fallback for mobile call users. Keep it out of the way of the bottom nav and ensure contrast/accessibility are correct. | S |
| Medium | `lib/site.ts`, `app/(marketing)/contact/page.tsx`, `app/(marketing)/about/page.tsx` | Business details are thin: there is a phone number, email and social links, but no explicit office address, service hours, and service-area scope in a single source of truth. | Expand `SITE` to include `address`, `hours`, `serviceAreaSummary`, and optionally `mapUrl`; surface that information in the contact and about pages. | S |
| Medium | `app/layout.tsx`, `app/(auth)/login/page.tsx`, `app/(admin)/admin/layout.tsx` | Admin/login flows are not explicitly protected with noindex instructions, and the admin route is not obviously isolated from search indexing. | Set page-level `metadata` or `robots` rules for admin-only routes and add a dedicated admin login/guard experience where appropriate. | S |
| High | `app/not-found.tsx`, app route structure, `app/(marketing)/layout.tsx` | The site handles unknown routes, but it does not have a branded `app/error.tsx` boundary. A runtime crash would still surface a generic white-screen failure instead of a safer recovery state. | Add a global `error.tsx` boundary with a retry button and a link back to home. Keep the message user-friendly and non-technical. | M |
| Medium | `app/(marketing)/privacy/page.tsx`, `app/(marketing)/terms/page.tsx`, `app/(marketing)/refunds/page.tsx` | The legal pages exist, but they are not backed by a consistent trust and policy review process. The repo should keep these pages in sync with actual operational policies and payment flows. | Define a legal policy checklist for each change to pricing, refunds, rider, or merchant onboarding; review the pages before launch. | S |
| Medium | `app/(marketing)/faq/page.tsx`, `app/(marketing)/how-it-works/page.tsx`, `app/(marketing)/stores/page.tsx` | The site has education and browsing pages, but it lacks a high-intent local-content layer such as service areas, maintenance plans, or a quick buying guide. These topics strongly support local SEO and conversion. | Add a small service-area page, a maintenance plan page, and a conversion-oriented guide section with local keywords. | M |
| Low | `components/Footer.tsx` | Footer links are present, but there is no explicit mention of warranty or service-area coverage in the legal or quick-links sections. This weakens consumer confidence. | Add a `Warranty / Returns` link if the policy is kept in one place and add a clear `Service areas` link in the footer. | S |
| Medium | `app/(auth)/login/page.tsx`, `app/(auth)/register/page.tsx`, checkout flows | The auth and purchase flow is functional, but the user journey is missing explicit success states and post-submit tracking for key conversions such as registration, checkout, and support requests. | Add a success page or modal state after account creation and order submission, with a clear next action (continue shopping, track order, or WhatsApp us). | M |

### Bottom line

The app is already beyond a blank template and has most of the essential commerce plumbing in place. The biggest launch risks are not core functionality, but conversion quality and trust: sticky conversion actions, stronger local business information, error handling, and a better set of legal and location pages. These are all solvable in a focused patch cycle without redesigning the platform.
