import LegalPage from '@/components/LegalPage';
import { SITE } from '@/lib/site';

export const metadata = { title: 'Terms of Service' };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="October 2026"
      intro={`These terms apply when you use ${SITE.name} in Ogun State, Nigeria.`}
    >
      <h2>1. The marketplace</h2>
      <p>{SITE.name} connects customers with independent restaurants, kitchens and stores, and coordinates orders with independent delivery riders. Merchants prepare and sell their own goods; riders handle delivery; we provide the ordering, payment and tracking platform. Coverage is limited to the locations shown on our site and may change.</p>

      <h2>2. Accounts</h2>
      <p>Provide accurate account and delivery information and keep it current. You are responsible for activity under your account and must protect your sign-in details. Do not impersonate another person or use another person&apos;s payment method without permission. We may restrict accounts for fraud, abuse or serious breaches of these terms.</p>

      <h2>3. Orders and prices</h2>
      <ul>
        <li>Merchants set their own product descriptions, prices and availability, which may change.</li>
        <li>An order is confirmed only after our server verifies payment.</li>
        <li>Delivery and service fees are displayed before payment; the checkout total is the amount due.</li>
        <li>A merchant may reject an order if it cannot be fulfilled. We will notify you and handle any refund under our <a href="/refunds" className="text-brand-600 underline">Refunds policy</a>.</li>
      </ul>

      <h2>4. Payments</h2>
      <p>Payments are processed by Paystack under its own terms. We do not store your full card details. A successful transaction authorizes payment of the amount shown at checkout. If a debit is not confirmed or an order is cancelled, the refund process and timing are explained in our Refunds policy.</p>

      <h2>5. Delivery and handover</h2>
      <ul>
        <li>Delivery estimates can change due to traffic, weather, merchant preparation and other conditions.</li>
        <li>Keep your delivery PIN private and share it only at handover, once you have received your order.</li>
        <li>Do not mark an order complete or share the PIN before the goods are handed to you.</li>
        <li>Riders may not collect cash for orders. Use only payment methods presented by the platform.</li>
      </ul>

      <h2>6. Merchant and rider partners</h2>
      <p>Restaurants, kitchens, other stores, merchants and riders are independent partners, not employees or agents of {SITE.name}. Merchants are responsible for their products, food safety, pricing and fulfilment. Riders are responsible for lawful and safe delivery and their required licences and equipment. Partner onboarding, identity checks and additional obligations are described in the <a href="/merchant-terms" className="text-brand-600 underline">Merchant Partner Terms</a> and <a href="/rider-terms" className="text-brand-600 underline">Rider Partner Terms</a>.</p>

      <h2>7. Cancellations and acceptable use</h2>
      <p>Please see the Refunds policy for cancellation and refund requests. You must not place fraudulent orders, interfere with payments or tracking, harass customers or partners, submit fake reviews, or use the service in violation of law.</p>

      <h2>8. Intellectual property and liability</h2>
      <p>{SITE.name} owns its platform and brand. Merchants retain rights to their names, menus and images. To the extent allowed by Nigerian law, we are not liable for indirect losses arising from use of the platform. These terms do not limit liability that cannot legally be excluded or your statutory consumer rights.</p>

      <h2>9. Changes and governing law</h2>
      <p>We may update these terms as the service changes. Updated terms will appear on this page. Nigerian law applies, and the courts with jurisdiction in Ogun State will hear disputes where applicable law permits.</p>

      <h2>10. Contact</h2>
      <p>For questions, email <a href={`mailto:${SITE.email}`} className="text-brand-600 underline">{SITE.email}</a>.</p>
    </LegalPage>
  );
}
