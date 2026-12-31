import LegalPage from '@/components/LegalPage';
import { SITE } from '@/lib/site';

export const metadata = { title: 'Merchant Partner Terms' };

export default function MerchantTermsPage() {
  return (
    <LegalPage
      title="Merchant Partner Terms"
      updated="October 2026"
      intro={`These terms apply to restaurants, kitchens and stores using the ${SITE.name} marketplace in Ogun State.`}
    >
      <h2>1. Independent business</h2>
      <p>You operate your own business and are not an employee, agent or franchisee of {SITE.name}. You are responsible for your licences, taxes, staff, premises and compliance with laws that apply to your business.</p>

      <h2>2. Listings and fulfilment</h2>
      <p>Keep store details, hours, prices, stock and product descriptions accurate. You are responsible for product quality, lawful sale, food safety and preparing accepted orders on time. Do not list prohibited, unsafe or misleading products.</p>

      <h2>3. Orders, fees and payouts</h2>
      <p>Accept or reject incoming orders promptly and keep order status current. Platform fees and any applicable commission are shown in your merchant account or written onboarding terms. Payouts are subject to payment settlement, adjustments and applicable law.</p>

      <h2>4. Customer information</h2>
      <p>Use customer information only to fulfil and support the relevant order. Keep it confidential, protect it from unauthorized access and do not retain or use it for unrelated marketing.</p>

      <h2>5. Suspension and contact</h2>
      <p>We may pause listings or access when information is inaccurate, orders are repeatedly not fulfilled, or safety, legal or payment concerns arise. Contact <a href={`mailto:${SITE.email}`} className="text-brand-600 underline">{SITE.email}</a> for support.</p>
    </LegalPage>
  );
}
