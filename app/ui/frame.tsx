"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { LANG_COOKIE, LOCALES, LOCALE_NAME, isLocale } from "@/lib/i18n";
import type { AccountAction } from "@/lib/potosi";
import { Logo } from "./logo";
import { NetworkSwitch } from "./network-bar";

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

function LanguageMenu({ path }: { path: string }) {
  const { copy, locale } = useCopy();
  const menu = useRef<HTMLDetailsElement>(null);

  // Without scripts the summary opens and closes it; with them, so do Escape and a press outside.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menu.current?.open) return;
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus();
    };
    const onPress = (event: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, []);

  return (
    <details ref={menu} className="relative">
      <summary
        aria-label={`${copy.header.language}: ${LOCALE_NAME[locale]}`}
        data-testid="language"
        className="-my-[7px] inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 align-top text-[13px] font-medium text-ink hover:border-ink [&::-webkit-details-marker]:hidden"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.25">
          <circle cx="8" cy="8" r="6.25" />
          <ellipse cx="8" cy="8" rx="2.75" ry="6.25" />
          <path d="M1.75 8h12.5" />
        </svg>
        {/* On a phone the code, where the name has no room. */}
        <span className="uppercase sm:hidden">{locale}</span>
        <span className="max-sm:hidden">{LOCALE_NAME[locale]}</span>
        <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 shrink-0 motion-safe:transition-transform [[open]>summary>&]:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 4l4 4 4-4" />
        </svg>
      </summary>
      <ul className="absolute right-0 top-[calc(100%+6px)] z-30 min-w-[176px] rounded-[14px] border border-ink bg-surface p-1 text-left shadow-[0_8px_24px_rgb(18_18_18/0.12)]">
        {LOCALES.map((code) => (
          <li key={code}>
            <a
              href={path === "/" ? `/${code}` : `/${code}${path}`}
              lang={code}
              hrefLang={code}
              aria-current={code === locale ? "true" : undefined}
              data-testid={`language-${code}`}
              className={`flex min-h-11 items-center justify-between gap-3 rounded-[10px] px-3 text-[15px] text-ink hover:bg-desk ${code === locale ? "font-semibold" : ""}`}
              // With the choice already kept, the link comes back to this same address, without the language in it (proxy.ts).
              onClick={(event) => {
                if (code === locale) {
                  event.preventDefault();
                  if (menu.current) menu.current.open = false;
                  return;
                }
                event.currentTarget.search = window.location.search;
                document.cookie = `${LANG_COOKIE}=${code}; path=/; max-age=31536000; samesite=lax`;
              }}
            >
              <span>{LOCALE_NAME[code]}</span>
              {code === locale ? (
                <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 6.5l2.75 2.75L10 3.5" />
                </svg>
              ) : null}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

const LanguageHere = () => <LanguageMenu path={plainPath(usePathname())} />;

/** Loads the page in another language: its texts come from the server. Each choice is a link, which works without scripts and without cookies. */
export function LanguageSwitch() {
  return (
    // A page whose address is not known when the app is built has it only when it is asked for.
    <Suspense fallback={<LanguageMenu path="/" />}>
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

/** The one line at the top of every page: the brand, what the page says, the network and the language. Beside a link of the page the switch waits for a wider window. */
export function Header({ children }: { children?: ReactNode }) {
  return (
    <header className="flex items-center justify-between gap-3 border-b border-ink pb-3.5">
      <Brand />
      <div className="flex items-center gap-2 text-right text-[12px] text-muted sm:gap-3.5">
        {children}
        <NetworkSwitch className={children === undefined ? "" : "max-sm:hidden"} />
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
