"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import type { MarkName } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { isPotosiError } from "@/lib/potosi";
import { BUTTON, BUTTON_SHAPE, failureText } from "./button-look";
import { Outcome, SheetHead, Shell } from "./shell";
import { StatusLine } from "./status-line";

/** After this long the wait says that it is still at it. */
export const STILL_WORKING_MS = 15_000;

/** The operations that one press can send. */
export type StepName = "buy" | "deposit" | "withdraw" | "sell" | "mint" | "network" | "name" | "allow" | "revoke" | "takeBack" | "allowAsset" | "swap";

/** What a press does, in the words of its screen of progress. */
export interface Doing {
  /** In one line, short enough for the title. */
  title: string;
  /** What is sent, one after the other. */
  steps: readonly StepName[];
  /** How many times it has to be signed, when that is not once for each step. */
  signatures?: number;
}

/** How an operation is going. */
interface Run {
  id: number;
  doing: Doing;
  /** The step that is being sent. */
  at: StepName;
  state: "working" | "failed";
  problem: { error: unknown; text: string } | null;
  /** Presses the same button again. */
  again: () => void;
  /** Puts the keyboard back on it. */
  rest: () => void;
}

export interface Progress {
  run: Run | null;
  start: (doing: Doing, again: () => void, rest: () => void) => void;
  step: (at: StepName) => void;
  fail: (error: unknown, text: string) => void;
  /** It went well: what comes next, or the screen under it, tells. */
  end: () => void;
  clear: () => void;
}

/** The state of the one operation that is shown. */
export function useProgress(): Progress {
  const [run, setRun] = useState<Run | null>(null);
  const turns = useRef(0);
  const clear = useCallback(() => setRun(null), []);
  const actions = useMemo<Omit<Progress, "run">>(
    () => ({
      start: (doing, again, rest) => {
        turns.current += 1;
        setRun({ id: turns.current, doing, at: doing.steps[0], state: "working", problem: null, again, rest });
      },
      step: (at) => setRun((now) => now && { ...now, at }),
      fail: (error, text) => setRun((now) => now && { ...now, state: "failed", problem: { error, text } }),
      end: () => setRun(null),
      clear,
    }),
    [clear],
  );
  return useMemo(() => ({ run, ...actions }), [run, actions]);
}

export const ProgressContext = createContext<Progress | null>(null);

/** Where the operation of a button is shown: the sheet it is in, or the page. null where neither is there, and then the button says it itself. */
export const useProgressHere = (): Progress | null => useContext(ProgressContext);

/** Whether an operation is in front of what is asked from here. */
export const useCovered = (): boolean => useContext(ProgressContext)?.run != null;

/** Who approves what the account sends: a wallet of the visitor's, their device, Pollar for them, or nobody because the key is this browser's. */
export function useSigner(): "wallet" | "passkey" | "pollar" | null {
  const { wallet, passkey, pollar } = usePotosi();
  if (pollar?.active) return pollar.active === "google" ? "pollar" : pollar.active;
  return wallet?.active ? "wallet" : passkey?.active ? "passkey" : null;
}

/** Before a press that has to be approved more than once: that it will be. null when it will not. */
export function useSignatures(count: number): string | null {
  const { copy } = useCopy();
  const signer = useSigner();
  if (count < 2 || signer === null || signer === "pollar") return null;
  return signer === "wallet" ? copy.progress.two : copy.progress.twoPasskey;
}

/** The same in a line over a button. */
export function TwoSignatures({ count }: { count: number }) {
  const text = useSignatures(count);
  return text === null ? null : (
    <p data-testid="two-signatures" className={APPROVAL}>
      {text}
    </p>
  );
}
const APPROVAL = "text-balance text-center text-small leading-[1.4]";

/** On a Confirm step: who will ask for a yes after the press, and how many times. Nothing where nobody does. */
export function Approval({ count }: { count: number }) {
  const { copy } = useCopy();
  const { pollar } = usePotosi();
  const signer = useSigner();
  if (count > 1) return <TwoSignatures count={count} />;
  if (signer !== "wallet" && signer !== "passkey") return null;
  const t = copy.progress;
  return (
    <p data-testid="one-signature" className={APPROVAL}>
      {signer === "wallet" ? t.one : pollar?.active ? t.passkeyAsk : t.passkey}
    </p>
  );
}

/** Where a step is with the wallet: about to open, open, or answered. */
function useAsked(at: StepName): "opening" | "asking" | "answered" {
  const { wallet, pollar } = usePotosi();
  const [heard, setHeard] = useState<{ at: StepName; asking: boolean } | null>(null);
  const latest = useRef(at);
  useLayoutEffect(() => {
    latest.current = at;
  });
  const onAsk = pollar?.active ? pollar.onAsk : wallet?.onAsk;
  useEffect(() => onAsk?.((asking) => setHeard({ at: latest.current, asking })), [onAsk]);
  return heard?.at !== at ? "opening" : heard.asking ? "asking" : "answered";
}

export interface Row {
  name: string;
  /** What to say of it at the right. */
  said: string;
  state: "done" | "now" | "next";
}

/** Several steps by their names, each with its number. */
export function useNumbered(steps: readonly StepName[]): string[] {
  const { steps: names, numbered } = useCopy().copy.progress;
  return steps.map((step, index) => fill(numbered, { step: index + 1, total: steps.length, name: names[step] }));
}

function useRows({ doing: { steps }, at }: Run, asked: ReturnType<typeof useAsked>): Row[] {
  const { copy } = useCopy();
  const signer = useSigner();
  const { steps: names, states } = copy.progress;
  const numbered = useNumbered(steps);
  const waits = signer === "wallet" && asked !== "answered";
  if (steps.length === 1) {
    // One operation has two moments when somebody approves it, and one when nobody does.
    const network: Row = { name: names.network, state: waits ? "next" : "now", said: waits ? states.next : states.network };
    return signer === "wallet" ? [{ name: names.wallet, state: waits ? "now" : "done", said: waits ? states.wallet : states.done }, network] : [network];
  }
  const now = steps.indexOf(at);
  return steps.map((step, index) => ({
    name: numbered[index],
    state: index < now ? "done" : index === now ? "now" : "next",
    said: index < now ? states.done : index > now ? states.next : waits ? states.wallet : states.network,
  }));
}

export const CENTERED = "flex flex-col items-center gap-2 text-center";
export const HEADLINE = "text-balance font-serif text-title font-semibold leading-[1.15]";

/**
 * The screen of an operation, from the press until its end. It takes the place
 * of the form: what is being done, its steps, and one line of where it is.
 * What went wrong is said here too, with the way to try again and the way back.
 */
export function ProgressView({ run, clear }: { run: Run; clear: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  // What was pressed is covered: the keyboard and the reading go on from here.
  useEffect(() => box.current?.focus({ preventScroll: true }), [run.state]);
  return (
    <div ref={box} tabIndex={-1} data-testid="progress" data-state={run.state} className="flex flex-col gap-6 !outline-none">
      {run.state === "working" ? <Under run={run} /> : <Failed run={run} clear={clear} />}
    </div>
  );
}

function Under({ run }: { run: Run }) {
  const { copy } = useCopy();
  const signer = useSigner();
  const asked = useAsked(run.at);
  const rows = useRows(run, asked);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), STILL_WORKING_MS);
    return () => clearTimeout(timer);
  }, []);
  const t = copy.progress;
  const asking = signer === "wallet" && asked === "asking";
  const opening = signer === "wallet" && asked === "opening";
  const now = rows.find(({ state }) => state === "now");
  // A person who reads what they sign is not a slow network.
  const hint = asking ? t.ask : slow && !opening ? t.slow : run.doing.steps.length > 1 ? now?.name : opening ? t.opening : now?.said;
  return (
    <>
      <div role="status" className="contents">
        <SheetHead testId="progress-title">{run.doing.title}</SheetHead>
        <p data-testid={asking ? "progress-ask" : "progress-hint"} className={`order-last min-h-[1lh] text-center text-body leading-[1.4] ${asking ? "font-medium" : "text-muted"}`}>
          {hint}
        </p>
      </div>
      <Steps at={run.at} rows={rows} />
    </>
  );
}

/** The steps, side by side: a full bar for what is done, a piece that crosses the one of now, and an empty one for what comes next. Their names are for who does not see them; the one of now is written under them. */
export function Steps({ at, rows }: { at: string; rows: Row[] }) {
  return (
    <ol data-testid="steps" data-at={at} className="flex gap-2">
      {rows.map(({ name, said, state }) => (
        <li key={name} data-state={state} className="flex-1">
          <span aria-hidden="true" className={`relative block h-1.5 overflow-hidden ${state === "done" ? "bg-ink" : "bg-line"}`}>
            {state === "now" ? <span className="absolute inset-y-0 left-0 w-1/3 animate-pass bg-ink" /> : null}
          </span>
          <span className="sr-only">{name}</span>
          <span className="sr-only">{said}</span>
        </li>
      ))}
    </ol>
  );
}

const errorName = (error: unknown) => (isPotosiError(error) ? error.errorName : null);

/** Their sentences end by saying that nothing moved. */
const NOTHING_MOVED = ["NetworkUnavailable", "TransactionRejected"];

function Failed({ run: { doing, at, problem, again, rest }, clear }: { run: Run; clear: () => void }) {
  const { copy } = useCopy();
  const t = copy.progress;
  const name = errorName(problem?.error);
  const cancelled = name === "WalletDeclined" ? t.cancelled.wallet : name === "PasskeyCancelled" ? t.cancelled.passkey : name === "SignatureDeclined" ? t.cancelled.plain : null;
  const mark: MarkName = cancelled === null && name !== "Unconfirmed" ? "failed" : "cancelled";
  // A screen may know better, and say it. If not: "nothing moved" is not true once a first step went through.
  const plain = problem !== null && problem.text === failureText(problem.error, copy.errors);
  const partly = plain && doing.steps.indexOf(at) > 0 ? t.partly : null;
  const nothing = cancelled !== null || name === null || NOTHING_MOVED.includes(name);
  const text = !plain ? problem?.text : partly !== null ? (nothing ? partly : `${problem.text} ${partly}`) : cancelled !== null ? t.cancelled.text : problem.text;
  return (
    <>
      <div role="alert" className="flex flex-col gap-6" data-testid="progress-problem" data-cancelled={cancelled === null ? undefined : true}>
        <SheetHead testId="progress-title">{cancelled ?? (name === "Unconfirmed" ? t.unknown : t.failed)}</SheetHead>
        <Outcome mark={mark}>
          <p className="text-pretty text-body leading-[1.4] text-muted">{text}</p>
        </Outcome>
      </div>
      <div className="flex flex-col gap-2.5">
        <button type="button" data-testid="progress-again" onClick={again} className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>
          {copy.common.retry}
        </button>
        <button
          type="button"
          data-testid="progress-back"
          onClick={() => {
            clear();
            // Once the form is there again.
            setTimeout(rest, 0);
          }}
          className={`${BUTTON_SHAPE} ${BUTTON.outlined}`}
        >
          {t.back}
        </button>
      </div>
    </>
  );
}

/**
 * Around the pages: what is pressed on one, and not in a sheet, shows its
 * operation in a dialog over it. The dialog can be put away while the operation
 * runs. Then one line says so, and it comes back by itself with a problem.
 */
export function PageProgress({ children }: { children: ReactNode }) {
  const { copy } = useCopy();
  const progress = useProgress();
  const { run, clear } = progress;
  /** The operation that was put away. */
  const [hidden, setHidden] = useState<number | null>(null);
  const away = run?.state === "working" && hidden === run.id;
  return (
    <>
      <ProgressContext.Provider value={progress}>{children}</ProgressContext.Provider>
      <Shell open={run !== null && !away} turn={run?.id} label={run?.doing.title ?? copy.pending.running} testId="progress-dialog" onClose={() => (run?.state === "working" ? setHidden(run.id) : clear())}>
        {run === null ? null : <ProgressView key={run.id} run={run} clear={clear} />}
      </Shell>
      {away ? (
        <div className="fixed inset-x-0 bottom-[calc(var(--bar)+12px)] z-20 mx-auto w-fit">
          <StatusLine testId="running" pressId="running-show" onPress={() => setHidden(null)}>
            {copy.pending.running}
          </StatusLine>
        </div>
      ) : null}
    </>
  );
}
