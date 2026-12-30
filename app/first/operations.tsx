"use client";

import { useCopy } from "@/app/copy";
import { fill, type Copy, type Locale } from "@/lib/i18n";
import { SCALE, formatCount, formatMoney, formatWhen, type Activity } from "@/lib/potosi";

const NAMED = ["faucet", "buy", "deposit", "mint", "repay", "withdraw", "pay", "sell", "redeem"] as const;
type Named = (typeof NAMED)[number];
const IN_BONDS: readonly string[] = ["faucet", "buy", "deposit", "withdraw", "sell"];

/** The ones the receipt can show. */
export const WITH_RECEIPT = ["faucet", "buy", "deposit", "mint", "repay", "withdraw", "sell", "redeem"] as const;
export const hasReceipt = (kind: string): kind is (typeof WITH_RECEIPT)[number] => (WITH_RECEIPT as readonly string[]).includes(kind);

const isNamed = (kind: string): kind is Named => (NAMED as readonly string[]).includes(kind);

export function operationText({ kind }: Activity, words: Copy["operations"]): string {
  return isNamed(kind) ? words[kind] : words.other;
}

function operationAmount({ kind, amount }: Activity, words: Copy["operations"], locale: Locale): string | null {
  if (amount === null || !isNamed(kind)) return null;
  return IN_BONDS.includes(kind) ? fill(amount === SCALE ? words.bond : words.bonds, { count: formatCount(amount, locale) }) : formatMoney(amount, locale);
}

/** Operations with when they happened. A real one links to the transaction that made it. With `open`, those that have a receipt open it instead. */
export function Operations({ items, now, open }: { items: Activity[]; now: number; open?: (item: Activity, from: HTMLElement) => void }) {
  const { copy, locale } = useCopy();
  return (
    <ul className="flex flex-col gap-2 text-[14px]">
      {items.map((item) => {
        const text = operationText(item, copy.operations);
        if (open && hasReceipt(item.kind)) {
          return (
            <li key={item.id} data-testid="operation" data-hash={item.hash} data-kind={item.kind} className="border-b border-line last:border-b-0">
              <button type="button" aria-haspopup="dialog" onClick={(event) => open(item, event.currentTarget)} className="flex min-h-14 w-full items-center justify-between gap-3 text-left text-[15px] hover:bg-desk/60">
                <span>
                  {text}
                  <span className="block text-[13px] text-muted">{formatWhen(item.time, now, locale)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="numeric whitespace-nowrap text-right font-medium">{operationAmount(item, copy.operations, locale)}</span>
                  <span aria-hidden="true" className="text-muted">
                    ›
                  </span>
                </span>
              </button>
            </li>
          );
        }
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
