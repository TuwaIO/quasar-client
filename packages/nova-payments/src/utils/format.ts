/**
 * @file Numbers, amounts, addresses, countdowns and notes of several sentences as the checkout shows them, in the
 * language of the page.
 */

import { formatBaseUnits } from '@tuwaio/orbit-core';

/**
 * A decimal string from an integer amount of minor units (cents), without floating point.
 *
 * @param minor - Minor units, as a decimal integer string (may be negative).
 * @param digits - Minor digits of the currency (default `2`).
 * @returns The decimal, for example `89.54` for `8954`.
 */
export function minorToDecimal(minor: string, digits = 2): string {
  const negative = minor.startsWith('-');
  const raw = negative ? minor.slice(1) : minor;
  // In JS `slice(0, -0)` returns `''` because `-0 === 0`; zero-decimal currencies have no fractional digits
  if (digits <= 0) return `${negative ? '-' : ''}${raw || '0'}`;
  const units = raw.padStart(digits + 1, '0');
  return `${negative ? '-' : ''}${units.slice(0, -digits)}.${units.slice(-digits)}`;
}

/** The decimal separator of a language. */
const decimalSeparator = (locale: string) =>
  new Intl.NumberFormat(locale).formatToParts(1.1).find((part) => part.type === 'decimal')?.value ?? '.';

/**
 * A fiat amount with two decimals and the grouping of the language, without the currency (the checkout shows its
 * code next to it).
 *
 * @param amount - A decimal string or a number.
 * @param locale - BCP 47 language of the page.
 * @returns The formatted amount, for example `1,234.50` in English and `1.234,50` in German.
 */
export function formatFiat(amount: string | number, locale: string): string {
  // Exact BigInt decimal rounding to two minor digits avoids floating-point precision loss and rounds instead of truncating
  const raw = typeof amount === 'number' ? amount.toFixed(2) : amount.trim();
  const negative = raw.startsWith('-');
  const unsigned = negative || raw.startsWith('+') ? raw.slice(1) : raw;
  const [wholeStr = '0', fracStr = ''] = unsigned.split('.');
  const whole = BigInt(wholeStr || '0');
  const firstTwo = BigInt(fracStr.padEnd(2, '0').slice(0, 2));
  const roundUp = fracStr.length > 2 && fracStr.charCodeAt(2) >= 53;
  const totalCents = whole * 100n + firstTwo + (roundUp ? 1n : 0n);
  const sign = negative && totalCents > 0n ? '-' : '';
  const grouped = new Intl.NumberFormat(locale).format(totalCents / 100n);
  const cents = (totalCents % 100n).toString().padStart(2, '0');
  return `${sign}${grouped}${decimalSeparator(locale)}${cents}`;
}

/**
 * A token amount from base units, exact: every decimal the amount has (at least two), never rounded, with the
 * grouping of the language. What the buyer sends must match the wallet to the last digit.
 *
 * @param baseUnits - Base units, as a decimal integer string.
 * @param decimals - Decimals of the token.
 * @param locale - BCP 47 language of the page.
 * @returns The formatted amount, for example `89.54` for `89540000` with 6 decimals.
 */
export function formatTokenAmount(baseUnits: string, decimals: number, locale: string): string {
  const value = BigInt(baseUnits);
  const negative = value < 0n;
  const units = negative ? -value : value;
  const scale = 10n ** BigInt(decimals);
  const whole = new Intl.NumberFormat(locale).format(units / scale);
  const fraction = (units % scale).toString().padStart(decimals, '0').replace(/0+$/, '').padEnd(2, '0');
  return `${negative ? '-' : ''}${whole}${decimalSeparator(locale)}${fraction}`;
}

/**
 * A network fee for a line of text: an estimate, so six decimals at most. A fee below that says nothing a reader can use
 * (the wallet sets its own and may well charge more), so it has no number.
 *
 * @param baseUnits - Base units, as a decimal integer string (not negative).
 * @param decimals - Decimals of the native token.
 * @param locale - BCP 47 language of the page.
 * @returns For example `0.000036` for 36082500481100 with 18 decimals; `null` for a fee below `0.000001`.
 */
export function formatFeeAmount(baseUnits: string, decimals: number, locale: string): string | null {
  const unit = 10n ** BigInt(Math.max(decimals - 6, 0));
  const rounded = ((BigInt(baseUnits) + unit / 2n) / unit) * unit;
  return rounded === 0n ? null : formatTokenAmount(rounded.toString(), decimals, locale);
}

/**
 * A token amount as a wallet takes it when pasted: exact, with a dot, without grouping or trailing zeros.
 *
 * @param baseUnits - Base units, as a decimal integer string (not negative).
 * @param decimals - Decimals of the token.
 * @returns For example `89.54` for `89540000` with 6 decimals, `5` for `5000000`.
 */
export function baseUnitsToDecimal(baseUnits: string, decimals: number): string {
  return formatBaseUnits(baseUnits, decimals) ?? '0';
}

export { shortAddress } from '@tuwaio/orbit-core';

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * Time left as a countdown: `mm:ss` under an hour, `hh:mm:ss` under a day, `Nd hh:mm` beyond, where seconds say nothing
 * and would not fit beside the date in the summary.
 *
 * @param ms - Milliseconds left; a negative value counts as zero.
 * @returns The countdown.
 */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${pad(hours)}:${pad(minutes)}`;
  if (hours > 0) return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * The sentences of one note: a space between them, none after a full-width stop (Chinese).
 *
 * @param parts - The sentences; empty ones are left out.
 * @returns The note.
 * @internal
 */
export function joinSentences(...parts: Array<string | null | undefined>): string {
  return parts.reduce<string>((text, part) => {
    if (!part) return text;
    return text && !/[。！？]$/.test(text) ? `${text} ${part}` : `${text}${part}`;
  }, '');
}
