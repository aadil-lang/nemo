import { CountryCode, CurrencyCode, IncomeFrequency } from '../../types/domain';
import { fromMinorUnits, multiplyMinorRatio, toMinorUnits } from '../finance/money';

export interface CurrencyConfig {
  code: CurrencyCode;
  symbol: string;
  defaultLocale: string;
  name: string;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyConfig> = {
  INR: { code: 'INR', symbol: '₹', defaultLocale: 'en-IN', name: 'Indian Rupee' },
  USD: { code: 'USD', symbol: '$', defaultLocale: 'en-US', name: 'US Dollar' },
  EUR: { code: 'EUR', symbol: '€', defaultLocale: 'en-IE', name: 'Euro' },
  GBP: { code: 'GBP', symbol: '£', defaultLocale: 'en-GB', name: 'British Pound' },
  SGD: { code: 'SGD', symbol: 'S$', defaultLocale: 'en-SG', name: 'Singapore Dollar' },
  AED: { code: 'AED', symbol: 'AED ', defaultLocale: 'en-AE', name: 'UAE Dirham' },
  AUD: { code: 'AUD', symbol: 'A$', defaultLocale: 'en-AU', name: 'Australian Dollar' },
  CAD: { code: 'CAD', symbol: 'C$', defaultLocale: 'en-CA', name: 'Canadian Dollar' },
};

export interface CountryConfig {
  code: CountryCode;
  name: string;
  defaultCurrency: CurrencyCode;
  defaultLocale: string;
  expenseCategories: string[];
  incomeCategories: string[];
  integrationsHint: string;
}

export const COUNTRIES: Record<CountryCode, CountryConfig> = {
  IN: {
    code: 'IN',
    name: 'India',
    defaultCurrency: 'INR',
    defaultLocale: 'en-IN',
    expenseCategories: [
      'Rent & Housing',
      'Groceries & Kirana',
      'Dining & Chai',
      'Transport & Metro',
      'Utilities & Recharge',
      'UPI & Transfers',
      'EMI & Loans',
      'Health & Pharmacy',
      'Shopping',
      'Subscriptions',
      'Other',
    ],
    incomeCategories: ['Salary', 'Freelance & Consulting', 'Business', 'Dividends & Interest', 'Family / Refund', 'Other Income'],
    integrationsHint: 'Supports Indian bank PDF statements (HDFC, ICICI, SBI, Axis, Kotak) and UPI narration patterns.',
  },
  US: {
    code: 'US',
    name: 'United States',
    defaultCurrency: 'USD',
    defaultLocale: 'en-US',
    expenseCategories: [
      'Housing & Rent',
      'Groceries',
      'Dining & Coffee',
      'Transport & Transit',
      'Utilities & Internet',
      'Debt & Loans',
      'Healthcare',
      'Shopping',
      'Subscriptions',
      'Other',
    ],
    incomeCategories: ['Salary / Payroll', 'Freelance / 1099', 'Business', 'Dividends & Interest', 'Refund / Other'],
    integrationsHint: 'Supports US checking/credit PDF statements and bi-weekly payroll schedules.',
  },
  GB: {
    code: 'GB',
    name: 'United Kingdom',
    defaultCurrency: 'GBP',
    defaultLocale: 'en-GB',
    expenseCategories: [
      'Rent & Mortgage',
      'Groceries',
      'Dining & Pubs',
      'Transport & Rail',
      'Council Tax & Utilities',
      'Loans & Credit',
      'Health',
      'Shopping',
      'Subscriptions',
      'Other',
    ],
    incomeCategories: ['Salary (PAYE)', 'Freelance / Sole Trader', 'Dividends & Interest', 'Other Income'],
    integrationsHint: 'Supports UK current account PDF statements and GBP regional formatting.',
  },
  EU: {
    code: 'EU',
    name: 'European Union',
    defaultCurrency: 'EUR',
    defaultLocale: 'en-IE',
    expenseCategories: [
      'Rent & Housing',
      'Groceries',
      'Dining',
      'Public Transit',
      'Utilities & Energy',
      'Loans',
      'Health',
      'Shopping',
      'Subscriptions',
      'Other',
    ],
    incomeCategories: ['Salary', 'Freelance', 'Business', 'Investments', 'Other Income'],
    integrationsHint: 'Supports SEPA-style PDF statements and EUR formatting.',
  },
  SG: {
    code: 'SG',
    name: 'Singapore',
    defaultCurrency: 'SGD',
    defaultLocale: 'en-SG',
    expenseCategories: [
      'Housing & Rent',
      'Groceries & FairPrice',
      'Hawker & Dining',
      'MRT & Transport',
      'Utilities & Telco',
      'Loans & Credit',
      'Healthcare',
      'Shopping',
      'Subscriptions',
      'Other',
    ],
    incomeCategories: ['Salary', 'Bonus / AWS', 'Freelance', 'Dividends', 'Other Income'],
    integrationsHint: 'Supports Singapore bank PDF statements and PayNow narration patterns.',
  },
  AE: {
    code: 'AE',
    name: 'United Arab Emirates',
    defaultCurrency: 'AED',
    defaultLocale: 'en-AE',
    expenseCategories: [
      'Housing & Rent',
      'Groceries',
      'Dining',
      'Transport & Salik',
      'DEWA & Utilities',
      'Loans & Credit',
      'Health',
      'Shopping',
      'Subscriptions',
      'Other',
    ],
    incomeCategories: ['Salary', 'Allowance', 'Freelance', 'Business', 'Other Income'],
    integrationsHint: 'Supports UAE bank PDF statements and AED formatting.',
  },
  AU: {
    code: 'AU',
    name: 'Australia',
    defaultCurrency: 'AUD',
    defaultLocale: 'en-AU',
    expenseCategories: [
      'Rent & Mortgage',
      'Groceries',
      'Dining & Coffee',
      'Transport',
      'Utilities',
      'Loans',
      'Health',
      'Shopping',
      'Subscriptions',
      'Other',
    ],
    incomeCategories: ['Salary / Wages', 'Freelance / ABN', 'Dividends', 'Other Income'],
    integrationsHint: 'Supports Australian bank PDF statements and fortnightly pay cycles.',
  },
  CA: {
    code: 'CA',
    name: 'Canada',
    defaultCurrency: 'CAD',
    defaultLocale: 'en-CA',
    expenseCategories: [
      'Rent & Mortgage',
      'Groceries',
      'Dining',
      'Transit & Auto',
      'Utilities',
      'Loans',
      'Health',
      'Shopping',
      'Subscriptions',
      'Other',
    ],
    incomeCategories: ['Salary', 'Freelance', 'Business', 'Dividends', 'Other Income'],
    integrationsHint: 'Supports Canadian bank PDF statements and bi-weekly pay cycles.',
  },
};

export function formatMoney(
  amount: number,
  currency: CurrencyCode = 'INR',
  locale?: string,
  options?: { compact?: boolean; showSign?: boolean },
): string {
  const cfg = CURRENCIES[currency] ?? CURRENCIES.INR;
  const effectiveLocale = locale || cfg.defaultLocale;
  const abs = Math.abs(Number.isFinite(amount) ? amount : 0);

  let formatted: string;
  try {
    formatted = new Intl.NumberFormat(effectiveLocale, {
      style: 'currency',
      currency: cfg.code,
      maximumFractionDigits: abs >= 100 ? 0 : 2,
      notation: options?.compact && abs >= 10000 ? 'compact' : 'standard',
    }).format(abs);
  } catch {
    formatted = `${cfg.symbol}${abs.toFixed(abs >= 100 ? 0 : 2)}`;
  }

  if (amount < 0) {
    return `-${formatted}`;
  }
  if (options?.showSign && amount > 0) {
    return `+${formatted}`;
  }
  return formatted;
}

export function formatLocalDate(isoDate: string, locale = 'en-IN'): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  } catch {
    return isoDate;
  }
}

export function getFrequencyLabel(freq: IncomeFrequency, country: CountryCode): string {
  if (freq === 'biweekly' && (country === 'GB' || country === 'AU')) {
    return 'Fortnightly';
  }
  const labels: Record<IncomeFrequency, string> = {
    monthly: 'Monthly',
    biweekly: 'Bi-weekly',
    weekly: 'Weekly',
    quarterly: 'Quarterly',
    annual: 'Annual',
    irregular: 'Irregular / Variable',
  };
  return labels[freq];
}

export function normalizeIncomeToMonthlyMinor(
  amount: number,
  frequency: IncomeFrequency,
  currency: CurrencyCode = 'INR',
): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const minor = toMinorUnits(amount, currency);
  switch (frequency) {
    case 'monthly':
      return minor;
    case 'biweekly':
      return multiplyMinorRatio(minor, 26, 12);
    case 'weekly':
      return multiplyMinorRatio(minor, 52, 12);
    case 'quarterly':
      return multiplyMinorRatio(minor, 1, 3);
    case 'annual':
      return multiplyMinorRatio(minor, 1, 12);
    case 'irregular':
      return multiplyMinorRatio(minor, 7, 10); // Conservative 70% baseline weighting
  }
}

export function normalizeIncomeToMonthly(
  amount: number,
  frequency: IncomeFrequency,
  currency: CurrencyCode = 'INR',
): number {
  return fromMinorUnits(normalizeIncomeToMonthlyMinor(amount, frequency, currency), currency);
}

export interface FinancialPeriod {
  startIso: string;
  endIso: string;
  label: string;
}

function toIsoDate(year: number, monthIndex0: number, day: number): string {
  const m = String(monthIndex0 + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

export function getCurrentFinancialPeriod(
  startDayOfMonth = 1,
  referenceDate: Date = new Date(),
  locale = 'en-IN',
): FinancialPeriod {
  const clampedStart = Math.max(1, Math.min(28, Math.floor(startDayOfMonth)));
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const day = referenceDate.getDate();

  let periodStart: Date;
  let periodEnd: Date;

  if (clampedStart === 1) {
    periodStart = new Date(year, month, 1);
    periodEnd = new Date(year, month + 1, 0);
  } else if (day >= clampedStart) {
    periodStart = new Date(year, month, clampedStart);
    periodEnd = new Date(year, month + 1, clampedStart - 1);
  } else {
    periodStart = new Date(year, month - 1, clampedStart);
    periodEnd = new Date(year, month, clampedStart - 1);
  }

  const startIso = toIsoDate(
    periodStart.getFullYear(),
    periodStart.getMonth(),
    periodStart.getDate(),
  );
  const endIso = toIsoDate(
    periodEnd.getFullYear(),
    periodEnd.getMonth(),
    periodEnd.getDate(),
  );

  let label = `${startIso} – ${endIso}`;
  try {
    const fmt = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });
    label = `${fmt.format(periodStart)} – ${fmt.format(periodEnd)}`;
  } catch {
    // fallback above
  }

  return { startIso, endIso, label };
}
