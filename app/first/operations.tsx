"use client";

import { useState } from "react";
import { useCopy } from "@/app/copy";
import { fill, type Copy, type Locale } from "@/lib/i18n";
import { Chevron, Glyph, Next, type IconName } from "@/app/ui/icons";
import { SCALE, formatCount, formatMoney, formatWhen, type Activity } from "@/lib/potosi";
import { Block } from "./parts";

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

const ICON: Record<Named, IconName> = { faucet: "bonds", buy: "buy", deposit: "deposit", mint: "get", repay: "giveBack", withdraw: "withdraw", pay: "sell", sell: "sell", redeem: "giveBack" };

/** How many are shown before the visitor asks for the rest. */
export const LAST = 5;

/** The last few operations, and all of them after one press. Each opens its receipt. */
export function LastOperations(props: { items: Activity[]; now: number; open: (item: Activity, from: HTMLElement) => void }) {
  const { copy } = useCopy();
  const [all, setAll] = useState(false);
  const t = copy.account.list;
  const { items } = props;
  return (
    <>
      <Operations {...props} items={all ? items : items.slice(0, LAST)} />
      {items.length <= LAST ? null : (
        <button type="button" aria-expanded={all} data-testid="operations-all" onClick={() => setAll(!all)} className="flex min-h-11 w-full items-center justify-center gap-2 border border-edge px-3 text-small font-medium hover:bg-desk">
          {all ? t.less : fill(t.all, { count: items.length })}
          <Chevron className={all ? "rotate-180" : ""} />
        </button>
      )}
    </>
  );
}

/** Rows of the same height, while they are read. */
export function OperationsLoading() {
  const { copy } = useCopy();
  return (
    <div data-testid="operations-loading" className="flex flex-col gap-4 py-2">
      <p role="status" className="sr-only">
        {copy.common.loading}
      </p>
      {[1, 2, 3].map((row) => (
        <div key={row} className="flex items-center gap-3">
          <Block className="size-9" />
          <Block className="h-4 flex-1" />
          <Block className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

/** Operations with when they happened. A real one links to the transaction that made it. With `open`, those that have a receipt open it instead. */
export function Operations({ items, now, open }: { items: Activity[]; now: number; open?: (item: Activity, from: HTMLElement) => void }) {
  const { copy, locale } = useCopy();
  return (
    <ul className={`flex flex-col text-small ${open ? "" : "gap-2"}`}>
      {items.map((item) => {
        const text = operationText(item, copy.operations);
        if (open && hasReceipt(item.kind)) {
          return (
            <li key={item.id} data-testid="operation" data-hash={item.hash} data-kind={item.kind} className="border-b border-line last:border-b-0">
              <button type="button" aria-haspopup="dialog" onClick={(event) => open(item, event.currentTarget)} className="flex min-h-14 w-full items-center gap-3 text-left text-body leading-[1.3] outline-offset-[-2px] hover:bg-desk">
                <span className="grid size-9 shrink-0 place-items-center border border-line">
                  <Glyph name={ICON[item.kind]} className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  {text}
                  <span className="block text-note text-muted">{formatWhen(item.time, now, locale)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="numeric whitespace-nowrap text-right font-medium">{operationAmount(item, copy.operations, locale)}</span>
                  <Next className="text-muted" />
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
              <span className="block text-note text-muted">{formatWhen(item.time, now, locale)}</span>
            </span>
            <span className="numeric text-right font-medium">{operationAmount(item, copy.operations, locale)}</span>
          </li>
        );
      })}
    </ul>
  );
}
