import type { Metadata } from "next";
import { isLocale, type Copy, type Locale } from ".";
import { en } from "./en";
import { es } from "./es";
import { pt } from "./pt";

/** Every language. Only for the server: the browser is sent the one it needs. */
export const COPY: Record<Locale, Copy> = { es, en, pt };

/** The title of a page in the language of its address. */
export const pageTitle =
  (key: keyof Copy["meta"]) =>
  async ({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> => {
    const { lang } = await params;
    return isLocale(lang) ? { title: COPY[lang].meta[key] } : {};
  };
