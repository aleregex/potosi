"use client";

import { useId, useLayoutEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { DECIMALS, SCALE, formatExact, percentOf, readAmount, shareOf, type AmountFault } from "@/lib/potosi";
import { formatTyped, useFigures } from "./figures";
import { SamePlace } from "./same-place";
import { ShareSlider, type Track } from "./share-slider";

/** What is in the field: what was typed, a share that was picked, or null while nobody touched it. All of it follows the account; a part stays the amount it was. */
type Typed = string | { percent: number; amount: bigint } | null;

export interface AmountInput {
  text: string;
  /** Zero while what is typed cannot be done. It is the amount on screen, which shows four decimals of one that was picked and not typed. */
  amount: bigint;
  /** Which whole percent of the most it is. */
  percent: number;
  /** Why it cannot be done. */
  fault: Exclude<AmountFault, "empty"> | "above" | "below" | null;
  type: (text: string) => void;
  /** Puts in a whole percent of the most there is. */
  share: (percent: number) => void;
}

/**
 * A typed amount, read by the page's language. Over `most`, or under `least`, it
 * is refused and not changed. It starts at `initial`, or empty, and every visit starts again:
 * Next.js keeps a visited screen with its state, and the amount of an operation
 * that is already done must not wait in the next one's field.
 */
export function useAmount(initial: bigint | null, most: bigint, least = 0n): AmountInput {
  const { locale } = useCopy();
  const [typed, setTyped] = useState<Typed>(null);
  useLayoutEffect(() => () => setTyped(null), []);

  const picked = typeof typed === "object" ? typed : null;
  const set = typed === null ? initial : picked === null ? null : picked.percent === 100 ? most : picked.amount;
  const text = typeof typed === "string" ? typed : set === null || set === 0n ? "" : formatTyped(set, locale);
  const read = set === null ? readAmount(text, locale) : { amount: set };
  const fault = "amount" in read ? (read.amount > most ? "above" : read.amount > 0n && read.amount < least ? "below" : null) : read.fault === "empty" ? null : read.fault;
  const amount = "amount" in read && fault === null ? read.amount : 0n;
  return {
    text,
    amount,
    percent: fault === "above" ? 100 : (picked?.percent ?? percentOf(amount, most)),
    fault,
    type: setTyped,
    share: (percent) => setTyped({ percent, amount: shareOf(most, percent) }),
  };
}

interface Field {
  id: string;
  label: string;
  unit: "dollars" | "bonds" | "usdc";
  input: AmountInput;
  hint: string;
  above: string;
  /** Only where there is a least amount. */
  below?: string;
  /** Nothing can be done yet: the field is there to be seen. */
  off?: boolean;
  /** The label is on screen too, where the form asks for more than an amount. */
  labelled?: boolean;
  track?: Track;
}

/** Smaller figures for a longer amount: 9.999.999,9999 is whole on a phone, beside its unit and the button. */
const sizeOf = ({ length }: string) => (length <= 9 ? "text-[28px]" : length <= 12 ? "text-[22px]" : "text-[17px]");

/** The field with its unit and the control that fills it with the most there is, how much that is or what is wrong, and the same as a bar to drag. */
export function AmountField({ id, label, unit, input, hint, above, below = "", off = false, labelled = false, track }: Field) {
  const { copy, locale } = useCopy();
  const { typed } = useFigures();
  const said = useId();
  const t = copy.amount;
  const { fault } = input;
  const problem =
    fault === null
      ? null
      : {
          above,
          below,
          notANumber: t.notANumber,
          tooManyDecimals: fill(t.tooManyDecimals, { count: DECIMALS }),
          marks: fill(t.marks, { example: formatExact((12_345n * SCALE) / 10n, locale) }),
        }[fault];
  const edge = problem !== null ? "border-danger" : off ? "border-line" : "border-ink";
  const size = sizeOf(input.text);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={labelled ? "text-small font-medium" : "sr-only"}>
        {label}
      </label>
      <div className={`flex min-h-[64px] items-center gap-2 border bg-field pl-3.5 pr-2 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ink ${edge}`}>
        {unit === "dollars" ? (
          <span aria-hidden="true" className={`numeric font-medium text-muted ${size}`}>
            $
          </span>
        ) : null}
        <input
          id={id}
          data-testid={id}
          inputMode="decimal"
          autoComplete="off"
          disabled={off}
          placeholder={formatExact(0n, locale)}
          value={input.text}
          aria-describedby={off ? undefined : said}
          aria-invalid={problem === null ? undefined : true}
          onChange={(event) => input.type(event.target.value)}
          onFocus={(event) => event.target.select()}
          className={`numeric h-[60px] w-0 min-w-0 flex-1 border-0 bg-transparent font-medium leading-[1.1] !outline-none placeholder:text-muted/60 ${size}`}
        />
        {unit !== "dollars" ? (
          <span aria-hidden="true" className="text-body text-muted">
            {t[unit]}
          </span>
        ) : null}
        <button type="button" data-testid={`${id}-max`} disabled={off} onClick={() => input.share(100)} className="min-h-11 shrink-0 border border-edge px-3 text-small font-medium hover:bg-desk disabled:border-line disabled:text-muted">
          {t.max}
        </button>
      </div>
      {off ? null : (
        <SamePlace texts={[hint, above]} className="text-small leading-[1.4]">
          <p id={said} aria-live="polite" className={problem === null ? "text-muted" : "text-danger"} data-testid={problem === null ? `${id}-hint` : `${id}-problem`}>
            {problem ?? hint}
          </p>
        </SamePlace>
      )}
      <ShareSlider id={id} label={label} input={input} said={typed[unit](input.amount)} disabled={off} track={track} />
    </div>
  );
}
