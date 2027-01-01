"use client";

import { useCopy } from "@/app/copy";
import { fill, type Copy, type Locale } from "@/lib/i18n";
import { Glyph, Next, type IconName } from "@/app/ui/icons";
import { SCALE, addressEnds, formatCount, formatMoney, formatWhen, type Activity } from "@/lib/potosi";
import { Block } from "./parts";
import { useMemoOf } from "./use-send";

const NAMED = ["faucet", "buy", "deposit", "mint", "repay", "withdraw", "pay", "send", "receive", "sell", "redeem", "sell_usdc", "to_usdc", "to_ptsi"] as const;
type Named = (typeof NAMED)[number];
const IN_BONDS: readonly string[] = ["faucet", "buy", "deposit", "withdraw", "sell", "sell_usdc"];

/** The ones the receipt can show. */
export const WITH_RECEIPT = ["faucet", "buy", "deposit", "mint", "pay", "send", "receive", "repay", "withdraw", "sell", "redeem", "sell_usdc", "to_usdc", "to_ptsi"] as const;
export const hasReceipt = (kind: string): kind is (typeof WITH_RECEIPT)[number] => (WITH_RECEIPT as readonly string[]).includes(kind);

const isNamed = (kind: string): kind is Named => (NAMED as readonly string[]).includes(kind);

export function operationText({ kind }: Activity, words: Copy["operations"]): string {
  return isNamed(kind) ? words[kind] : words.other;
}

function operationAmount({ kind, amount }: Activity, words: Copy["operations"], locale: Locale): string | null {
  if (amount === null || !isNamed(kind)) return null;
  return IN_BONDS.includes(kind) ? fill(amount === SCALE ? words.bond : words.bonds, { count: formatCount(amount, locale) }) : formatMoney(amount, locale);
}

const ICON: Record<Named, IconName> = { faucet: "bonds", buy: "buy", deposit: "deposit", mint: "get", repay: "giveBack", withdraw: "withdraw", pay: "send", send: "send", receive: "receive", sell: "sell", redeem: "giveBack", sell_usdc: "sell", to_usdc: "dollars", to_ptsi: "dollars" };

/** Who the dollars went to, or came from. null for what has nobody else in it. */
function withWhom({ kind, party }: Activity, words: Copy["operations"]): string | null {
  return party === undefined ? null : fill(kind === "receive" ? words.fromWhom : words.toWhom, { address: addressEnds(party) });
}

/** The visitor's own day, which is also the one their clock shows beside each operation. */
const dayOf = (time: number) => new Date(time * 1000).toDateString();

function byDay(items: readonly Activity[]): Array<{ day: string; items: Activity[] }> {
  const days: Array<{ day: string; items: Activity[] }> = [];
  for (const item of items) {
    const day = dayOf(item.time);
    const last = days.at(-1);
    if (last?.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}

const clock = (locale: Locale) => (time: number) => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(time * 1000);

/** Operations, newest first, a list for each day. A press on one opens its receipt. */
export function OperationDays({ items, now, open }: { items: Activity[]; now: number; open: (item: Activity, from: HTMLElement) => void }) {
  const { copy, locale } = useCopy();
  const t = copy.movements;
  const nameOf = (time: number) => {
    const day = dayOf(time);
    if (day === dayOf(now)) return t.today;
    if (day === dayOf(now - 86_400)) return t.yesterday;
    return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(time * 1000);
  };
  return byDay(items).map((one) => (
    <section key={one.day} data-testid="operations-day" className="flex min-w-0 flex-col gap-1">
      <h3 className="text-note font-medium text-muted first-letter:uppercase">{nameOf(one.items[0].time)}</h3>
      <Operations items={one.items} now={now} at={clock(locale)} open={open} />
    </section>
  ));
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

/** Operations with when they happened. A real one links to the transaction that made it. With `open`, those that have a receipt open it instead. `at` writes when it was. */
export function Operations({ items, now, open, at }: { items: Activity[]; now: number; at?: (time: number) => string; open?: (item: Activity, from: HTMLElement) => void }) {
  const { copy, locale } = useCopy();
  const memoOf = useMemoOf();
  const when = at ?? ((time: number) => formatWhen(time, now, locale));
  return (
    <ul className={`flex flex-col text-small ${open ? "" : "gap-2"}`}>
      {items.map((item) => {
        const text = operationText(item, copy.operations);
        const whom = withWhom(item, copy.operations);
        const memo = memoOf(item);
        const written =
          memo === null ? null : (
            <span data-testid="operation-memo" className="block break-words text-note text-muted">
              {memo}
            </span>
          );
        if (open && hasReceipt(item.kind)) {
          return (
            <li key={item.id} data-testid="operation" data-hash={item.hash} data-kind={item.kind} className="border-b border-line last:border-b-0">
              <button type="button" aria-haspopup="dialog" onClick={(event) => open(item, event.currentTarget)} className="flex min-h-14 w-full items-center gap-3 py-2 text-left text-body leading-[1.3] outline-offset-[-2px] hover:bg-desk">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-desk text-muted">
                  <Glyph name={ICON[item.kind]} className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block">{text}</span>
                  {written}
                  <span className="flex flex-wrap items-center gap-x-1.5 text-note text-muted">
                    {/* The network only keeps the ones that went through. */}
                    <Glyph name="check" className="size-3.5 text-positive" />
                    <span className="sr-only">{copy.movements.done}.</span>
                    {when(item.time)}
                    {whom === null ? null : (
                      <span data-testid="operation-party" title={item.party}>
                        · {whom}
                      </span>
                    )}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="numeric whitespace-nowrap text-right text-small font-medium">{operationAmount(item, copy.operations, locale)}</span>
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
              {written}
              <span className="block text-note text-muted">
                {when(item.time)}
                {whom === null ? null : ` · ${whom}`}
              </span>
            </span>
            <span className="numeric text-right font-medium">{operationAmount(item, copy.operations, locale)}</span>
          </li>
        );
      })}
    </ul>
  );
}
