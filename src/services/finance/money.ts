import { CurrencyCode } from '../../types/domain';

const CURRENCY_EXPONENTS: Record<CurrencyCode, number> = {
  INR: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  SGD: 2,
  AED: 2,
  AUD: 2,
  CAD: 2,
};

export function getCurrencyExponent(currency: CurrencyCode): number {
  return CURRENCY_EXPONENTS[currency] ?? 2;
}

export function getMinorUnitFactor(currency: CurrencyCode): number {
  return Math.pow(10, getCurrencyExponent(currency));
}

export function assertSafeMinorUnits(
  minorUnits: number,
  label = 'monetary amount',
): number {
  if (!Number.isFinite(minorUnits) || !Number.isSafeInteger(minorUnits)) {
    throw new Error(`Invalid or overflowing minor-unit value for ${label}.`);
  }
  return minorUnits;
}

/**
 * Converts a decimal number or numeric string to exact integer minor units
 * (e.g., 19.99 USD -> 1999 cents, 1250.50 INR -> 125050 paise) using string parsing
 * to avoid IEEE-754 binary floating-point precision loss.
 */
export function toMinorUnits(
  amount: number | string | null | undefined,
  currency: CurrencyCode = 'INR',
): number {
  if (amount === null || amount === undefined || amount === '') return 0;

  const exp = getCurrencyExponent(currency);
  const rawStr = typeof amount === 'number'
    ? (Number.isFinite(amount) ? amount.toFixed(exp) : '0')
    : String(amount).trim();

  if (!rawStr) return 0;

  const negative = rawStr.startsWith('-');
  const unsigned = rawStr.replace(/^[+-]/, '').replace(/,/g, '');
  if (!/^\d*(?:\.\d*)?$/.test(unsigned) || unsigned === '' || unsigned === '.') {
    return 0;
  }

  const [wholePart = '0', fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '0'.repeat(exp + 1)).slice(0, exp);
  const nextDigit = Number((fracPart + '0'.repeat(exp + 1)).charAt(exp) || '0');

  const base = Number(wholePart || '0') * Math.pow(10, exp) + Number(paddedFrac || '0');
  const rounded = nextDigit >= 5 ? base + 1 : base;
  const result = negative ? -rounded : rounded;
  const normalized = Object.is(result, -0) ? 0 : result;
  return assertSafeMinorUnits(normalized, `${currency} amount`);
}

export function fromMinorUnits(
  minorUnits: number,
  currency: CurrencyCode = 'INR',
): number {
  const safeMinor = Math.round(Number.isFinite(minorUnits) ? minorUnits : 0);
  const exp = getCurrencyExponent(currency);
  const factor = Math.pow(10, exp);
  const negative = safeMinor < 0;
  const abs = Math.abs(safeMinor);
  const whole = Math.floor(abs / factor);
  const frac = String(abs % factor).padStart(exp, '0');
  const parsed = exp === 0 ? whole : Number(`${whole}.${frac}`);
  return negative && parsed !== 0 ? -parsed : parsed;
}

export function sumMinor(values: number[]): number {
  let total = 0;
  for (const val of values) {
    total += Math.round(Number.isFinite(val) ? val : 0);
  }
  return assertSafeMinorUnits(total, 'sumMinor');
}

export function addMinor(a: number, b: number): number {
  return assertSafeMinorUnits(
    Math.round(Number.isFinite(a) ? a : 0) + Math.round(Number.isFinite(b) ? b : 0),
    'addMinor',
  );
}

export function subtractMinor(a: number, b: number): number {
  return assertSafeMinorUnits(
    Math.round(Number.isFinite(a) ? a : 0) - Math.round(Number.isFinite(b) ? b : 0),
    'subtractMinor',
  );
}

export function multiplyMinorRatio(
  minorUnits: number,
  numerator: number,
  denominator: number,
): number {
  if (denominator === 0 || !Number.isFinite(minorUnits)) return 0;
  return Math.round((minorUnits * numerator) / denominator);
}

/**
 * Converts integer minor units from `fromCurrency` to `toCurrency` using an explicit
 * decimal exchange rate (e.g., 1 USD = 84.50 INR -> rate = '84.50') parsed without float drift.
 * Uses half-away-from-zero rounding on the target minor unit.
 */
export function convertMinorUnits(
  amountMinor: number,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  exchangeRate?: number | string,
): number {
  const safeAmount = assertSafeMinorUnits(amountMinor, 'conversion amount');
  if (fromCurrency === toCurrency) {
    return safeAmount;
  }
  if (exchangeRate === undefined || exchangeRate === null || exchangeRate === '') {
    throw new Error(`Exchange rate is required to convert ${fromCurrency} to ${toCurrency}.`);
  }

  const rateStr = typeof exchangeRate === 'number'
    ? (Number.isFinite(exchangeRate) ? String(exchangeRate) : '')
    : String(exchangeRate).trim();

  if (!/^\d+(?:\.\d+)?$/.test(rateStr)) {
    throw new Error(`Invalid exchange rate "${String(exchangeRate)}" for ${fromCurrency} -> ${toCurrency}.`);
  }

  const [whole = '0', frac = ''] = rateStr.split('.');
  const rateScale = frac.length;
  const rateNumerator = BigInt(whole + frac);
  if (rateNumerator <= 0n) {
    throw new Error(`Exchange rate must be positive for ${fromCurrency} -> ${toCurrency}.`);
  }

  const expDiff = getCurrencyExponent(toCurrency) - getCurrencyExponent(fromCurrency);
  const absAmount = BigInt(Math.abs(safeAmount));
  const numerator =
    expDiff >= 0
      ? absAmount * rateNumerator * 10n ** BigInt(expDiff)
      : absAmount * rateNumerator;
  const denominator =
    expDiff >= 0
      ? 10n ** BigInt(rateScale)
      : 10n ** BigInt(rateScale - expDiff);

  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const roundedAbs = remainder * 2n >= denominator ? quotient + 1n : quotient;
  const signed = safeAmount < 0 ? -Number(roundedAbs) : Number(roundedAbs);
  return assertSafeMinorUnits(signed === 0 ? 0 : signed, 'converted amount');
}

/**
 * Computes percentage to one decimal place (e.g. 82.5) without intermediate float drift.
 */
export function percentageOfMinor(partMinor: number, wholeMinor: number): number {
  if (wholeMinor <= 0) return 0;
  return Math.round((partMinor * 1000) / wholeMinor) / 10;
}
