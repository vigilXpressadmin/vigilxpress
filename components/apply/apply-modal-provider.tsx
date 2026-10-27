'use client';

import dynamic from 'next/dynamic';
import { useCallback, useState } from 'react';
import {
  ApplyModalContext,
  type PartnerApplicationType,
} from '@/lib/partner-applications/apply-modal-context';

const ApplyModal = dynamic(() => import('./apply-modal'), { ssr: false });

export function ApplyModalProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [applicationType, setApplicationType] =
    useState<PartnerApplicationType | null>(null);

  const openApplyModal = useCallback((type: PartnerApplicationType) => {
    setApplicationType(type);
  }, []);

  const closeApplyModal = useCallback(() => {
    setApplicationType(null);
  }, []);

  return (
    <ApplyModalContext.Provider value={{ openApplyModal, closeApplyModal }}>
      {children}
      {applicationType && <ApplyModal type={applicationType} />}
    </ApplyModalContext.Provider>
  );
}
