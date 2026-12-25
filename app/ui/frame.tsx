"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { LANG_COOKIE } from "@/lib/i18n";
import { Logo } from "./logo";

export function Brand() {
  const { copy } = useCopy();
  return (
    <Link href="/" aria-label={copy.header.home} className="-my-[9px] inline-flex min-h-11 items-center gap-2.5">
      <Logo className="h-[26px] w-[20.4px]" />
      <span className="font-serif text-[20px] font-semibold leading-none">Potosí</span>
    </Link>
  );
}

/** Shows every page in the other language. The page is loaded again: its texts come from the server. */
export function LanguageSwitch() {
  const { copy, locale } = useCopy();
  const other = locale === "es" ? "en" : "es";
  return (
    <button
      type="button"
      lang={other}
      aria-label={`${copy.header.language}: ${copy.header.languageLabel}`}
      data-testid="language"
      className="-my-[9px] inline-flex min-h-11 items-center text-[13px] underline underline-offset-2 hover:text-positive"
      onClick={() => {
        document.cookie = `${LANG_COOKIE}=${other}; path=/; max-age=31536000; samesite=lax`;
        window.location.reload();
      }}
    >
      {copy.header.language}
    </button>
  );
}

/** The one line at the top of every page: the brand, the language and what the page says at the right. */
export function Header({ children }: { children?: ReactNode }) {
  return (
    <header className="flex items-center justify-between gap-3 border-b border-ink pb-3.5">
      <Brand />
      <div className="flex items-center gap-3.5 text-right text-[12px] text-muted">
        {children}
        <LanguageSwitch />
      </div>
    </header>
  );
}

const LINK = "inline-flex min-h-11 items-center underline underline-offset-4 hover:text-positive";

/** Everything that is not on the main path, under it. */
export function Footer({ children }: { children?: ReactNode }) {
  const { copy } = useCopy();
  const { account, leave } = usePotosi();
  return (
    <footer className="border-t border-line pt-1 text-[13px] text-muted">
      <nav aria-label={copy.footer.label}>
        <ul className="flex flex-wrap gap-x-5">
          <li>
            <Link href="/advanced" className={LINK} data-testid="footer-advanced">
              {copy.footer.advanced}
            </Link>
          </li>
          <li>
            <Link href="/break-it" className={LINK} data-testid="footer-break-it">
              {copy.footer.breakIt}
            </Link>
          </li>
          <li>
            <Link href="/about" className={LINK} data-testid="footer-about">
              {copy.footer.about}
            </Link>
          </li>
          {account === null ? null : (
            <li>
              <button type="button" className={LINK} data-testid="leave" onClick={() => void leave()}>
                {copy.footer.leave}
              </button>
            </li>
          )}
        </ul>
      </nav>
      {children}
    </footer>
  );
}
