"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { isLocale } from "@/lib/i18n";
import { Glyph, type IconName } from "./icons";

interface Place {
  name: "home" | "account" | "activity" | "profile";
  icon: IconName;
  href: string;
  /** The first part of the addresses that belong to it. */
  pages: readonly string[];
}

const HOME: Place = { name: "home", icon: "home", href: "/", pages: [""] };
const ACCOUNT: Place = { name: "account", icon: "account", href: "/account", pages: ["account", "yield", "bonds", "dollars", "start", "buy", "deposit", "withdraw", "get", "give-back", "receipt", "free", "refused"] };
const ACTIVITY: Place = { name: "activity", icon: "activity", href: "/operations", pages: ["operations"] };
/** Who is here, and the way to everything the other places do not claim: the proof, the tools and the pages to read. */
const PROFILE: Place = { name: "profile", icon: "profile", href: "/profile", pages: [] };

/** The places there are. They are an account's: a visitor without one has only the first screen, so there are none. */
function usePlaces(): Place[] {
  return usePotosi().account === null ? [] : [ACCOUNT, ACTIVITY, PROFILE];
}

/** The place a page belongs to. The start belongs to none while there is an account, nor an account's page while there is none. */
function placeOf(pathname: string | null, places: readonly Place[]): Place | undefined {
  const [, first = "", second = ""] = (pathname ?? "/").split("/");
  // On the server the address always has its language.
  const page = isLocale(first) ? second : first;
  const owner = [HOME, ACCOUNT, ACTIVITY].find(({ pages }) => pages.includes(page)) ?? PROFILE;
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

/**
 * On a phone: a bar along the whole foot of the window, under the thumb. Its
 * ground is ink, the one no page nor card has, so it is never taken for a part
 * of them. The place in use has a line over it, a ground of its own and
 * heavier words. It comes last in the page, and a sheet covers it.
 */
export function PlaceBar() {
  const { copy } = useCopy();
  const places = usePlaces();
  if (places.length === 0) return null;
  return (
    <nav aria-label={copy.header.menu} data-testid="place-bar" className="fixed inset-x-0 bottom-0 z-20 h-(--bar) border-t border-edge bg-ink pb-[env(safe-area-inset-bottom)] text-paper lg:hidden">
      <ul className="mx-auto grid h-full max-w-[440px] auto-cols-fr grid-flow-col">
        {places.map((place) => (
          <li
            key={place.name}
            className="relative flex flex-col items-center justify-center gap-1.5 text-[12px] font-medium leading-none text-line before:absolute before:inset-x-0 before:top-0 before:h-[3px] has-aria-[current]:bg-ink-soft has-aria-[current]:font-semibold has-aria-[current]:text-paper has-aria-[current]:before:bg-paper [&>a]:outline-paper"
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
