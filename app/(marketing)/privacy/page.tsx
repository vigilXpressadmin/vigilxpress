import LegalPage from '@/components/LegalPage';
import { SITE } from '@/lib/site';

export const metadata = { title: 'Privacy Policy' };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="October 2026"
      intro={`How ${SITE.name} collects and uses information for customers, merchants and riders in Ogun State.`}
    >
      <h2>1. Information we collect</h2>
      <ul>
        <li><b>Account details:</b> name, email, phone number and profile information.</li>
        <li><b>Customer orders:</b> order contents, delivery address, payment status, support history and delivery PIN activity.</li>
        <li><b>Merchant information:</b> business and store details, menu or catalogue information, operating hours and payout details.</li>
        <li><b>Rider information:</b> contact and identity information, rider ID, submitted identity or eligibility documents, document status and expiry dates. We collect these to assess applications, protect marketplace users and meet legal or operational requirements.</li>
        <li><b>Payment information:</b> Paystack processes payment credentials. We receive transaction references and payment confirmations, not full card numbers, PINs or CVVs.</li>
        <li><b>Technical information:</b> device and diagnostic information needed to secure and operate the service.</li>
      </ul>

      <h2>2. How we use information</h2>
      <p>We use information to create and secure accounts, process orders and payments, coordinate deliveries, review merchant and rider applications, verify identity and documents, provide support, prevent fraud, meet legal obligations and improve the platform. Optional marketing messages can be stopped at any time.</p>

      <h2>3. Who receives information</h2>
      <ul>
        <li>Merchants receive customer details needed to prepare and fulfil an order.</li>
        <li>Assigned riders receive delivery information needed to complete the handover.</li>
        <li>Authorized operations staff may access merchant and rider application information, including identity documents, for verification and support.</li>
        <li>Paystack and hosting or infrastructure providers process information needed to provide their services under appropriate safeguards.</li>
      </ul>
      <p>We do not sell personal information. We disclose it to authorities only when required by law or needed to protect people, rights or the service.</p>

      <h2>4. Storage, access and retention</h2>
      <p>We limit access to sensitive identity documents to people who need them for verification or operations and use reasonable safeguards to protect stored information. We retain records for as long as needed for service, safety, accounting, legal and dispute-resolution purposes, then delete or anonymize them where appropriate.</p>

      <h2>5. Your choices and rights</h2>
      <p>You may ask to access or correct your information, or request deletion where applicable. Some records may need to be retained to meet legal or safety requirements. Contact <a href={`mailto:${SITE.email}`} className="text-brand-600 underline">{SITE.email}</a> to make a request. We handle requests under applicable Nigerian data-protection law.</p>

      <h2>6. Cookies and changes</h2>
      <p>See our <a href="/cookies" className="text-brand-600 underline">Cookies policy</a>. We will post material changes to this page with an updated date.</p>
    </LegalPage>
  );
}
