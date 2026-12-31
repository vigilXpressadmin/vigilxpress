'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import {
  useApplyModal,
  type PartnerApplicationType,
} from '@/lib/partner-applications/apply-modal-context';

interface ApplyButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  applicationType: PartnerApplicationType;
  children: ReactNode;
}

export function ApplyButton({
  applicationType,
  children,
  onClick,
  ...props
}: ApplyButtonProps) {
  const { openApplyModal } = useApplyModal();

  return (
    <button
      {...props}
      type="button"
      onClick={(event) => {
        openApplyModal(applicationType);
        onClick?.(event);
      }}
    >
      {children}
    </button>
  );
}
