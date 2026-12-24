"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const SCREENS = [
  { href: "/vault", label: "My vault" },
  { href: "/pay", label: "Pay" },
  { href: "/sell", label: "Sell" },
  { href: "/redeem", label: "Redeem" },
  { href: "/price", label: "Price" },
  { href: "/break-it", label: "Break It" },
  { href: "/evidence", label: "Evidence" },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <Link href="/" className="flex items-baseline gap-2" aria-label="Potosí home">
          <span className="text-lg font-semibold tracking-tight">Potosí</span>
          <span className="numeric rounded border border-ink/30 px-1.5 text-[11px] font-semibold tracking-widest">PTSI</span>
        </Link>
        <nav aria-label="Screens" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <ul className="flex gap-1 whitespace-nowrap">
            {SCREENS.map((screen) => {
              const active = pathname === screen.href;
              return (
                <li key={screen.href}>
                  <Link
                    href={screen.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex min-h-10 items-center rounded-md px-3 text-sm font-medium ${
                      active ? "bg-ink text-paper" : "text-ink hover:bg-silver"
                    }`}
                  >
                    {screen.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </header>
  );
}
