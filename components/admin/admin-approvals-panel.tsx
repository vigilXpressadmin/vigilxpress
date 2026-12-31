'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileCheck2, FileText, RefreshCw, ShieldCheck, UserCheck } from 'lucide-react';

interface Application {
  id: string;
  type: 'merchant' | 'rider' | 'partner';
  status: string;
  full_name: string;
  phone: string;
  email: string;
  community: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

interface ApplicationDocument {
  label: string;
  url: string;
}

export function AdminApprovalsPanel() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [tab, setTab] = useState<'merchant' | 'rider'>('merchant');
  const [openId, setOpenId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<Record<string, ApplicationDocument[]>>({});
  const [documentErrors, setDocumentErrors] = useState<Record<string, string>>({});
  const [reason, setReason] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reviewConfirmation, setReviewConfirmation] = useState<{ application: Application; decision: 'approved' | 'rejected' } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/admin/partner-applications');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load applications.');
      setApplications(payload.applications || []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load applications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function loadDocuments(applicationId: string) {
    setDocumentErrors((current) => ({ ...current, [applicationId]: '' }));
    setBusy(applicationId);
    try {
      const response = await fetch(`/api/admin/partner-applications/${applicationId}/documents`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load documents.');
      setDocuments((current) => ({ ...current, [applicationId]: payload.documents || [] }));
    } catch (documentError) {
      setDocumentErrors((current) => ({
        ...current,
        [applicationId]: documentError instanceof Error ? documentError.message : 'This document could not be opened. Try again.',
      }));
    } finally {
      setBusy(null);
    }
  }

  async function toggleDocuments(applicationId: string) {
    if (openId === applicationId) {
      setOpenId(null);
      return;
    }
    setOpenId(applicationId);
    if (!documents[applicationId]) await loadDocuments(applicationId);
  }

  async function review(application: Application, decision: 'approved' | 'rejected') {
    const reviewReason = reason[application.id]?.trim();
    if (!reviewReason || reviewReason.length < 3) {
      setNotice('Add a reason before submitting your decision.');
      return;
    }
    setBusy(application.id);
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/partner-applications/${application.id}/review`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reason: reviewReason }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not review this application.');
      setNotice(decision === 'approved' ? 'Application approved.' : 'Application rejected. The reason has been saved.');
      setOpenId(null);
      setReviewConfirmation(null);
      await load();
    } catch (reviewError) {
      setNotice(reviewError instanceof Error ? reviewError.message : 'Could not review this application.');
    } finally {
      setBusy(null);
    }
  }

  const rows = applications.filter((application) => application.type === tab);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Approvals</h1>
          <p className="mt-1 text-sm text-neutral-600">Review merchant and rider applications before enabling their accounts.</p>
        </div>
        <button type="button" className="btn-secondary min-h-12" onClick={() => void load()}><RefreshCw size={17} /> Refresh</button>
      </header>

      <div className="grid grid-cols-2 gap-2 rounded-xl bg-soft p-1" role="tablist" aria-label="Application type">
        {(['merchant', 'rider'] as const).map((value) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)} className={`min-h-12 rounded-lg px-3 font-bold capitalize ${tab === value ? 'bg-white text-ink shadow-sm' : 'text-neutral-700'}`}>
            {value === 'merchant' ? 'Merchants' : 'Riders'}
          </button>
        ))}
      </div>

      {notice && <p className="rounded-xl bg-soft p-3 text-sm text-ink" role="status">{notice}</p>}
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-950" role="alert"><p className="font-bold">Applications unavailable</p><p className="mt-1 text-sm">{error}</p><button type="button" className="btn-secondary mt-3 min-h-12" onClick={() => void load()}>Retry</button></div>}
      {loading ? (
        <div className="space-y-3" aria-label="Loading applications">{[0, 1, 2].map((item) => <div key={item} className="h-36 animate-pulse rounded-2xl bg-soft" />)}</div>
      ) : !error && !rows.length ? (
        <div className="rounded-2xl border border-line bg-white p-8 text-center">
          <FileCheck2 className="mx-auto text-neutral-500" size={30} />
          <h2 className="mt-3 font-bold text-ink">{tab === 'merchant' ? 'No merchant applications are waiting for review.' : 'No rider applications are waiting for review.'}</h2>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((application) => {
            const details = application.details || {};
            return (
              <article key={application.id} className="rounded-2xl border border-line bg-white p-4 shadow-sm">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 flex-none place-items-center rounded-xl bg-brand-500/10 text-brand-700">
                    {tab === 'rider' ? <ShieldCheck size={21} /> : <UserCheck size={21} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-bold text-ink">{application.full_name}</h2>
                      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold capitalize text-amber-950">{application.status}</span>
                    </div>
                    <p className="mt-1 text-sm text-neutral-700">{application.email} · {application.phone}</p>
                    <p className="mt-1 text-sm text-neutral-600">{application.community || 'Town not provided'}</p>
                    {typeof details.plate_number === 'string' && <p className="mt-1 text-sm text-neutral-600">Bike plate: {details.plate_number}</p>}
                    <button type="button" className="btn-secondary mt-3 min-h-12" onClick={() => void toggleDocuments(application.id)}>
                      <FileText size={17} /> {openId === application.id ? 'Hide application details' : 'Review application'}
                    </button>
                  </div>
                </div>

                {openId === application.id && (
                  <div className="mt-4 border-t border-line pt-4">
                    {busy === application.id && !documents[application.id] ? (
                      <p className="text-sm text-neutral-600" role="status">Opening document...</p>
                    ) : documentErrors[application.id] ? (
                      <div className="rounded-xl bg-red-50 p-3 text-sm text-red-900" role="alert">
                        <p>This document could not be opened. Try again.</p>
                        <button type="button" className="btn-secondary mt-2 min-h-12" onClick={() => void loadDocuments(application.id)}>Try again</button>
                      </div>
                    ) : !documents[application.id]?.length ? (
                      <p className="rounded-xl bg-soft p-3 text-sm text-neutral-700">No documents were attached to this application.</p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {documents[application.id].map((document, index) => (
                          <a key={`${document.label}-${index}`} href={document.url} target="_blank" rel="noreferrer" className="flex min-h-12 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-brand-800 underline">
                            <FileText size={17} /> {document.label} (opens securely)
                          </a>
                        ))}
                      </div>
                    )}
                    {reviewConfirmation && (
                      <div className="fixed inset-0 z-[80] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="review-confirmation-title">
                        <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
                          <h2 id="review-confirmation-title" className="text-lg font-bold text-ink">
                            {reviewConfirmation.decision === 'approved' ? 'Approve application?' : 'Reject application?'}
                          </h2>
                          <p className="mt-2 text-sm text-neutral-700">This will update {reviewConfirmation.application.full_name}&apos;s account access.</p>
                          <p className="mt-2 rounded-xl bg-soft p-3 text-sm text-neutral-700">Reason: {reason[reviewConfirmation.application.id] || 'No reason entered'}</p>
                          <div className="mt-4 flex gap-2">
                            <button type="button" className="btn-secondary min-h-12 flex-1" onClick={() => setReviewConfirmation(null)}>Go back</button>
                            <button type="button" className={`min-h-12 flex-1 rounded-xl px-4 font-bold text-white ${reviewConfirmation.decision === 'approved' ? 'bg-brand-700 hover:bg-brand-800' : 'bg-red-700 hover:bg-red-800'}`} disabled={busy === reviewConfirmation.application.id} onClick={() => void review(reviewConfirmation.application, reviewConfirmation.decision)}>
                              {busy === reviewConfirmation.application.id ? 'Submitting decision...' : 'Confirm decision'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    <label className="mt-4 block text-sm font-semibold text-ink">Review reason
                      <textarea value={reason[application.id] || ''} onChange={(event) => setReason((current) => ({ ...current, [application.id]: event.target.value }))} maxLength={1000} rows={3} className="input mt-1 min-h-24 w-full" />
                    </label>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" className="btn-primary min-h-12 flex-1" disabled={busy === application.id} onClick={() => setReviewConfirmation({ application, decision: 'approved' })}>Approve</button>
                      <button type="button" className="min-h-12 flex-1 rounded-xl bg-red-700 px-4 font-bold text-white hover:bg-red-800 disabled:opacity-50" disabled={busy === application.id} onClick={() => setReviewConfirmation({ application, decision: 'rejected' })}>Reject</button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
