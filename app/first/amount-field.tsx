"use client";

import { useState } from "react";
import { formatMoney, parseMoney, type Locale } from "@/lib/potosi";

/** What was typed, and the amount it stands for. Never more than `most`. */
export interface TypedAmount {
  text: string;
  amount: bigint;
}

/** Keeps a typed amount in the visitor's language and under a limit. `format` writes it: as money, or as a count of bonds. */
export function useAmount(initial: bigint, most: bigint, locale: Locale, format: (value: bigint, locale: Locale) => string = formatMoney) {
  const [typed, setTyped] = useState<string | null>(null);
  const read = typed === null ? initial : (parseMoney(typed) ?? 0n);
  const amount = read > most ? most : read;
  return {
    amount,
    // Over the limit the field shows the limit, so it never says more than will be asked for.
    text: typed === null || read > most ? format(amount, locale) : typed,
    type: (text: string) => setTyped(text),
    choose: (value: bigint) => setTyped(format(value, locale)),
  };
}

export function AmountField({ id, label, text, onType, describedBy }: { id: string; label: string; text: string; onType: (text: string) => void; describedBy: string }) {
  return (
    <>
      <label htmlFor={id} className="caps">
        {label}
      </label>
      <input
        id={id}
        data-testid={id}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-describedby={describedBy}
        onChange={(event) => onType(event.target.value)}
        onFocus={(event) => event.target.select()}
        className="numeric -mx-1 w-full border-0 bg-transparent px-1 text-[32px] font-medium leading-[1.1]"
      />
    </>
  );
}
