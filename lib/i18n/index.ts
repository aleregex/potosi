/** The three languages of the first screens. No dependency: a typed object per language. */
import type { Locale } from "../potosi/present";
import type { es } from "./es";

export type Copy = typeof es;
export type { Locale };

export const LOCALES: readonly Locale[] = ["es", "en", "pt"];
/** Each language by its own name, the same on every page. */
export const LOCALE_NAME: Record<Locale, string> = { es: "Español", en: "English", pt: "Português" };
/** Remembers the language chosen with the menu in the header. */
export const LANG_COOKIE = "potosi.lang";

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

/** The visitor's choice, else the first language of the browser that exists here, else English. */
export function pickLocale(cookie: string | undefined, acceptLanguage: string | null): Locale {
  if (isLocale(cookie)) return cookie;
  const wanted = (acceptLanguage ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().toLowerCase().split(";");
      const quality = params.map((param) => /^\s*q=([\d.]+)\s*$/.exec(param)?.[1]).find((value) => value !== undefined);
      return { language: tag.split("-")[0], quality: quality === undefined ? 1 : Number(quality) };
    })
    .filter(({ quality }) => quality > 0)
    .sort((a, b) => b.quality - a.quality);
  return wanted.map(({ language }) => language).find(isLocale) ?? "en";
}

/** Puts values into a text's `{names}`. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}
