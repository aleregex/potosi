"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, createContext, useContext, useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { isLocale } from "@/lib/i18n";
import { Glyph, type IconName } from "./icons";

interface Place {
  name: "bonds" | "loan" | "account";
  icon: IconName;
  href: string;
}

/** The three places of an account, in order: Home, with all that one has, then Earn, where the bonds are, and Loan. The first is where everybody arrives. The names are those of the addresses, which stay. */
export const PLACES: readonly Place[] = [
  { name: "account", icon: "home", href: "/account" },
  { name: "bonds", icon: "yield", href: "/bonds" },
  { name: "loan", icon: "loan", href: "/loan" },
];
export const HOME = PLACES[0].href;
export const SETTINGS = "/settings";

/** Whether the page is one of the three places. Every other page has a way back in its header, and no bar. */
const AtPlaceContext = createContext(false);
export const useAtPlace = (): boolean => useContext(AtPlaceContext);

/** Around the three places, in their layout: app/[lang]/(first)/(inside)/(places). `with-bar` keeps the room of the bar (globals.css). */
export function AtPlace({ children }: { children: ReactNode }) {
  return (
    <AtPlaceContext.Provider value>
      <div className="with-bar">
        {children}
        <PlaceBar />
      </div>
    </AtPlaceContext.Provider>
  );
}

/** Where the visitor was last: any screen that opens others, and of those the last that is a place. Another page load starts from the first place. */
const last = { room: HOME, place: HOME };
const listeners = new Set<() => void>();

/** Notes that the visitor is in a room. Its screen stays mounted while another covers it, and this runs again when it comes back. */
export function useRoom(path: string): void {
  useEffect(() => {
    last.room = path;
    if (PLACES.some(({ href }) => href === path)) last.place = path;
    for (const listener of listeners) listener();
  }, [path]);
}

/** What a place opens when the visitor gets there: a button of another place asked for it. */
let opening: { place: string; path: string } | null = null;

/** Asks `place` to open `path` over itself once the visitor is there. The operation belongs to its place, not to where the button was. */
export function openThere(place: string, path: string): void {
  opening = { place, path };
}

/** What was asked of `place`, once. */
export function takeOpening(place: string): string | null {
  if (opening?.place !== place) return null;
  const { path } = opening;
  opening = null;
  return path;
}

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The address of the room the visitor came from: the first place after opening a link. */
export const useCameFrom = (): string => useSyncExternalStore(listen, () => last.room, () => HOME);

/** The same, but always one of the three places. */
export const useLastPlace = (): string => useSyncExternalStore(listen, () => last.place, () => HOME);

const LINK = "outline-offset-[-4px] after:absolute after:inset-0";

function PlaceLinkHere({ place }: { place: Place }) {
  const [, first = "", second = ""] = (usePathname() ?? "/").split("/");
  // On the server the address always has its language.
  return <PlaceLink place={place} here={`/${isLocale(first) ? second : first}` === place.href} />;
}

function PlaceLink({ place, here = false }: { place: Place; here?: boolean }) {
  const { copy } = useCopy();
  return (
    <Link href={place.href} aria-current={here ? "page" : undefined} data-testid={`place-${place.name}`} className={LINK}>
      {copy.header.nav[place.name]}
    </Link>
  );
}

/** Each link waits for the address by itself, where that is only known when the page is asked for: something this small arrives in its place, with no script to move it. */
const WaitingLink = ({ place }: { place: Place }) => (
  <Suspense fallback={<PlaceLink place={place} />}>
    <PlaceLinkHere place={place} />
  </Suspense>
);

/**
 * On a phone: a bar along the whole foot of the window, under the thumb, light
 * like a card, with a line over it. The place in use is in ink, with heavier
 * words and a rule over it; the others are muted. It comes last in the page, and a sheet covers it. A visitor
 * without an account has no places, so there is no bar.
 */
export function PlaceBar() {
  const { copy } = useCopy();
  const shown = usePotosi().account !== null;
  // For what is not inside the places: the scroll of the page, and the line of an operation that was put away.
  useLayoutEffect(() => {
    if (!shown) return;
    document.documentElement.dataset.bar = "";
    return () => void delete document.documentElement.dataset.bar;
  }, [shown]);
  if (!shown) return null;
  return (
    <nav aria-label={copy.header.menu} data-testid="place-bar" className="fixed inset-x-0 bottom-0 z-20 h-(--bar) border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto grid h-full max-w-[440px] auto-cols-fr grid-flow-col">
        {PLACES.map((place) => (
          <li
            key={place.name}
            className="relative flex flex-col items-center justify-center gap-1.5 text-[12px] font-medium leading-none text-muted before:absolute before:inset-x-0 before:top-0 before:h-[3px] has-aria-[current]:font-semibold has-aria-[current]:text-ink has-aria-[current]:before:bg-ink"
          >
            <Glyph name={place.icon} />
            <WaitingLink place={place} />
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The same places in the header, where the window is wide. */
export function PlaceLinks() {
  const { copy } = useCopy();
  if (usePotosi().account === null) return null;
  return (
    <nav aria-label={copy.header.menu} data-testid="place-links" className="mr-auto hidden pl-8 lg:block">
      <ul className="flex gap-7">
        {PLACES.map((place) => (
          <li key={place.name} className="relative flex h-11 items-center text-small font-medium text-muted before:absolute before:inset-x-0 before:-bottom-[15px] before:h-[3px] hover:text-ink has-aria-[current]:text-ink has-aria-[current]:before:bg-ink">
            <WaitingLink place={place} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
