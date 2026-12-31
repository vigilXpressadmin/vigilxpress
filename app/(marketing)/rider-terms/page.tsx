import LegalPage from '@/components/LegalPage';
import { SITE } from '@/lib/site';

export const metadata = { title: 'Rider Partner Terms' };

export default function RiderTermsPage() {
  return (
    <LegalPage
      title="Rider Partner Terms"
      updated="October 2026"
      intro={`These terms apply to independent delivery riders using ${SITE.name} in Ogun State.`}
    >
      <h2>1. Independent partner</h2>
      <p>You provide delivery services as an independent partner and are not an employee or agent of {SITE.name}. You are responsible for your taxes, permissions, licences, vehicle and other legal obligations.</p>

      <h2>2. Identity and documents</h2>
      <p>Provide accurate identity information and current documents requested for onboarding, such as a government-issued ID and applicable driving or vehicle documents. We use these details to review eligibility, confirm account ownership, help protect users and meet legal requirements. Keep documents current and tell us if they expire or change.</p>

      <h2>3. Safe deliveries and customer information</h2>
      <p>Follow traffic and safety laws, handle orders with reasonable care, keep delivery status accurate and complete handover using the platform&apos;s delivery PIN process. Use customer contact and address details only to complete the assigned order. Do not disclose them or use them for unrelated contact.</p>

      <h2>4. Offers and payments</h2>
      <p>You may accept or decline available offers. Follow in-app instructions, report delivery problems promptly and do not collect cash for orders unless the platform expressly enables it. Earnings and applicable adjustments are shown in your account.</p>

      <h2>5. Account review and contact</h2>
      <p>We may pause access to review a safety report, document expiry, suspected fraud or legal concern. Contact <a href={`mailto:${SITE.email}`} className="text-brand-600 underline">{SITE.email}</a> for assistance or to update your documents.</p>
    </LegalPage>
  );
}
