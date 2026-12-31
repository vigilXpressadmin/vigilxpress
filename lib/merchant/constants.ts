export const OGUN_TOWNS = ['Ikenne', 'Sagamu', 'Ilisan', 'Iperu', 'Odogbolu'] as const;
export type OgunTown = (typeof OGUN_TOWNS)[number];

export const MERCHANT_CATEGORIES = [
  'Food & Kitchen',
  'Grill & Suya',
  'Bakery & Cafe',
  'Groceries',
  'Pharmacy',
  'Drinks & Cold Store',
  'Retail & Essentials',
] as const;

export const PREP_TIME_OPTIONS = [10, 20, 30, 45] as const;

export const REJECT_REASONS = [
  'Sold out',
  'Closed',
  'Too busy',
  'Other',
] as const;

export const DAY_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const DEFAULT_OPENING_HOURS = DAY_LABELS.map((_, index) => ({
  day_of_week: index,
  opens_at: index === 0 ? '12:00' : '08:00',
  closes_at: index === 0 ? '20:00' : '21:00',
  is_closed: false,
}));

export const NIGERIAN_BANKS = [
  { name: 'Access Bank', code: '044' },
  { name: 'Fidelity Bank', code: '070' },
  { name: 'First Bank of Nigeria', code: '011' },
  { name: 'First City Monument Bank (FCMB)', code: '214' },
  { name: 'Guaranty Trust Bank (GTBank)', code: '058' },
  { name: 'Kuda Bank', code: '50211' },
  { name: 'Moniepoint MFB', code: '50515' },
  { name: 'OPay', code: '999992' },
  { name: 'PalmPay', code: '999991' },
  { name: 'Polaris Bank', code: '076' },
  { name: 'Stanbic IBTC Bank', code: '221' },
  { name: 'Sterling Bank', code: '232' },
  { name: 'United Bank for Africa (UBA)', code: '033' },
  { name: 'Union Bank', code: '032' },
  { name: 'Wema Bank', code: '035' },
  { name: 'Zenith Bank', code: '057' },
] as const;

export type MerchantMemberRole = 'owner' | 'staff';

export type OrderTab = 'new' | 'preparing' | 'ready' | 'done';

export function formatEtaLabel(basePrepMinutes = 20, busyMode = false, busyExtraMinutes = 15): string {
  const prep = Math.max(5, Math.min(90, Number(basePrepMinutes) || 20));
  const extra = busyMode ? Math.max(0, Math.min(90, Number(busyExtraMinutes) || 15)) : 0;
  const minMins = prep + extra;
  const maxMins = minMins + 15;
  return `${minMins}-${maxMins} min`;
}
