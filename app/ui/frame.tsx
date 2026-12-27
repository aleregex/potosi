"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { LANG_COOKIE, isLocale } from "@/lib/i18n";
import type { AccountAction } from "@/lib/potosi";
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

/** The address without its language. On the server it always has one, in the browser only when a link named it. */
function plainPath(pathname: string | null): string {
  const [, first, ...rest] = (pathname ?? "/").split("/");
  return isLocale(first) ? `/${rest.join("/")}` : (pathname ?? "/");
}

function LanguageLink({ path }: { path: string }) {
  const { copy, locale } = useCopy();
  const other = locale === "es" ? "en" : "es";
  return (
    <a
      href={path === "/" ? `/${other}` : `/${other}${path}`}
      lang={other}
      hrefLang={other}
      aria-label={`${copy.header.language}: ${copy.header.languageLabel}`}
      data-testid="language"
      className="-my-[9px] inline-flex min-h-11 items-center text-[13px] underline underline-offset-2 hover:text-positive"
      // With the choice already kept, the link comes back to this same address, without the language in it (proxy.ts).
      onClick={(event) => {
        event.currentTarget.search = window.location.search;
        document.cookie = `${LANG_COOKIE}=${other}; path=/; max-age=31536000; samesite=lax`;
      }}
    >
      {copy.header.language}
    </a>
  );
}

const LanguageHere = () => <LanguageLink path={plainPath(usePathname())} />;

/** Loads the page in the other language: its texts come from the server. It is a link, which works without scripts and without cookies. */
export function LanguageSwitch() {
  return (
    // A page whose address is not known when the app is built has it only when it is asked for.
    <Suspense fallback={<LanguageLink path="/" />}>
      <LanguageHere />
    </Suspense>
  );
}

/** The two columns of the desk. The header stands on the same ones. */
export const DESK_COLUMNS = "lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-x-[72px]";

/** Which of the four actions a screen belongs to, or the account itself, which is none of them. */
export type Place = AccountAction | "account";

/** The address of each action. */
export const ACTION_PATH: Record<AccountAction, string> = { deposit: "/deposit", withdraw: "/withdraw", get: "/get", giveBack: "/give-back" };

/** The four actions two by two, as the account shows them: the bonds kept here, and the dollars against them. */
export const ACTION_GROUPS = [
  { group: "bonds", actions: ["deposit", "withdraw"] },
  { group: "dollars", actions: ["get", "giveBack"] },
] as const satisfies ReadonlyArray<{ group: string; actions: readonly AccountAction[] }>;

/** The four actions in words, with the one the visitor is in marked. Whoever has an account goes from one to another here. Only where there is room for it. */
function PathLine({ place }: { place: Place }) {
  const { copy } = useCopy();
  const { account } = usePotosi();
  return (
    <nav aria-label={copy.header.path} data-testid="path-line" className="mr-auto hidden items-center gap-3 whitespace-nowrap text-[13px] lg:flex xl:gap-4">
      {ACTION_GROUPS.map(({ group, actions }) => (
        <ul key={group} className="flex items-center gap-3 border-line not-first:border-l not-first:pl-3 xl:gap-4 xl:not-first:pl-4">
          {actions.map((action) => (
            <li key={action} aria-current={action === place ? "page" : undefined} className="aria-[current=page]:font-medium aria-[current=page]:text-ink">
              {account === null || action === place ? (
                copy.header.steps[action]
              ) : (
                <Link href={ACTION_PATH[action]} className="-my-3 inline-flex min-h-11 items-center underline-offset-2 hover:text-ink hover:underline">
                  {copy.header.steps[action]}
                </Link>
              )}
            </li>
          ))}
        </ul>
      ))}
    </nav>
  );
}

/** The one line at the top of every page: the brand, the language and what the page says at the right. */
export function Header({ children, place }: { children?: ReactNode; place?: Place }) {
  return (
    <header className={`flex items-center justify-between gap-3 border-b border-ink pb-3.5 ${place === undefined ? "" : DESK_COLUMNS}`}>
      <Brand />
      <div className="flex items-center gap-3.5 text-right text-[12px] text-muted">
        {place === undefined ? null : <PathLine place={place} />}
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
