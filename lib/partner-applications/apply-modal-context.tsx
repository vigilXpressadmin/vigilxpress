'use client';

import { createContext, useContext } from 'react';

export type PartnerApplicationType = 'rider' | 'merchant' | 'partner';

interface ApplyModalContextValue {
  openApplyModal: (type: PartnerApplicationType) => void;
  closeApplyModal: () => void;
}

export const ApplyModalContext = createContext<ApplyModalContextValue | null>(
  null,
);

export function useApplyModal(): ApplyModalContextValue {
  const context = useContext(ApplyModalContext);
  if (!context) {
    throw new Error('useApplyModal must be used inside ApplyModalProvider');
  }
  return context;
}
