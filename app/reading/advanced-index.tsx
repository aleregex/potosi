"use client";

import Link from "next/link";
import { useCopy } from "@/app/copy";
import type { Copy } from "@/lib/i18n";

type Item = keyof Copy["advanced"]["items"];

/** Every page outside the main path. Their names are the pages' own titles, which are in English. */
export const ADVANCED: Array<{ group: keyof Copy["advanced"]["groups"]; pages: Array<{ href: string; name: string; item: Item }> }> = [
  {
    group: "tools",
    pages: [
      { href: "/vault", name: "Overview", item: "vault" },
      { href: "/price", name: "Price", item: "price" },
      { href: "/agent", name: "Helper", item: "agent" },
      { href: "/pay", name: "Pay", item: "pay" },
      { href: "/sell", name: "Sell", item: "sell" },
      { href: "/redeem", name: "Swap for bonds", item: "redeem" },
      { href: "/lend", name: "Lending", item: "lend" },
      { href: "/bridge", name: "From Ethereum", item: "bridge" },
    ],
  },
  {
    group: "proof",
    pages: [
      { href: "/break-it", name: "Break It", item: "breakIt" },
      { href: "/evidence", name: "Evidence", item: "evidence" },
      { href: "/usage", name: "Usage", item: "usage" },
      { href: "/accounts", name: "Accounts", item: "accounts" },
    ],
  },
  {
    group: "reading",
    pages: [
      { href: "/how-it-works", name: "How it works", item: "howItWorks" },
      { href: "/demo", name: "Guided tour", item: "demo" },
    ],
  },
];

export function AdvancedIndex() {
  const { copy } = useCopy();
  const t = copy.advanced;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-serif text-[28px] font-semibold leading-[1.15]">{t.title}</h1>
      <p className="text-[15px] leading-[1.45] text-muted">
        {t.lead} <span data-testid="advanced-language">{t.language}</span>
      </p>
      <nav aria-label={t.title} data-testid="advanced-index" className="flex flex-col gap-4">
        {ADVANCED.map(({ group, pages }) => (
          <section key={group} className="rounded-form border border-ink bg-surface px-4 pt-3.5">
            <h2 className="caps">{t.groups[group]}</h2>
            <ul>
              {pages.map(({ href, name, item }) => (
                <li key={href} className="border-b border-line py-2.5 last:border-b-0">
                  <Link href={href} lang="en" className="inline-flex min-h-8 items-center text-[15px] font-medium underline underline-offset-4 hover:text-positive">
                    {name}
                  </Link>
                  <p className="text-[13px] leading-[1.4] text-muted">{t.items[item]}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
    </div>
  );
}
