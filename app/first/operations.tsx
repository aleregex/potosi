"use client";

import { useCopy } from "@/app/copy";
import { fill, type Copy, type Locale } from "@/lib/i18n";
import { SCALE, formatCount, formatMoney, formatWhen, type Activity } from "@/lib/potosi";

const NAMED = ["faucet", "buy", "deposit", "mint", "repay", "withdraw", "pay", "sell", "redeem"] as const;
type Named = (typeof NAMED)[number];
const IN_BONDS: readonly string[] = ["faucet", "buy", "deposit", "withdraw", "sell"];

const isNamed = (kind: string): kind is Named => (NAMED as readonly string[]).includes(kind);

export function operationText({ kind }: Activity, words: Copy["operations"]): string {
  return isNamed(kind) ? words[kind] : words.other;
}

function operationAmount({ kind, amount }: Activity, words: Copy["operations"], locale: Locale): string | null {
  if (amount === null || !isNamed(kind)) return null;
  return IN_BONDS.includes(kind) ? fill(amount === SCALE ? words.bond : words.bonds, { count: formatCount(amount, locale) }) : formatMoney(amount, locale);
}

/** Operations with when they happened. A real one links to the transaction that made it. */
export function Operations({ items, now }: { items: Activity[]; now: number }) {
  const { copy, locale } = useCopy();
  return (
    <ul className="flex flex-col gap-2 text-[14px]">
      {items.map((item) => {
        const text = operationText(item, copy.operations);
        return (
          <li key={item.id} data-testid="operation" data-hash={item.hash} data-kind={item.kind} className="flex items-baseline justify-between gap-3">
            <span>
              {item.explorerUrl === null ? (
                text
              ) : (
                <a href={item.explorerUrl} target="_blank" rel="noreferrer" className="hover:text-positive">
                  {text} <span aria-hidden="true">↗</span>
                </a>
              )}
              <span className="block text-[12px] text-muted">{formatWhen(item.time, now, locale)}</span>
            </span>
            <span className="numeric text-right font-medium">{operationAmount(item, copy.operations, locale)}</span>
          </li>
        );
      })}
    </ul>
  );
}
