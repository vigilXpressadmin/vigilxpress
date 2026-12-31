import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

export class PricingSettingsError extends Error {
  constructor(
    message: string,
    public readonly code: 'MISSING_CONFIG' | 'MISSING_SETTINGS' | 'UNAVAILABLE',
    public readonly status: 503 | 500 = 503
  ) {
    super(message);
    this.name = 'PricingSettingsError';
  }
}

export interface PricingSettings {
  deliveryFeeKobo: number;
  deliveryFeeMinNaira: number;
  deliveryFeeMaxNaira: number;
  serviceFeeKobo: number;
}

export async function getPricingSettings(): Promise<PricingSettings> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    throw new PricingSettingsError(
      'Delivery and service fees are temporarily unavailable. Please try again later.',
      'MISSING_CONFIG',
      503
    );
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    throw new PricingSettingsError(
      'Delivery and service fees are temporarily unavailable. Please try again later.',
      'MISSING_CONFIG',
      503
    );
  }

  const [serviceFeeResult, deliveryFeeResult] = await Promise.all([
    admin.from('financial_settings').select('value').eq('key', 'service_fee_naira').maybeSingle(),
    admin
      .from('delivery_zones')
      .select('fee_min_naira, fee_max_naira, fee_kobo')
      .eq('distance_band', 'within_3km')
      .eq('is_active', true)
      .not('fee_min_naira', 'is', null)
      .order('fee_min_naira', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  if (serviceFeeResult.error || deliveryFeeResult.error) {
    throw new PricingSettingsError(
      'We could not load delivery and service fees right now. Please try again shortly.',
      'UNAVAILABLE',
      503
    );
  }

  const serviceFeeNaira = Number(
    (serviceFeeResult.data?.value as { amount?: unknown } | null)?.amount
  );
  const deliveryFeeMinNaira = Number(deliveryFeeResult.data?.fee_min_naira);
  const deliveryFeeMaxNaira = Number(deliveryFeeResult.data?.fee_max_naira);
  if (
    !serviceFeeResult.data ||
    !deliveryFeeResult.data ||
    !Number.isInteger(serviceFeeNaira) || serviceFeeNaira < 0 ||
    !Number.isInteger(deliveryFeeMinNaira) || deliveryFeeMinNaira < 0 ||
    !Number.isInteger(deliveryFeeMaxNaira) || deliveryFeeMaxNaira < deliveryFeeMinNaira
  ) {
    throw new PricingSettingsError(
      'Delivery and service fees have not been configured yet. Please check back shortly.',
      'MISSING_SETTINGS',
      503
    );
  }

  return {
    deliveryFeeKobo: deliveryFeeMinNaira * 100,
    deliveryFeeMinNaira,
    deliveryFeeMaxNaira,
    serviceFeeKobo: serviceFeeNaira * 100,
  };
}
