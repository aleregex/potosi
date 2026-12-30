"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { usePotosi } from "@/app/potosi-provider";
import {
  describeCall,
  describeEffects,
  formatAmount,
  isPotosiError,
  parseAmount,
  toInputValue,
  type Effects,
  type Operation,
} from "@/lib/potosi";
import { Button, INPUT, Notice, Row } from "./primitives";

interface FormProps {
  /** Short id used in test ids: "deposit", "mint", "pay"... */
  id: string;
  title: string;
  /** One sentence saying what the action does. */
  description: string;
  /** Symbol of what is typed into the amount field. */
  unit: string;
  /** Largest sensible amount; shown as a "Max" shortcut. */
  max?: bigint;
  maxLabel?: string;
  confirmLabel: string;
  /** Extra fields shown above the amount (for example the recipient of a payment). */
  children?: ReactNode;
  /** Sets the words beside the fields, for a form as wide as the page. */
  wide?: boolean;
}

export interface ActionPanelProps extends FormProps {
  /** Builds the operation from the amount typed. Return a string to block with that message. */
  build: (amount: bigint) => Operation | string;
  /** Extra line shown in the preview, such as "It is Sunday and this still works". */
  previewNote?: (effects: Effects) => ReactNode;
}

interface Line {
  label: string;
  value: string;
}

/** A transaction that was applied, as the form shows it. */
export interface Done {
  lines: Line[];
  hash: string;
  simulated: boolean;
  explorerUrl: string | null;
}

/** What is about to happen, and the way to make it happen. */
export interface Review {
  lines: Line[];
  note?: ReactNode;
  /** The contract call, as text. */
  call: string;
  send: () => Promise<Done>;
}

interface Problem {
  title: string;
  text: string;
}

type Step =
  | { name: "edit"; error: Problem | null }
  | { name: "review"; review: Review }
  | { name: "done"; done: Done };

const blocked = (text: string): Problem => ({ title: "Rejected", text });

function problemFrom(error: unknown): Problem {
  if (!isPotosiError(error)) return blocked("Something went wrong. Nothing was changed.");
  if (error.errorName === "PasskeyCancelled") return { title: "Cancelled", text: error.message };
  if (error.errorName === "NetworkUnavailable") return { title: "No answer", text: error.message };
  if (error.errorName === "Unconfirmed") return { title: "Not confirmed yet", text: error.message };
  return blocked(error.message);
}

/** The result of an applied transaction, with its hash and, when it is real, the link to it. */
export function DoneNotice({ done }: { done: Done }) {
  return (
    <Notice tone="positive" title="Done">
      <dl className="mt-1">
        {done.lines.map((line) => (
          <Row key={line.label} label={line.label} value={line.value} />
        ))}
        <Row
          label={done.simulated ? "Simulated transaction" : "Transaction"}
          value={
            done.explorerUrl ? (
              <a className="code break-all underline" href={done.explorerUrl} target="_blank" rel="noreferrer">
                {done.hash}
              </a>
            ) : (
              <span className="code break-all">{done.hash}</span>
            )
          }
        />
      </dl>
    </Notice>
  );
}

/**
 * The one flow every action follows: type an amount, see what is about to
 * happen, confirm, see the result. A rejection is one plain sentence.
 * `prepare` returns a string to block with that message.
 */
export function ActionForm({ prepare, ...props }: FormProps & { prepare: (amount: bigint) => Promise<Review | string> }) {
  const { id, title, description, unit, max, maxLabel, confirmLabel, children, wide } = props;
  const { mode, passkey, pollar } = usePotosi();
  const inputId = useId();
  const [text, setText] = useState("");
  const [step, setStep] = useState<Step>({ name: "edit", error: null });
  const [busy, setBusy] = useState(false);
  // State changes on the next render; this stops a second click before it.
  const sending = useRef(false);

  const live = mode !== "mock";

  async function review() {
    const amount = parseAmount(text);
    if (amount === null) {
      setStep({ name: "edit", error: blocked("Enter an amount as a number with up to 7 decimals.") });
      return;
    }
    setBusy(true);
    try {
      const prepared = await prepare(amount);
      setStep(typeof prepared === "string" ? { name: "edit", error: blocked(prepared) } : { name: "review", review: prepared });
    } catch (error) {
      setStep({ name: "edit", error: problemFrom(error) });
    } finally {
      setBusy(false);
    }
  }

  async function confirm({ send }: Review) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      setStep({ name: "done", done: await send() });
      setText("");
    } catch (error) {
      setStep({ name: "edit", error: problemFrom(error) });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <div data-testid={`${id}-panel`} className={wide ? "gap-x-10 md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : ""}>
      <div>
        <h3 className="display text-head">{title}</h3>
        <p className="mt-1 max-w-prose text-small text-muted">{description}</p>
      </div>

      {step.name === "edit" ? (
        <form
          className={`max-w-md space-y-3 ${wide ? "mt-4 md:mt-0" : "mt-4"}`}
          onSubmit={(event) => {
            event.preventDefault();
            void review();
          }}
        >
          {children}
          <div>
            <label htmlFor={inputId} className="text-small font-medium">
              Amount ({unit})
            </label>
            <input
              id={inputId}
              data-testid={`${id}-amount`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                if (step.error !== null) setStep({ name: "edit", error: null });
              }}
              className={`numeric mt-1 ${INPUT}`}
            />
            {max !== undefined ? (
              <button
                type="button"
                data-testid={`${id}-max`}
                className="mt-1 inline-flex min-h-11 items-center text-small font-semibold text-accent underline decoration-muted decoration-2 underline-offset-4 hover:decoration-accent lg:min-h-8"
                onClick={() => setText(toInputValue(max))}
              >
                {maxLabel ?? "Max"}:&nbsp;<span className="numeric">{formatAmount(max)}</span>
              </button>
            ) : null}
          </div>
          {step.error !== null ? (
            <Notice tone="danger" title={step.error.title} testId={`${id}-rejection`}>
              {step.error.text}
            </Notice>
          ) : null}
          <Button type="submit" pending={busy} disabled={busy || text.trim() === ""} data-testid={`${id}-review`}>
            {busy && live ? "Checking…" : "Review"}
          </Button>
        </form>
      ) : null}

      {step.name === "review" ? (
        <div className={`max-w-lg space-y-3 ${wide ? "mt-4 md:mt-0" : "mt-4"}`} data-testid={`${id}-preview`}>
          <p className="text-small font-medium">This is what will happen:</p>
          <dl>
            {step.review.lines.map((line) => (
              <Row key={line.label} label={line.label} value={line.value} />
            ))}
          </dl>
          {step.review.note ? <div className="text-small">{step.review.note}</div> : null}
          <p className="code break-all text-note text-muted">{step.review.call}</p>
          <div className="flex flex-wrap gap-2">
            <Button pending={busy} disabled={busy} onClick={() => void confirm(step.review)} data-testid={`${id}-confirm`}>
              {busy && live ? "Sending…" : confirmLabel}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setStep({ name: "edit", error: null })}>
              Back
            </Button>
          </div>
          {busy && live ? (
            <p className="text-small text-muted" role="status" data-testid={`${id}-pending`}>
              {passkey?.active || pollar?.active === "passkey" ? "Confirm with your passkey when your device asks. " : ""}Sending the transaction to Stellar testnet and
              waiting until it is confirmed. This takes a few seconds.
            </p>
          ) : null}
        </div>
      ) : null}

      {step.name === "done" ? (
        <div className={`max-w-lg space-y-3 ${wide ? "mt-4 md:mt-0" : "mt-4"}`} data-testid={`${id}-result`}>
          <DoneNotice done={step.done} />
          <Button variant="secondary" onClick={() => setStep({ name: "edit", error: null })} data-testid={`${id}-again`}>
            Do another
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** The form of one vault operation: it is run as a dry run first, then sent. */
export function ActionPanel({ build, previewNote, ...props }: ActionPanelProps) {
  const { simulate, submit } = usePotosi();

  async function prepare(amount: bigint): Promise<Review | string> {
    const operation = build(amount);
    if (typeof operation === "string") return operation;
    const effects = await simulate(operation);
    return {
      lines: describeEffects(effects),
      note: previewNote?.(effects),
      call: describeCall(operation),
      send: async () => {
        const receipt = await submit(operation);
        return {
          lines: describeEffects(receipt.effects),
          hash: receipt.hash,
          simulated: receipt.simulated,
          explorerUrl: receipt.explorerUrl,
        };
      },
    };
  }

  return <ActionForm {...props} prepare={prepare} />;
}
