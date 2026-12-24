"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export const PRIMARY_SCREENS = [
  { href: "/demo", label: "Demo" },
  { href: "/break-it", label: "Break It" },
  { href: "/evidence", label: "Evidence" },
] as const;

export const ADVANCED_SCREENS = [
  { href: "/vault", label: "My vault" },
  { href: "/pay", label: "Pay" },
  { href: "/sell", label: "Sell" },
  { href: "/redeem", label: "Swap for bonds" },
  { href: "/price", label: "Price" },
  { href: "/agent", label: "Helper" },
] as const;

/** The guided story has its own Back link and nothing else to click. */
export const STORY_PATH = "/demo";

const ITEM = "inline-flex min-h-10 items-center rounded-md px-3 text-sm font-medium";

function Brand() {
  return (
    <>
      <span className="text-lg font-semibold tracking-tight">Potosí</span>
      <span className="numeric rounded border border-ink/30 px-1.5 text-[11px] font-semibold tracking-widest">PTSI</span>
    </>
  );
}

function AdvancedMenu({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLLIElement>(null);
  const active = ADVANCED_SCREENS.some((screen) => screen.href === pathname);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <li ref={container}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="advanced-menu"
        data-testid="nav-advanced"
        onClick={() => setOpen((value) => !value)}
        className={`${ITEM} gap-1 ${active ? "bg-ink text-paper" : "text-ink hover:bg-silver"}`}
      >
        Advanced
        <span aria-hidden="true" className="text-xs">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open ? (
        <ul
          id="advanced-menu"
          className="absolute left-0 top-full z-20 mt-1 w-44 rounded-md border border-line bg-surface p-1 shadow-lg sm:left-auto sm:right-0"
        >
          {ADVANCED_SCREENS.map((screen) => (
            <li key={screen.href}>
              <Link
                href={screen.href}
                aria-current={pathname === screen.href ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={`${ITEM} w-full ${pathname === screen.href ? "bg-silver font-semibold" : "hover:bg-silver"}`}
              >
                {screen.label}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const inStory = pathname === STORY_PATH;
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        {inStory ? (
          <p className="flex items-baseline gap-2">
            <Brand />
          </p>
        ) : (
          <Link href="/" className="flex items-baseline gap-2" aria-label="Potosí home">
            <Brand />
          </Link>
        )}
        {inStory ? null : (
          <nav aria-label="Screens" className="relative">
            <ul className="flex flex-wrap gap-1">
              {PRIMARY_SCREENS.map((screen) => {
                const active = pathname === screen.href;
                return (
                  <li key={screen.href}>
                    <Link
                      href={screen.href}
                      aria-current={active ? "page" : undefined}
                      className={`${ITEM} ${active ? "bg-ink text-paper" : "text-ink hover:bg-silver"}`}
                    >
                      {screen.label}
                    </Link>
                  </li>
                );
              })}
              <AdvancedMenu pathname={pathname} />
            </ul>
          </nav>
        )}
      </div>
    </header>
  );
}
