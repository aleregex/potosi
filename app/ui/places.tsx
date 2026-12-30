"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { isLocale } from "@/lib/i18n";
import { Glyph, type IconName } from "./icons";

interface Place {
  name: "home" | "account" | "yield" | "profile";
  icon: IconName;
  href: string;
  /** The first part of the addresses that belong to it. */
  pages: readonly string[];
}

const HOME: Place = { name: "home", icon: "home", href: "/", pages: [""] };
const ACCOUNT: Place = { name: "account", icon: "account", href: "/account", pages: ["account", "operations", "bonds", "dollars", "start", "buy", "deposit", "withdraw", "get", "give-back", "receipt", "free", "refused"] };
const YIELD: Place = { name: "yield", icon: "yield", href: "/yield", pages: ["yield"] };
/** Who is here, and the way to everything the other places do not claim: the proof, the tools and the pages to read. */
const PROFILE: Place = { name: "profile", icon: "profile", href: "/profile", pages: [] };

/** The places there are. They are an account's: a visitor without one has only the first screen, so there are none. */
function usePlaces(): Place[] {
  return usePotosi().account === null ? [] : [ACCOUNT, YIELD, PROFILE];
}

/** The place a page belongs to. The start belongs to none while there is an account, nor an account's page while there is none. */
function placeOf(pathname: string | null, places: readonly Place[]): Place | undefined {
  const [, first = "", second = ""] = (pathname ?? "/").split("/");
  // On the server the address always has its language.
  const page = isLocale(first) ? second : first;
  const owner = [HOME, ACCOUNT, YIELD].find(({ pages }) => pages.includes(page)) ?? PROFILE;
  return places.find((place) => place === owner);
}

const LINK = "outline-offset-[-4px] after:absolute after:inset-0";

function PlaceLinkHere({ place, places }: { place: Place; places: readonly Place[] }) {
  return <PlaceLink place={place} here={placeOf(usePathname(), places) === place} />;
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
const WaitingLink = (props: { place: Place; places: readonly Place[] }) => (
  <Suspense fallback={<PlaceLink place={props.place} />}>
    <PlaceLinkHere {...props} />
  </Suspense>
);

/** On a phone: a bar that floats over the foot of the window, under the thumb. Its border is where it ends: around it the page goes on. It comes last in the page, and a sheet covers it. */
export function PlaceBar() {
  const { copy } = useCopy();
  const places = usePlaces();
  if (places.length === 0) return null;
  return (
    <nav aria-label={copy.header.menu} data-testid="place-bar" className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-5 pb-[calc(12px+env(safe-area-inset-bottom))] lg:hidden">
      <ul className="pointer-events-auto mx-auto grid max-w-[400px] auto-cols-fr grid-flow-col divide-x divide-line border border-edge bg-surface">
        {places.map((place) => (
          <li
            key={place.name}
            className="relative flex h-14 flex-col items-center justify-center gap-1 text-[12px] font-medium leading-none text-muted has-aria-[current]:bg-ink has-aria-[current]:text-paper [&>a]:has-aria-[current]:outline-paper"
          >
            <Glyph name={place.icon} />
            <WaitingLink place={place} places={places} />
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The same places in the header, where the window is wide. */
export function PlaceLinks() {
  const { copy } = useCopy();
  const places = usePlaces();
  if (places.length === 0) return null;
  return (
    <nav aria-label={copy.header.menu} data-testid="place-links" className="mr-auto hidden pl-8 lg:block">
      <ul className="flex gap-7">
        {places.map((place) => (
          <li key={place.name} className="relative flex h-11 items-center text-small font-medium text-muted before:absolute before:inset-x-0 before:-bottom-[15px] before:h-[3px] hover:text-ink has-aria-[current]:text-ink has-aria-[current]:before:bg-ink">
            <WaitingLink place={place} places={places} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
