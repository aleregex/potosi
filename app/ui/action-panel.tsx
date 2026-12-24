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
  type Receipt,
} from "@/lib/potosi";
import { Button, INPUT, Notice, Row } from "./primitives";

export interface ActionPanelProps {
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
  /** Builds the operation from the amount typed. Return a string to block with that message. */
  build: (amount: bigint) => Operation | string;
  confirmLabel: string;
  /** Extra fields shown above the amount (for example the recipient of a payment). */
  children?: ReactNode;
  /** Sets the words beside the fields, for a form as wide as the page. */
  wide?: boolean;
  /** Extra line shown in the preview, such as "It is Sunday and this still works". */
  previewNote?: (effects: Effects) => ReactNode;
}

interface Problem {
  title: string;
  text: string;
}

type Step =
  | { name: "edit"; error: Problem | null }
  | { name: "review"; operation: Operation; effects: Effects }
  | { name: "done"; receipt: Receipt };

const blocked = (text: string): Problem => ({ title: "Rejected", text });

function problemFrom(error: unknown): Problem {
  if (!isPotosiError(error)) return blocked("Something went wrong. Nothing was changed.");
  if (error.errorName === "PasskeyCancelled") return { title: "Cancelled", text: error.message };
  if (error.errorName === "NetworkUnavailable") return { title: "No answer", text: error.message };
  if (error.errorName === "Unconfirmed") return { title: "Not confirmed yet", text: error.message };
  return blocked(error.message);
}

/**
 * The one flow every action follows: type an amount, see what is about to
 * happen, confirm, see the result. A rejection is one plain sentence.
 */
export function ActionPanel(props: ActionPanelProps) {
  const { id, title, description, unit, max, maxLabel, build, confirmLabel, children, wide, previewNote } = props;
  const { mode, simulate, submit, passkey } = usePotosi();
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
    const operation = build(amount);
    if (typeof operation === "string") {
      setStep({ name: "edit", error: blocked(operation) });
      return;
    }
    setBusy(true);
    try {
      setStep({ name: "review", operation, effects: await simulate(operation) });
    } catch (error) {
      setStep({ name: "edit", error: problemFrom(error) });
    } finally {
      setBusy(false);
    }
  }

  async function confirm(operation: Operation) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      setStep({ name: "done", receipt: await submit(operation) });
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
        <h3 className="display text-xl">{title}</h3>
        <p className="mt-1 max-w-prose text-sm text-muted">{description}</p>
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
            <label htmlFor={inputId} className="text-sm font-medium">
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
                className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-accent underline decoration-mint decoration-2 underline-offset-4 hover:decoration-accent lg:min-h-8"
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
          <p className="text-sm font-medium">This is what will happen:</p>
          <dl>
            {describeEffects(step.effects).map((line) => (
              <Row key={line.label} label={line.label} value={line.value} />
            ))}
          </dl>
          {previewNote ? <div className="text-sm">{previewNote(step.effects)}</div> : null}
          <p className="code break-all text-[13px] text-muted">{describeCall(step.operation)}</p>
          <div className="flex flex-wrap gap-2">
            <Button pending={busy} disabled={busy} onClick={() => void confirm(step.operation)} data-testid={`${id}-confirm`}>
              {busy && live ? "Sending…" : confirmLabel}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setStep({ name: "edit", error: null })}>
              Back
            </Button>
          </div>
          {busy && live ? (
            <p className="text-sm text-muted" role="status" data-testid={`${id}-pending`}>
              {passkey?.active ? "Confirm with your passkey when your device asks. " : ""}Sending the transaction to Stellar testnet and
              waiting until it is confirmed. This takes a few seconds.
            </p>
          ) : null}
        </div>
      ) : null}

      {step.name === "done" ? (
        <div className={`max-w-lg space-y-3 ${wide ? "mt-4 md:mt-0" : "mt-4"}`} data-testid={`${id}-result`}>
          <Notice tone="positive" title="Done">
            <dl className="mt-1">
              {describeEffects(step.receipt.effects).map((line) => (
                <Row key={line.label} label={line.label} value={line.value} />
              ))}
              <Row
                label={step.receipt.simulated ? "Simulated transaction" : "Transaction"}
                value={
                  step.receipt.explorerUrl ? (
                    <a className="code break-all underline" href={step.receipt.explorerUrl} target="_blank" rel="noreferrer">
                      {step.receipt.hash}
                    </a>
                  ) : (
                    <span className="code break-all">{step.receipt.hash}</span>
                  )
                }
              />
            </dl>
          </Notice>
          <Button variant="secondary" onClick={() => setStep({ name: "edit", error: null })} data-testid={`${id}-again`}>
            Do another
          </Button>
        </div>
      ) : null}
    </div>
  );
}
