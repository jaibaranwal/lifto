import { SUPPORTED_CURRENCIES } from './constants.js';

export function getCurrencyMinorDigits(currency = 'INR'): number {
  const found = SUPPORTED_CURRENCIES.find((c) => c.code === currency.toUpperCase());
  return found?.minorDigits ?? 2;
}

export function toMinorUnits(
  majorValue: number | string | null | undefined,
  currency = 'INR'
): number | undefined {
  if (majorValue === null || majorValue === undefined || majorValue === '') return undefined;
  const num = typeof majorValue === 'string' ? Number(majorValue.replace(/,/g, '').trim()) : majorValue;
  if (!Number.isFinite(num) || num < 0) return undefined;
  const factor = 10 ** getCurrencyMinorDigits(currency);
  return Math.round(num * factor);
}

export function fromMinorUnits(minor: number | null | undefined, currency = 'INR'): number {
  if (minor === null || minor === undefined || !Number.isFinite(minor)) return 0;
  const factor = 10 ** getCurrencyMinorDigits(currency);
  return minor / factor;
}

export function formatMoney(
  minor: number | null | undefined,
  currency = 'INR',
  locale?: string
): string {
  if (minor === null || minor === undefined || !Number.isFinite(minor)) return '—';
  const upper = currency.toUpperCase();
  const effectiveLocale = locale ?? (upper === 'INR' ? 'en-IN' : 'en-US');
  const major = fromMinorUnits(minor, upper);
  try {
    return new Intl.NumberFormat(effectiveLocale, {
      style: 'currency',
      currency: upper,
      minimumFractionDigits: major % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${upper} ${major.toFixed(2)}`;
  }
}
