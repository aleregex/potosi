"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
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
      className="-my-[9px] inline-flex min-h-11 items-center rounded-control px-2 text-[13px] font-medium text-ink hover:bg-line/40"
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

/** The two columns of the desk. */
export const DESK_COLUMNS = "lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-x-[72px]";

/** The places a form can be opened from. */
export const PLACE_PATH = { account: "/account", bonds: "/bonds", dollars: "/dollars" } as const;
export type Place = keyof typeof PLACE_PATH;

/** The address of each action. */
export const ACTION_PATH: Record<AccountAction, string> = { deposit: "/deposit", withdraw: "/withdraw", get: "/get", giveBack: "/give-back" };

/** The room the visitor was in last, for the way back from what is opened there. Another page load starts from the account. */
let room: string = PLACE_PATH.account;
const roomListeners = new Set<() => void>();

/** Notes that the visitor is in a room. Its screen stays mounted while another covers it, and this runs again when it comes back. */
export function useRoom(place: Place): void {
  useEffect(() => {
    room = PLACE_PATH[place];
    for (const listener of roomListeners) listener();
  }, [place]);
}

const listenToRoom = (listener: () => void) => {
  roomListeners.add(listener);
  return () => void roomListeners.delete(listener);
};

/** The address of the room the visitor came from: the account after opening a link. */
export const useCameFrom = (): string => useSyncExternalStore(listenToRoom, () => room, () => PLACE_PATH.account);

/** Says on every screen that no money here is real. Nothing where it is. */
export function TestMark() {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  return mode === "mainnet" ? null : <span data-testid="test-mark">{copy.header.note[mode]}</span>;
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

const LINK = "inline-flex min-h-11 items-center hover:text-ink";
const CHOICE = "inline-flex min-h-11 items-center rounded-control border border-line px-3.5 font-medium hover:border-ink";

/**
 * The way out of an account. A test account ends with it, because its key is
 * only here, so it says that and asks once more. A wallet or a passkey can
 * come back, so it just leaves.
 */
function Leave() {
  const { copy } = useCopy();
  const { mode, testAccount, leave } = usePotosi();
  const [asking, setAsking] = useState(false);
  const t = copy.footer.leaving;
  if (!asking) {
    return (
      <button type="button" className={LINK} data-testid="leave" onClick={() => (testAccount ? setAsking(true) : void leave())}>
        {copy.footer.leave}
      </button>
    );
  }
  return (
    <div role="group" aria-label={copy.footer.leave} data-testid="leaving" className="my-2 flex max-w-[440px] flex-col gap-1 border border-ink bg-surface px-3 py-2.5 leading-[1.45] text-ink">
      <p>{mode === "mock" ? t.simulated : t.text}</p>
      <p className="flex flex-wrap gap-2 pt-1">
        <button type="button" autoFocus className={CHOICE} data-testid="leave-stay" onClick={() => setAsking(false)}>
          {t.stay}
        </button>
        <button type="button" className={CHOICE} data-testid="leave-confirm" onClick={() => void leave()}>
          {t.confirm}
        </button>
      </p>
    </div>
  );
}

/** Everything that is not on the main path, under it. */
export function Footer({ children }: { children?: ReactNode }) {
  const { copy } = useCopy();
  const { account } = usePotosi();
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
              <Leave />
            </li>
          )}
        </ul>
      </nav>
      {children}
    </footer>
  );
}
