"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MODE_NOTE, resolveMode } from "@/lib/potosi";
import { DemoClock } from "./demo-clock";
import { NETWORK_NOTE_ID, NetworkChip } from "./network-chip";
import { PasskeyBar } from "./passkey-bar";
import { ReadProblem } from "./read-problem";

export const NAV_GROUPS = [
  {
    title: "My money",
    items: [
      { href: "/vault", label: "Overview" },
      { href: "/demo", label: "Guided tour" },
    ],
  },
  {
    title: "Tools",
    items: [
      { href: "/price", label: "Price" },
      { href: "/agent", label: "Helper" },
      { href: "/pay", label: "Pay" },
      { href: "/sell", label: "Sell" },
      { href: "/redeem", label: "Swap for bonds" },
      { href: "/lend", label: "Lending" },
      { href: "/bridge", label: "From Ethereum" },
    ],
  },
  {
    title: "Proof",
    items: [
      { href: "/break-it", label: "Break It" },
      { href: "/evidence", label: "Evidence" },
      { href: "/usage", label: "Usage" },
    ],
  },
] as const;

/** The phone's tab bar. Every other screen is listed under "More". */
const TABS = [
  { href: "/vault", label: "Overview", icon: "M3 9.5 10 4l7 5.5V16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5Z" },
  { href: "/demo", label: "Tour", icon: "M4 5h2m3 0h7M4 10h2m3 0h7M4 15h2m3 0h7" },
  { href: "/break-it", label: "Break It", icon: "M10 3 4 5.5v4.2c0 3.6 2.5 6 6 7.3 3.5-1.3 6-3.7 6-7.3V5.5L10 3Z" },
] as const;

const MORE = NAV_GROUPS.flatMap((group) => [...group.items]).filter((item) => !TABS.some((tab) => tab.href === item.href));

function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <Link href="/" className="inline-flex min-h-11 items-center gap-2" aria-label="Potosí home">
      {/* The coin of the money map: the two pillars of the Spanish dollar. */}
      <svg viewBox="0 0 34 34" className="size-7" fill="none" aria-hidden="true">
        <circle cx="17" cy="17" r="15.5" className={dark ? "fill-mint" : "fill-greenback"} />
        <circle cx="17" cy="17" r="12" stroke="white" strokeOpacity="0.8" strokeWidth="1.2" strokeDasharray="1.2 1.7" />
        <path d="M11.5 11h4M11.5 23h4M13.5 11v12M18.5 11h4M18.5 23h4M20.5 11v12" stroke="white" strokeWidth="1.8" />
      </svg>
      <span className="display text-xl">Potosí</span>
    </Link>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

function Sidebar({ pathname }: { pathname: string }) {
  return (
    <aside className="fixed inset-y-0 on-dark left-0 z-30 hidden w-[232px] flex-col bg-sidebar text-white lg:flex">
      <div className="px-4 py-3">
        <Brand dark />
      </div>
      {/* The bottom padding is the room for the two chips. */}
      <nav aria-label="Screens" className="flex-1 overflow-y-auto pb-32">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="mt-4">
            <p className="px-4 pb-1 text-[13px] text-on-greenback">{group.title}</p>
            <ul>
              {group.items.map((item) => {
                const active = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-9 items-center border-l-4 px-3 text-[15px] ${
                        active ? "border-mint bg-greenback-light font-semibold" : "border-transparent hover:bg-greenback-light"
                      }`}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}

const TAB = "flex min-h-14 w-full flex-col items-center justify-center gap-0.5 border-t-[3px] text-xs font-semibold";
const tabTone = (active: boolean) => (active ? "border-mint text-accent" : "border-transparent text-muted");

function TabBar({ pathname }: { pathname: string }) {
  // Remembers where the sheet was opened, so that going elsewhere closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const bar = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenAt(null);
      more.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!bar.current?.contains(event.target as Node)) setOpenAt(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <nav ref={bar} aria-label="Screens" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
      {open ? (
        <ul id="more-screens" className="absolute inset-x-0 bottom-full rounded-t-form border-t-2 border-greenback bg-surface p-2">
          {MORE.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={pathname === item.href ? "page" : undefined}
                onClick={() => setOpenAt(null)}
                className={`flex min-h-11 items-center rounded-control px-3 text-base ${pathname === item.href ? "bg-mint-light font-semibold" : "hover:bg-silver-light"}`}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <ul className="grid grid-cols-4">
        {TABS.map((tab) => (
          <li key={tab.href}>
            <Link href={tab.href} aria-current={pathname === tab.href ? "page" : undefined} className={`${TAB} ${tabTone(pathname === tab.href)}`}>
              <Icon path={tab.icon} />
              {tab.label}
            </Link>
          </li>
        ))}
        <li>
          <button
            ref={more}
            type="button"
            aria-expanded={open}
            aria-controls="more-screens"
            data-testid="nav-advanced"
            onClick={() => setOpenAt(open ? null : pathname)}
            className={`${TAB} ${tabTone(open || MORE.some((item) => item.href === pathname))}`}
          >
            <Icon path="M4 10a1 1 0 1 0 2 0 1 1 0 1 0-2 0M9 10a1 1 0 1 0 2 0 1 1 0 1 0-2 0M14 10a1 1 0 1 0 2 0 1 1 0 1 0-2 0" />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}

function Footer({ className = "" }: { className?: string }) {
  return (
    <footer className={`border-t border-line px-4 py-3 text-center text-[13px] text-muted ${className}`}>
      Potosí is a hackathon project. <span id={NETWORK_NOTE_ID}>{MODE_NOTE[resolveMode()]}</span>
    </footer>
  );
}

const MAIN = "mx-auto w-full max-w-[1168px] flex-1 px-4 lg:px-6";

/** The landing page's simple header. */
function Landing({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex min-h-14 w-full max-w-[1168px] items-center gap-3 px-4 lg:px-6">
          <Brand />
          <nav aria-label="Screens" className="ml-auto hidden md:block">
            <ul className="flex gap-1">
              {[
                { href: "/vault", label: "Overview" },
                { href: "/demo", label: "Guided tour" },
                { href: "/break-it", label: "Break It" },
                { href: "/evidence", label: "Evidence" },
              ].map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="inline-flex min-h-10 items-center rounded-control px-3 text-[15px] hover:bg-silver-light">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <span className="flex">
              <NetworkChip />
            </span>
            <PasskeyBar />
          </div>
        </div>
      </header>
      <ReadProblem />
      <main className={`${MAIN} py-6 lg:py-8`}>{children}</main>
      <Footer />
    </>
  );
}

/**
 * The frame around every screen: a sidebar on a wide window, a top bar and a
 * tab bar on a phone. The landing page keeps a plain header instead.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/") return <Landing>{children}</Landing>;

  return (
    <>
      <Sidebar pathname={pathname} />
      <header className="on-dark sticky top-0 z-30 flex h-12 items-center bg-greenback px-4 text-white lg:hidden">
        <Brand dark />
      </header>
      {/* One pair of chips: in the top bar on a phone, at the foot of the sidebar on a wide window. */}
      <div className="on-dark fixed right-2 top-0 z-40 flex h-12 items-center gap-2 lg:bottom-0 lg:left-0 lg:right-auto lg:top-auto lg:h-auto lg:w-[231px] lg:flex-col lg:items-stretch lg:border-t lg:border-white/15 lg:bg-sidebar lg:p-3">
        <NetworkChip dark />
        <PasskeyBar up dark />
      </div>
      <div className="flex min-h-full flex-1 flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-[232px]">
        <DemoClock />
        <ReadProblem />
        <main className={`${MAIN} py-4 lg:py-7`}>{children}</main>
        <Footer />
      </div>
      <TabBar pathname={pathname} />
    </>
  );
}
