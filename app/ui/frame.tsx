"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { cashKey } from "@/lib/cash";
import { LANG_COOKIE, LOCALES, LOCALE_NAME, isLocale, type Locale } from "@/lib/i18n";
import type { AccountAction } from "@/lib/potosi";
import { Logo } from "./logo";
import { Chevron, Glyph, Next } from "./icons";
import { useInside } from "./inside";
import { HOME, PlaceLinks, SETTINGS, useAtPlace, useCameFrom, useLastPlace } from "./places";
import { ThemeSwitch, useKeptTheme } from "./theme";

export function Brand() {
  const { copy } = useCopy();
  // Whoever has an account is taken to it: the first screen has nothing for them any more.
  const inside = usePotosi().account !== null;
  return (
    <Link href={inside ? HOME : "/"} aria-label={inside ? copy.header.toAccount : copy.header.home} data-testid="brand" className="-my-[9px] inline-flex min-h-11 items-center gap-2.5">
      <Logo className="h-[26px] w-[20.4px]" />
      <span className="font-serif text-head font-semibold leading-none">Potosí</span>
    </Link>
  );
}

/** The address without its language. On the server it always has one, in the browser only when a link named it. */
function plainPath(pathname: string | null): string {
  const [, first, ...rest] = (pathname ?? "/").split("/");
  return isLocale(first) ? `/${rest.join("/")}` : (pathname ?? "/");
}

function LanguageMenu() {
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
        className="flex h-11 cursor-pointer list-none items-center gap-1.5 border border-edge bg-surface px-3 text-note font-medium text-ink hover:bg-desk [&::-webkit-details-marker]:hidden"
      >
        <Glyph name="language" className="size-4" />
        {/* The code, where the name has no room. */}
        <span className="uppercase xl:hidden">{locale}</span>
        <span className="max-xl:hidden">{LOCALE_NAME[locale]}</span>
        <Chevron />
      </summary>
      <ul className="absolute right-0 top-[calc(100%-1px)] z-30 min-w-[176px] border border-edge bg-surface text-left">
        {LOCALES.map((code) => (
          <li key={code}>
            {/* A page whose address is not known when the app is built has it only when it is asked for. Each link waits by itself: something this small arrives in its place, with no script to move it. */}
            <Suspense fallback={<LanguageChoice code={code} path="/" />}>
              <LanguageChoiceHere code={code} />
            </Suspense>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** One language of the menu: a link, which works without scripts and without cookies. Its look is `.language-choice` in globals.css, to keep it short. */
function LanguageChoice({ code, path, name = "language", onSame }: { code: Locale; path: string; name?: string; onSame?: () => void }) {
  const { locale } = useCopy();
  return (
    <a
      href={path === "/" ? `/${code}` : `/${code}${path}`}
      lang={code}
      hrefLang={code}
      aria-current={code === locale ? "true" : undefined}
      data-testid={`${name}-${code}`}
      className="language-choice"
      // With the choice already kept, the link comes back to this same address, without the language in it (proxy.ts).
      onClick={(event) => {
        if (code === locale) {
          event.preventDefault();
          event.currentTarget.closest("details")?.removeAttribute("open");
          onSame?.();
          return;
        }
        event.currentTarget.search = window.location.search;
        document.cookie = `${LANG_COOKIE}=${code}; path=/; max-age=31536000; samesite=lax`;
      }}
    >
      {LOCALE_NAME[code]}
    </a>
  );
}

const LanguageChoiceHere = (props: { code: Locale; name?: string; onSame?: () => void }) => <LanguageChoice {...props} path={plainPath(usePathname())} />;

/** The same languages as a list, for the settings. `onSame` is told when the one in use is chosen again. */
export function LanguageList({ onSame }: { onSame: () => void }) {
  return (
    <ul className="divide-y divide-line border border-edge [&_a]:min-h-12 [&_a]:px-4 [&_a]:outline-offset-[-3px]">
      {LOCALES.map((code) => (
        <li key={code}>
          <Suspense fallback={<LanguageChoice code={code} path="/" name="settings-language" />}>
            <LanguageChoiceHere code={code} name="settings-language" onSame={onSame} />
          </Suspense>
        </li>
      ))}
    </ul>
  );
}

/** The menu of languages. Choosing one loads the page in it: its texts come from the server. */
export function LanguageSwitch() {
  return <LanguageMenu />;
}

/** The two columns of the desk. */
export const DESK_COLUMNS = "lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-x-[72px]";

/** The address of each action. */
export const ACTION_PATH: Record<AccountAction, string> = { deposit: "/deposit", withdraw: "/withdraw", get: "/get", giveBack: "/give-back" };

/** "unscripted": only where the browser runs no scripts, because a script takes whoever has no account away from there. */
type Shown = "yes" | "no" | "unscripted";
const UNSCRIPTED = "hidden [@media(scripting:none)]:block";

/**
 * What the frame of a page has around it, the one rule for all of them. Inside,
 * where there is an account, the light and the language are in the settings, and
 * so is everything the foot of the page leads to. The pages for everybody keep
 * their foot. The page of an account shows neither while the account is read,
 * so nothing comes and goes. `outside` is a page from before entering, which has
 * no way to the settings: it shows the two controls to everybody.
 */
function useAround(outside = false): { controls: Shown; foot: Shown } {
  const entered = usePotosi().account !== null;
  const inside = useInside();
  return { controls: outside ? "yes" : entered ? "no" : inside ? "unscripted" : "yes", foot: !inside ? "yes" : entered ? "no" : "unscripted" };
}

function Controls({ outside }: { outside?: boolean }) {
  const { controls } = useAround(outside);
  if (controls === "no") return null;
  return (
    <div className={controls === "yes" ? "" : UNSCRIPTED}>
      <div data-testid="header-controls" className="flex items-center gap-2">
        <ThemeSwitch />
        <LanguageSwitch />
      </div>
    </div>
  );
}

/**
 * Where the way back in the header of a page leads. "room": to the screen the
 * visitor came from; "place": to the last of the three places. A page for everybody
 * names two: where it is reached from inside, and from outside.
 */
export type Back = "room" | "place" | { mine: string; anyone: string } | (string & {});

export function useBack(back: Back | undefined): string | undefined {
  const room = useCameFrom();
  const place = useLastPlace();
  const entered = usePotosi().account !== null;
  if (typeof back === "object") return entered ? back.mine : back.anyone;
  return back === "room" ? room : back === "place" ? place : back;
}

const BACK = "-my-[9px] inline-flex h-11 shrink-0 items-center gap-2 border border-edge bg-surface px-3 text-small font-medium hover:bg-desk";

/**
 * Where the header of a page with a way back holds the page's title: the title
 * of the page is drawn there and nowhere else. null: this header has no such
 * place, and the title stays in the page.
 */
const TitlePlace = createContext<HTMLElement | null>(null);
export const TitlePlaceProvider = TitlePlace.Provider;
export const useTitlePlace = () => useContext(TitlePlace);

/**
 * The one line at the top of every page. In a place: the brand, the places where
 * the window is wide, and the person of the profile and the settings. On a page
 * with a way back: the way back at the left, only its arrow on a phone, and the
 * page's title in the middle, which `titlePlace` receives the element of. On any
 * other page the brand. Whoever has no account also has the light and the language.
 * `bare` has no line under it: the first screen, where nothing begins there.
 * `outside` shows the light and the language with an account too: the first screen and the login.
 */
export function Header({ back, bare = false, outside = false, titlePlace }: { back?: Back; bare?: boolean; outside?: boolean; titlePlace?: (place: HTMLElement | null) => void }) {
  useKeptTheme();
  const { copy } = useCopy();
  const place = useAtPlace();
  const entered = usePotosi().account !== null;
  const target = useBack(back);
  if (place) {
    return (
      <header className={`${HEADER} ${RULE}`}>
        <Brand />
        <PlaceLinks />
        <Controls />
        {entered ? (
          <Link href={SETTINGS} aria-label={copy.header.settings} title={copy.header.settings} data-testid="go-settings" className="-my-[9px] grid size-11 shrink-0 place-items-center border border-edge bg-surface text-ink hover:bg-desk">
            <Glyph name="profile" />
          </Link>
        ) : null}
      </header>
    );
  }
  if (target !== undefined) {
    return (
      <header data-entered={entered || undefined} className={`relative flex min-h-[59px] items-center justify-between gap-3 pb-3.5 ${bare ? "" : RULE}`}>
        <Link href={target} aria-label={copy.header.back} className={`${BACK} relative z-[1] max-lg:w-11 max-lg:justify-center max-lg:px-0`} data-testid="back">
          <Chevron className="rotate-90" />
          <span className="max-lg:hidden">{copy.header.back}</span>
        </Link>
        {/* Centred against the whole header, whatever stands at its sides. */}
        <div ref={titlePlace} data-testid="header-title" className="pointer-events-none absolute inset-x-14 bottom-3.5 top-0 flex items-center justify-center text-center lg:inset-x-32 [&>*]:min-w-0" />
        <div className="relative z-[1]">
          <Controls />
        </div>
      </header>
    );
  }
  return (
    <header className={`${HEADER} ${bare ? "" : RULE}`}>
      <Brand />
      <Controls outside={outside} />
    </header>
  );
}

const HEADER = "flex min-h-[59px] items-center justify-between gap-3 pb-3.5";
const RULE = "border-b border-edge";

const LINK = "inline-flex min-h-11 items-center text-small font-medium text-ink hover:text-muted";
const CHOICE = "inline-flex min-h-11 items-center border border-edge px-3.5 font-medium hover:bg-desk";

/** A row of a list of settings. */
export const ROW = "flex min-h-12 w-full items-center gap-3.5 px-4 text-left text-body font-medium leading-tight text-ink outline-offset-[-3px] hover:bg-desk";

/** What a row says at its end: the value it has now, and whether it leads somewhere. */
export const RowEnd = ({ value, leads = false }: { value?: ReactNode; leads?: boolean }) => (
  <span className="ml-auto flex shrink-0 items-center gap-2.5 text-small font-normal text-muted">
    {value}
    {leads ? <Next /> : null}
  </span>
);

/**
 * The way out of an account. A test account ends with it, because its key is
 * only here, so it says that and asks once more. A wallet or a passkey can
 * come back, so it just leaves.
 */
export function Leave({ row = false }: { row?: boolean }) {
  const { copy } = useCopy();
  const { mode, testAccount, leave } = usePotosi();
  const [asking, setAsking] = useState(false);
  const t = copy.footer.leaving;
  if (!asking) {
    return (
      <button type="button" className={row ? ROW : LINK} data-testid="leave" onClick={() => (testAccount ? setAsking(true) : void leave())}>
        {row ? <Glyph name="exit" /> : null}
        {copy.footer.leave}
      </button>
    );
  }
  return (
    <div role="group" aria-label={copy.footer.leave} data-testid="leaving" className={`flex flex-col gap-1 bg-surface leading-[1.45] text-ink ${row ? "p-4 text-small" : "my-2 max-w-[440px] border border-edge px-3 py-2.5"}`}>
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

/** The foot of the pages for everybody: the brand on a ground of ink, what Potosí does in one line, and everything that is not on the main path. */
export function Footer({ children, width = "max-w-[1200px] lg:px-10" }: { children?: ReactNode; width?: string }) {
  const { copy } = useCopy();
  const { account } = usePotosi();
  const { foot } = useAround();
  // The room for the bar of places, which floats over the end of the page. Zero where there is none.
  const room = <div aria-hidden="true" className="h-(--bar)" />;
  if (foot === "no") return room;
  return (
    <>
      {foot === "yes" ? null : room}
      <footer className={`night relative overflow-hidden border-t border-edge pb-(--bar) ${foot === "yes" ? "" : UNSCRIPTED}`}>
        <Logo className="pointer-events-none absolute -right-8 -top-10 h-[340px] w-[267px] text-ink opacity-[0.07] sm:right-6 lg:right-16" />
        <div className={`relative mx-auto w-full px-5 py-8 lg:py-12 ${width}`}>
          <div className="flex items-center gap-3.5">
            <Logo className="h-11 w-[34.6px]" />
            <span className="font-serif text-[34px] font-semibold leading-none">Potosí</span>
          </div>
          <p className="mt-4 max-w-[320px] font-serif text-lead font-semibold leading-snug lg:max-w-[420px] lg:text-head">{copy.footer.line}</p>
          <div className="mt-6 border-t border-line pt-2 text-note text-muted">
            <nav aria-label={copy.footer.label}>
              <ul className="flex flex-wrap gap-x-6">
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
                {cashKey() === null ? null : (
                  <li>
                    <Link href="/cash" className={LINK} data-testid="footer-cash">
                      {copy.settings.cash}
                    </Link>
                  </li>
                )}
                {account === null ? null : (
                  <li>
                    <Leave />
                  </li>
                )}
              </ul>
            </nav>
            {children}
          </div>
        </div>
      </footer>
    </>
  );
}
