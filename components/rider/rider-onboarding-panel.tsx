'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, FileText, UploadCloud } from 'lucide-react';
import { ProfileForm } from '@/components/dashboard/profile-form';
import { Toggle } from '@/components/ui/design-system';
import { createClient } from '@/lib/supabase/client';
import { compressProductImage } from '@/lib/merchant/image-compress';

type DocumentType = 'identity' | 'licence' | 'vehicle' | 'photo';
type Town = { id: string; city: string; state: string };
type DocumentStatus = { id: string; type: DocumentType; status: string };

interface OnboardingData {
  rider: {
    id: string;
    approval_status: string;
    is_online: boolean;
    plate_number: string | null;
    service_area_id: string | null;
  } | null;
  profile: { full_name: string; phone: string | null } | null;
  reviewReason: string | null;
  bank: { bankName: string; bankCode: string | null; accountName: string; accountLast4: string } | null;
  documents: DocumentStatus[];
  towns: Town[];
}

interface PreparedFile {
  blob: Blob;
  contentType: string;
  extension: string;
}

const requiredDocuments: Array<{ type: DocumentType; label: string }> = [
  { type: 'identity', label: 'Government ID' },
  { type: 'licence', label: 'Rider licence' },
  { type: 'vehicle', label: 'Bike papers' },
  { type: 'photo', label: 'Selfie' },
];

export function RiderOnboardingPanel() {
  const [data, setData] = useState<OnboardingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<Partial<Record<DocumentType, PreparedFile>>>({});
  const [fileErrors, setFileErrors] = useState<Partial<Record<DocumentType, string>>>({});
  const [uploadingType, setUploadingType] = useState<DocumentType | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [town, setTown] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/rider/onboarding');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load rider profile.');
      setData(payload);
      setFullName(payload.profile?.full_name || '');
      setPhone(payload.profile?.phone || '');
      if (payload.rider?.service_area_id) {
        setTown(payload.towns.find((item: Town) => item.id === payload.rider.service_area_id)?.city || '');
      }
      setPlateNumber(payload.rider?.plate_number || '');
      setBankName(payload.bank?.bankName || '');
      setBankCode(payload.bank?.bankCode || '');
      setAccountName(payload.bank?.accountName || '');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load rider profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function prepareFile(type: DocumentType, file: File | undefined) {
    if (!file) return;
    setFileErrors((current) => ({ ...current, [type]: undefined }));
    try {
      let prepared: PreparedFile;
      if (file.type === 'application/pdf') {
        prepared = { blob: file, contentType: file.type, extension: 'pdf' };
      } else if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        const compressed = await compressProductImage(file);
        prepared = {
          blob: compressed.blob,
          contentType: compressed.contentType,
          extension: compressed.extension,
        };
      } else {
        throw new Error('Choose a JPEG, PNG, WebP or PDF file up to 1 MB.');
      }
      if (prepared.blob.size > 1024 * 1024) {
        throw new Error('Choose a JPEG, PNG, WebP or PDF file up to 1 MB.');
      }
      setFiles((current) => ({ ...current, [type]: prepared }));
    } catch (prepareError) {
      setFiles((current) => ({ ...current, [type]: undefined }));
      setFileErrors((current) => ({
        ...current,
        [type]: prepareError instanceof Error ? prepareError.message : 'Could not prepare this file.',
      }));
    }
  }

  async function submitApplication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setMessage(null);
    setSubmitting(true);
    try {
      if (requiredDocuments.some(({ type }) => !files[type])) {
        throw new Error('Complete the required fields and add all four documents.');
      }

      const supabase = createClient();
      const { data: userResult, error: userError } = await supabase.auth.getUser();
      if (userError || !userResult.user) throw new Error('Sign in again before uploading documents.');

      const uploaded: Array<{ type: DocumentType; path: string }> = [];
      for (const { type } of requiredDocuments) {
        const prepared = files[type];
        if (!prepared) throw new Error(`Choose your ${type} document.`);
        setUploadingType(type);
        const path = `${userResult.user.id}/${type}/${crypto.randomUUID()}.${prepared.extension}`;
        const { error: uploadError } = await supabase.storage
          .from('rider-documents')
          .upload(path, prepared.blob, { contentType: prepared.contentType, upsert: false });
        if (uploadError) throw new Error(`Could not upload ${type}: ${uploadError.message}`);
        uploaded.push({ type, path });
      }

      const response = await fetch('/api/rider/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phone,
          town,
          plateNumber,
          bankName,
          bankCode: bankCode || null,
          accountNumber,
          accountName,
          documents: uploaded,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not submit your application.');
      setMessage('Application submitted. You cannot go online until an administrator approves it.');
      setFiles({});
      await load();
    } catch (submitError) {
      setMessage(submitError instanceof Error ? submitError.message : 'Could not submit your application.');
    } finally {
      setUploadingType(null);
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="space-y-3" aria-label="Loading your rider profile"><p className="text-sm text-neutral-600">Loading your rider profile...</p><div className="h-24 animate-pulse rounded-2xl bg-soft" /><div className="h-56 animate-pulse rounded-2xl bg-soft" /></div>;
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-4" role="alert">
        <p className="font-bold text-red-950">Rider profile unavailable</p>
        <p className="mt-1 text-sm text-red-900">{error || 'We could not load your rider profile. Check your connection and try again.'}</p>
        <button type="button" className="btn-secondary mt-3 min-h-12" onClick={() => void load()}>Try again</button>
      </div>
    );
  }

  const status = data.rider?.approval_status;
  const currentTown = data.towns.find((item) => item.id === data.rider?.service_area_id);
  const canApply = !status || status === 'rejected';

  return (
    <div className="space-y-6 pb-24">
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Rider profile</h1>
        <p className="mt-1 text-sm text-neutral-600">Your approval, documents and payout details.</p>
      </header>

      {status === 'pending' && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4" role="status">
          <h2 className="font-bold text-amber-950">Pending approval</h2>
          <p className="mt-1 text-sm text-amber-900">Your documents are with our team for review. You cannot go online until your rider account is approved.</p>
          <ul className="mt-3 space-y-2 text-sm text-amber-950">
            {data.documents.map((document) => (
              <li key={document.id} className="flex items-center justify-between gap-3">
                <span>{requiredDocuments.find((item) => item.type === document.type)?.label || document.type}</span>
                <span className="font-semibold capitalize">{document.status}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {status === 'approved' && (
        <section className="rounded-2xl border border-green-300 bg-green-50 p-4">
          <div className="flex items-center gap-2 font-bold text-green-950"><CheckCircle2 size={19} /> Rider profile approved</div>
          <p className="mt-2 text-sm text-green-900">
            {data.rider?.plate_number} · {currentTown?.city || 'Service town'}
          </p>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-white p-3">
            <div>
              <p className="font-semibold text-ink">Availability</p>
              <p className="text-sm text-neutral-600">{data.rider?.is_online ? 'Online' : 'Offline'} · change this on Jobs</p>
            </div>
            <Toggle checked={Boolean(data.rider?.is_online)} disabled label="Rider availability; change it from Jobs" onChange={() => undefined} />
          </div>
        </section>
      )}

      {status === 'suspended' && (
        <section className="rounded-2xl border border-red-300 bg-red-50 p-4" role="alert">
          <h2 className="font-bold text-red-950">Rider account suspended</h2>
          <p className="mt-1 text-sm text-red-900">You cannot go online. Contact VigilXpress support for help.</p>
        </section>
      )}

      {data.bank && (
        <section className="rounded-2xl border border-line bg-white p-4">
          <h2 className="font-bold text-ink">Payout details</h2>
          <p className="mt-2 text-sm text-neutral-700">{data.bank.bankName} · {data.bank.accountName}</p>
          <p className="text-sm text-neutral-600">Account ending in {data.bank.accountLast4}</p>
        </section>
      )}

      {canApply && (
        <form className="space-y-5 rounded-2xl border border-line bg-white p-4 shadow-sm" onSubmit={submitApplication}>
          <div>
            <h2 className="text-lg font-bold text-ink">{status === 'rejected' ? 'Changes needed' : 'Rider profile'}</h2>
            {!status && <p className="mt-1 text-sm text-neutral-600">Add your details and documents to apply for rider access.</p>}
            {status === 'rejected' && <p className="mt-1 text-sm text-red-800">Your application was not approved. Update the details or documents and submit again.</p>}
            {status === 'rejected' && data.reviewReason && <p className="mt-2 text-sm text-red-900">Review note: {data.reviewReason}</p>}
            <p className="mt-1 text-sm text-neutral-600">Complete the required fields and add all four documents. Images are compressed on this device.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold text-ink">Full name
              <input required minLength={2} maxLength={160} value={fullName} onChange={(event) => setFullName(event.target.value)} className="input mt-1 min-h-12 w-full" />
            </label>
            <label className="text-sm font-semibold text-ink">Phone number
              <input required minLength={7} maxLength={24} type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} className="input mt-1 min-h-12 w-full" />
            </label>
            <label className="text-sm font-semibold text-ink">Service town
              <select required value={town} onChange={(event) => setTown(event.target.value)} className="input mt-1 min-h-12 w-full">
                <option value="" disabled>Choose your town</option>
                {data.towns.map((item) => <option key={item.id} value={item.city}>{item.city}{item.state ? `, ${item.state}` : ''}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-ink">Bike plate number
              <input required minLength={2} maxLength={24} value={plateNumber} onChange={(event) => setPlateNumber(event.target.value)} className="input mt-1 min-h-12 w-full" />
            </label>
            <label className="text-sm font-semibold text-ink">Bank name
              <input required minLength={2} maxLength={120} value={bankName} onChange={(event) => setBankName(event.target.value)} className="input mt-1 min-h-12 w-full" />
            </label>
            <label className="text-sm font-semibold text-ink">Bank code (optional)
              <input value={bankCode} onChange={(event) => setBankCode(event.target.value)} className="input mt-1 min-h-12 w-full" />
            </label>
            <label className="text-sm font-semibold text-ink">Account number
              <input required inputMode="numeric" pattern="[0-9]{10}" maxLength={10} value={accountNumber} onChange={(event) => setAccountNumber(event.target.value)} className="input mt-1 min-h-12 w-full" />
            </label>
            <label className="text-sm font-semibold text-ink">Account name
              <input required minLength={2} maxLength={160} value={accountName} onChange={(event) => setAccountName(event.target.value)} className="input mt-1 min-h-12 w-full" />
            </label>
          </div>

          <div className="space-y-3">
            {requiredDocuments.map(({ type, label }) => (
              <label key={type} className="block rounded-xl border border-line p-3 text-sm font-semibold text-ink">
                <span className="flex items-center gap-2"><FileText size={17} /> {label}</span>
                <span className="mt-2 flex items-center gap-2 text-sm font-normal text-neutral-600">
                  <UploadCloud size={17} />
                  <input
                    className="min-h-12 min-w-0 flex-1 text-sm file:mr-3 file:min-h-12 file:rounded-lg file:border-0 file:bg-soft file:px-3 file:font-semibold"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(event) => void prepareFile(type, event.target.files?.[0])}
                  />
                </span>
                {files[type] && <span className="mt-1 block text-xs text-green-800">Ready to upload</span>}
                {uploadingType === type && <span className="mt-1 block text-xs text-neutral-700">Uploading {label.toLowerCase()}...</span>}
                {fileErrors[type] && <span className="mt-1 block text-xs text-red-800">{fileErrors[type]}</span>}
              </label>
            ))}
          </div>

          {message && (
            <p className="flex items-start gap-2 rounded-xl bg-soft p-3 text-sm text-ink" role="status">
              <AlertCircle className="mt-0.5 flex-none" size={17} />{message}
            </p>
          )}
          <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 -mx-1 rounded-xl border border-line bg-white/95 p-2 shadow-lg backdrop-blur">
            <button type="submit" disabled={submitting} className="btn-primary min-h-12 w-full">
              {submitting ? 'Submitting your application...' : 'Submit for approval'}
            </button>
          </div>
        </form>
      )}

      <section className="rounded-2xl border border-line bg-white p-4">
        <h2 className="font-bold text-ink">Install the rider app</h2>
        <p className="mt-1 text-sm text-neutral-600">Add VigilXpress to your home screen for quicker access.</p>
      </section>

      <ProfileForm role="rider" />
    </div>
  );
}
