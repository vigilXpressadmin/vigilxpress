import { NextResponse } from 'next/server';
import { getPricingSettings, PricingSettingsError } from '@/lib/pricing-settings';

export async function GET() {
  try {
    return NextResponse.json(await getPricingSettings(), {
      headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
    });
  } catch (error) {
    if (error instanceof PricingSettingsError) {
      console.error('Pricing settings unavailable:', error.code);
      return NextResponse.json(
        { error: error.message, code: error.code, available: false },
        { status: error.status, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    console.error('Pricing settings request failed: UNAVAILABLE');
    return NextResponse.json(
      {
        error: 'Delivery and service fees are temporarily unavailable. Please try again shortly.',
        code: 'UNAVAILABLE',
        available: false,
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
