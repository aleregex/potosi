/**
 * How figures, dates and account numbers are written on the first screens, in
 * the visitor's language. Digits are cut, never rounded up, as everywhere else.
 */
import type { Address } from "./client";
import { DAY } from "./params";
import { DECIMALS, SCALE, formatAmount, formatBps } from "./units";

export type Locale = "es" | "en" | "pt";

/** Formatted text uses "," for thousands and "." for decimals. Spanish swaps them. */
const localize = (text: string, locale: Locale) =>
  locale === "en" ? text : text.replace(/[.,]/g, (mark) => (mark === "." ? "," : "."));

const LESS_THAN: Record<Locale, string> = { es: "menos de", en: "less than", pt: "menos de" };

/** "$1.084,68" in Spanish, "$1,084.68" in English. Something that the decimals shown would turn into nothing is "less than $0.01". */
export function formatMoney(value: bigint, locale: Locale, decimals = 2): string {
  const least = SCALE / 10n ** BigInt(decimals);
  if (value > 0n && value < least) return `${LESS_THAN[locale]} ${formatMoney(least, locale, decimals)}`;
  const text = localize(formatAmount(value, { minDecimals: decimals, maxDecimals: decimals }), locale);
  return text.startsWith("-") ? `-$${text.slice(1)}` : `$${text}`;
}

/** An amount inside a sentence: "300", or "300,50" when it is not whole. */
export function formatCount(value: bigint, locale: Locale): string {
  const cents = SCALE / 100n;
  const whole = (value / cents) % 100n === 0n;
  return localize(formatAmount(value, { minDecimals: whole ? 0 : 2, maxDecimals: whole ? 0 : 2 }), locale);
}

/** The same with every decimal it has, for an amount that is about to move: nothing is cut. */
export const formatExact = (value: bigint, locale: Locale): string =>
  localize(formatAmount(value, { minDecimals: value % SCALE === 0n ? 0 : 2, maxDecimals: DECIMALS }), locale);

/** The amount in whole dollars. */
export const formatWhole = (value: bigint, locale: Locale) =>
  localize(formatAmount(value, { minDecimals: 0, maxDecimals: 0 }), locale);

/** Basis points as a percentage: 9000 is "90%". */
export const formatShare = (bps: number, locale: Locale) => localize(formatBps(bps), locale);

/** A growth per day, with 7 decimals, as the percentage it makes in a year. Two decimals, so that it agrees with the sums beside it. */
export function formatYearlyRate(ratePerDay: bigint, locale: Locale): string {
  const bps = (ratePerDay * 365n * 10_000n + SCALE / 2n) / SCALE;
  return localize(`${bps / 100n}.${String(bps % 100n).padStart(2, "0")}%`, locale);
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

/** "9 dic", in the UTC day by which bonds are counted. */
export const formatDay = (time: number, locale: Locale): string => new Intl.DateTimeFormat(locale, { timeZone: "UTC", day: "numeric", month: "short" }).format(time * 1000);

/** A bar of the chart by its short name, "9", "dic" or "2026", and by its whole one, "9 dic", "diciembre de 2026" or "2026". */
export function formatBar(time: number, unit: "day" | "month" | "year", locale: Locale, whole = false): string {
  const options: Intl.DateTimeFormatOptions =
    unit === "day" ? { day: "numeric", ...(whole ? { month: "short" } : {}) } : unit === "month" ? (whole ? { month: "long", year: "numeric" } : { month: "short" }) : { year: "numeric" };
  const text = new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(time * 1000);
  return whole ? text : text.replace(".", "");
}

/** "10:41 UTC", for moments of the same day. */
export const formatHour = (time: number, locale: Locale): string =>
  `${new Intl.DateTimeFormat(locale, { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(time * 1000)} UTC`;

/** "27 de diciembre de 2026, 06:21 UTC": a moment that reads the same for everybody, on the server too. */
export function formatMoment(time: number, locale: Locale): string {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(time * 1000);
  const day = part(locale === "en" ? { day: "numeric", month: "long", year: "numeric" } : { dateStyle: "long" });
  return `${day}, ${part({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} UTC`;
}

/** The certificate's number: six digits that the account's address always gives. */
export function certificateNumber(address: Address): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < address.length; i += 1) hash = Math.imul(hash ^ address.charCodeAt(i), 0x01000193) >>> 0;
  return String(hash % 1_000_000).padStart(6, "0");
}
