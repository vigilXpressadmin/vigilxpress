import React from 'react';
import { MerchantWalletCard } from '@/components/merchant/merchant-wallet-card';

export const metadata = {
  title: 'Earnings',
};

export default function MerchantWalletPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
          Earnings
        </h1>
        <p className="mt-1 text-sm text-neutral-600">
          Sales, commission, and net payable from delivered orders and ledger entries.
        </p>
      </div>

      <MerchantWalletCard />
    </div>
  );
}
