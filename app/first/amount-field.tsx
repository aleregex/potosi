"use client";

import { useId, useLayoutEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { DECIMALS, SCALE, formatExact, readAmount, type AmountFault } from "@/lib/potosi";

/** What is in the field: what was typed, or the most there is, which follows the account. null while nobody touched it. */
type Typed = string | { most: true } | null;

export interface AmountInput {
  text: string;
  /** Zero while what is typed cannot be done. It is never another amount than the one on screen. */
  amount: bigint;
  /** Why it cannot be done. */
  fault: Exclude<AmountFault, "empty"> | "above" | null;
  type: (text: string) => void;
  choose: (amount: bigint) => void;
  chooseMost: () => void;
}

/**
 * A typed amount, read by the page's language. Over `most` it is refused, not
 * lowered. It starts at `initial`, or empty, and every visit starts again:
 * Next.js keeps a visited screen with its state, and the amount of an operation
 * that is already done must not wait in the next one's field.
 */
export function useAmount(initial: bigint | null, most: bigint): AmountInput {
  const { locale } = useCopy();
  const [typed, setTyped] = useState<Typed>(null);
  useLayoutEffect(() => () => setTyped(null), []);

  const set = typed === null ? initial : typeof typed === "string" ? null : most;
  const text = typeof typed === "string" ? typed : set === null ? "" : formatExact(set, locale);
  const read = set === null ? readAmount(text, locale) : { amount: set };
  const fault = "amount" in read ? (read.amount > most ? "above" : null) : read.fault === "empty" ? null : read.fault;
  return {
    text,
    amount: "amount" in read && fault === null ? read.amount : 0n,
    fault,
    type: setTyped,
    choose: (amount) => setTyped(formatExact(amount, locale)),
    chooseMost: () => setTyped({ most: true }),
  };
}

/** The field with its unit, the control that fills it with the most there is, and under them how much that is or what is wrong. */
export function AmountField({ id, label, unit, input, hint, above }: { id: string; label: string; unit: "dollars" | "bonds" | "usdc"; input: AmountInput; hint: string; above: string }) {
  const { copy, locale } = useCopy();
  const said = useId();
  const t = copy.amount;
  const { fault } = input;
  const problem =
    fault === null
      ? null
      : {
          above,
          notANumber: t.notANumber,
          tooManyDecimals: fill(t.tooManyDecimals, { count: DECIMALS }),
          marks: fill(t.marks, { example: formatExact((12_345n * SCALE) / 10n, locale) }),
        }[fault];
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[14px] text-muted">
        {label}
      </label>
      <div className={`flex min-h-[64px] items-center gap-2 rounded-control border bg-field pl-3.5 pr-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${problem === null ? "border-ink" : "border-danger"}`}>
        {unit === "dollars" ? (
          <span aria-hidden="true" className="numeric text-[28px] font-medium text-muted">
            $
          </span>
        ) : null}
        <input
          id={id}
          data-testid={id}
          inputMode="decimal"
          autoComplete="off"
          value={input.text}
          aria-describedby={said}
          aria-invalid={problem === null ? undefined : true}
          onChange={(event) => input.type(event.target.value)}
          onFocus={(event) => event.target.select()}
          className="numeric w-0 min-w-0 flex-1 border-0 bg-transparent text-[28px] font-medium leading-[1.1] !outline-none"
        />
        {unit !== "dollars" ? (
          <span aria-hidden="true" className="text-[15px] text-muted">
            {t[unit]}
          </span>
        ) : null}
        <button type="button" data-testid={`${id}-max`} onClick={input.chooseMost} className="min-h-11 shrink-0 rounded-control px-2.5 text-[15px] font-medium underline underline-offset-4 hover:bg-desk">
          {t.max}
        </button>
      </div>
      <p id={said} aria-live="polite" className={`text-[14px] leading-[1.4] ${problem === null ? "text-muted" : "text-danger"}`} data-testid={problem === null ? `${id}-hint` : `${id}-problem`}>
        {problem ?? hint}
      </p>
    </div>
  );
}
