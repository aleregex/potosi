/**
 * How figures, dates and account numbers are written on the first screens, in
 * the visitor's language. Digits are cut, never rounded up, as everywhere else.
 */
import type { Address } from "./client";
import { DAY } from "./params";
import { SCALE, formatAmount, formatBps, parseAmount } from "./units";

export type Locale = "es" | "en";

/** Formatted text uses "," for thousands and "." for decimals. Spanish swaps them. */
const localize = (text: string, locale: Locale) =>
  locale === "en" ? text : text.replace(/[.,]/g, (mark) => (mark === "." ? "," : "."));

/** "$1.084,68" in Spanish, "$1,084.68" in English. */
export function formatMoney(value: bigint, locale: Locale, decimals = 2): string {
  const text = localize(formatAmount(value, { minDecimals: decimals, maxDecimals: decimals }), locale);
  return text.startsWith("-") ? `-$${text.slice(1)}` : `$${text}`;
}

/** An amount inside a sentence: "300", or "300,50" when it is not whole. */
export function formatCount(value: bigint, locale: Locale): string {
  const cents = SCALE / 100n;
  const whole = (value / cents) % 100n === 0n;
  return localize(formatAmount(value, { minDecimals: whole ? 0 : 2, maxDecimals: whole ? 0 : 2 }), locale);
}

/** The amount in whole dollars. */
export const formatWhole = (value: bigint, locale: Locale) =>
  localize(formatAmount(value, { minDecimals: 0, maxDecimals: 0 }), locale);

/** Basis points as a percentage: 9000 is "90%". */
export const formatShare = (bps: number, locale: Locale) => localize(formatBps(bps), locale);

/** A growth per day, with 7 decimals, as the percentage it makes in a year, to one decimal. */
export function formatYearlyRate(ratePerDay: bigint, locale: Locale): string {
  const tenths = (ratePerDay * 365n * 1_000n + SCALE / 2n) / SCALE;
  return localize(`${tenths / 10n}.${tenths % 10n}%`, locale);
}

/**
 * Reads an amount the way people type it in either language: the last mark is
 * the decimal one when at most two digits follow it. null when it is no amount.
 */
export function parseMoney(text: string): bigint | null {
  const cleaned = text.replace(/[\s$]/g, "");
  if (!/^\d[\d.,]*$/.test(cleaned)) return null;
  const last = Math.max(cleaned.lastIndexOf("."), cleaned.lastIndexOf(","));
  const isDecimal = last >= 0 && cleaned.length - last - 1 <= 2;
  const whole = (isDecimal ? cleaned.slice(0, last) : cleaned).replace(/[.,]/g, "");
  return parseAmount(isDecimal ? `${whole}.${cleaned.slice(last + 1).padEnd(1, "0")}` : whole);
}

/** "sábado, 10:41", with the day of the month once the weekday alone could be another week's. */
export function formatWhen(time: number, now: number, locale: Locale): string {
  const recent = now - time < 6 * DAY;
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    ...(recent ? {} : { day: "numeric", month: "long" }),
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(time * 1000);
}

/** "27 de diciembre de 2026, 06:21 UTC": a moment that reads the same for everybody, on the server too. */
export function formatMoment(time: number, locale: Locale): string {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(time * 1000);
  const day = part(locale === "es" ? { dateStyle: "long" } : { day: "numeric", month: "long", year: "numeric" });
  return `${day}, ${part({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} UTC`;
}

/** The certificate's number: six digits that the account's address always gives. */
export function certificateNumber(address: Address): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < address.length; i += 1) hash = Math.imul(hash ^ address.charCodeAt(i), 0x01000193) >>> 0;
  return String(hash % 1_000_000).padStart(6, "0");
}
