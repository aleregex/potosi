/**
 * Reads the amounts people type, by the rules of the page's language: Spanish
 * and Portuguese write "1.234,5" and English "1,234.5". What could mean two things is
 * refused instead of guessed, and nothing is ever rounded or cut.
 */
import type { Locale } from "./present";
import { DECIMALS, SCALE } from "./units";

const MARKS: Record<Locale, { decimal: string; thousands: string }> = {
  es: { decimal: ",", thousands: "." },
  en: { decimal: ".", thousands: "," },
  pt: { decimal: ",", thousands: "." },
};

/**
 * Why a text is no amount: nothing typed, not a number, more decimals than the
 * asset has, or marks that do not stand where this language puts them.
 */
export type AmountFault = "empty" | "notANumber" | "tooManyDecimals" | "marks";
export type ReadAmount = { amount: bigint } | { fault: AmountFault };

export function readAmount(text: string, locale: Locale): ReadAmount {
  const cleaned = text.trim().replace(/^\$\s*/, "");
  if (cleaned === "") return { fault: "empty" };
  if (!/^[\d.,]*\d[\d.,]*$/.test(cleaned)) return { fault: "notANumber" };
  const { decimal, thousands } = MARKS[locale];
  const [whole, fraction = "", ...more] = cleaned.split(decimal);
  if (more.length > 0 || fraction.includes(thousands)) return { fault: "marks" };
  const groups = whole.split(thousands);
  if (groups.length > 1) {
    const [first, ...rest] = groups;
    // "0.001" in Spanish is somebody's thousandth, not a thousand of nothing.
    if (!/^[1-9]\d{0,2}$/.test(first) || rest.some((group) => group.length !== 3)) return { fault: "marks" };
  }
  if (fraction.length > DECIMALS) return { fault: "tooManyDecimals" };
  return { amount: BigInt(groups.join("") || "0") * SCALE + BigInt(fraction.padEnd(DECIMALS, "0")) };
}
