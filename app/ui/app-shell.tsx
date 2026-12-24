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
    ],
  },
  {
    title: "Proof",
    items: [
      { href: "/break-it", label: "Break It" },
      { href: "/evidence", label: "Evidence" },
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

function Brand() {
  return (
    <Link href="/" className="inline-flex min-h-11 items-center gap-2" aria-label="Potosí home">
      <span className="text-lg font-semibold tracking-tight">Potosí</span>
      <span className="numeric rounded border border-ink/30 px-1.5 text-[11px] font-semibold tracking-widest">PTSI</span>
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
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col border-r border-line bg-sidebar lg:flex">
      <div className="px-4 py-2">
        <Brand />
      </div>
      {/* The bottom padding is the room for the two chips. */}
      <nav aria-label="Screens" className="flex-1 overflow-y-auto pb-32">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="mt-3">
            <p className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-widest text-muted">{group.title}</p>
            <ul>
              {group.items.map((item) => {
                const active = pathname === item.href;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-9 items-center border-l-[3px] px-[13px] text-sm ${
                        active ? "border-accent bg-surface font-semibold" : "border-transparent font-medium hover:bg-surface/60"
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

const TAB = "flex min-h-14 w-full flex-col items-center justify-center gap-0.5 border-t-2 text-[11px] font-semibold";
const tabTone = (active: boolean) => (active ? "border-accent text-accent" : "border-transparent text-muted");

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
        <ul id="more-screens" className="absolute inset-x-0 bottom-full rounded-t-[12px] border-t border-line bg-surface p-2 shadow-float">
          {MORE.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={pathname === item.href ? "page" : undefined}
                onClick={() => setOpenAt(null)}
                className={`flex min-h-11 items-center rounded-lg px-3 text-[15px] ${pathname === item.href ? "bg-silver font-semibold" : "font-medium hover:bg-silver"}`}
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
    <footer className={`border-t border-line px-4 py-3 text-center text-xs text-muted ${className}`}>
      Potosí is a hackathon project. <span id={NETWORK_NOTE_ID}>{MODE_NOTE[resolveMode()]}</span>
    </footer>
  );
}

const MAIN = "mx-auto w-full max-w-[1168px] flex-1 px-4 lg:px-6";

/** The landing page's simple header. */
function Landing({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-line bg-surface">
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
                  <Link href={item.href} className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium hover:bg-silver">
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
      <header className="sticky top-0 z-30 flex h-12 items-center border-b border-line bg-surface px-4 lg:hidden">
        <Brand />
      </header>
      {/* One pair of chips: in the top bar on a phone, at the foot of the sidebar on a wide window. */}
      <div className="fixed right-2 top-0 z-40 flex h-12 items-center gap-2 lg:bottom-0 lg:left-0 lg:right-auto lg:top-auto lg:h-auto lg:w-[231px] lg:flex-col lg:items-stretch lg:border-t lg:border-line lg:bg-sidebar lg:p-3">
        <NetworkChip />
        <PasskeyBar up />
      </div>
      <div className="flex min-h-full flex-1 flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-[232px]">
        <DemoClock />
        <ReadProblem />
        <main className={`${MAIN} py-4 lg:py-6`}>{children}</main>
        <Footer />
      </div>
      <TabBar pathname={pathname} />
    </>
  );
}
