"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { MoneyPicture } from "@/app/ui/money-picture";
import { Stepper } from "@/app/ui/stepper";
import { PtsiNote } from "@/app/ui/ptsi-note";
import {
  STORY_BONDS,
  STORY_LENGTH,
  STORY_OPENING,
  STORY_START,
  STORY_STEPS,
  completeStep,
  formatChange,
  isPotosiError,
  movements,
  nextScreen,
  parseStory,
  previousScreen,
  readMoney,
  reconcileStory,
  replayPictured,
  runPictured,
  serializeStory,
  storyPhase,
  storyRecap,
  storyStep,
  type Address,
  type Money,
  type Move,
  type StepMoney,
  type StoryChange,
  type StoryContext,
  type StoryState,
} from "@/lib/potosi";

export const STORY_STORAGE_KEY = "potosi.story";

const NO_CHANGES: StoryChange[][] = [];
const NO_MONEY: StepMoney[] = [];

const BIG_BUTTON =
  "inline-flex min-h-14 w-full items-center justify-center rounded-lg bg-accent px-6 text-lg font-semibold text-white transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-72";
const SECOND_BUTTON =
  "inline-flex min-h-14 w-full items-center justify-center rounded-lg border border-ink/30 bg-surface px-6 text-lg font-semibold text-ink transition-colors hover:border-ink sm:w-auto sm:min-w-72";
const BACK_LINK = "inline-flex min-h-11 items-center text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline";

/** What the arrows alone do not say. */
function explain(moves: readonly Move[]): string | undefined {
  if (moves.length === 0) return "Nothing moved on this step.";
  if (moves.some((move) => move.lane === "payee")) {
    return "The vault sends the dollars straight to the supplier. Your wallet keeps its own, and you owe that much more.";
  }
}

/** The guided story at /demo: one sentence, one button, one line of what changed. */
export function StoryScreen() {
  const { mode, client, account, enterDemo, resetDemo, demo, payee, readProblem } = usePotosi();
  // Real network, real time: steps take seconds and can fail on the way.
  const live = mode !== "mock";
  const [story, setStory] = useState<StoryState>(STORY_START);
  const [changes, setChanges] = useState<StoryChange[][]>([]);
  const [money, setMoney] = useState<StepMoney[]>([]);
  // The last successful reading: what the picture keeps showing if the next one fails.
  const [latest, setLatest] = useState<Money | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "busy">("loading");
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const restored = useRef(false);
  // Counts readings, so that a slow old one never replaces a newer one.
  const readings = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  const acted = useRef(false);

  function contextFor(address: Address): StoryContext {
    if (client === null) throw new Error("the demo is still loading");
    return {
      client,
      account: address,
      live,
      payee: payee?.story,
      jumpToSunday:
        demo === null
          ? null
          : () => {
              if (new Date(demo.now() * 1000).getUTCDay() !== 0) demo.advanceToWeekday(0);
            },
    };
  }

  function refreshMoney(address: Address, done: number) {
    if (client === null) return;
    const reading = (readings.current += 1);
    void readMoney(client, address, done).then((next) => {
      if (next !== null && reading === readings.current) setLatest(next);
    });
  }

  // Runs once per page load. A reload loses the simulated world, so the
  // finished steps are carried out again through the same client. On a real
  // network they are still there, and only the page's own notes are read back.
  useEffect(() => {
    if (restored.current || client === null) return;
    restored.current = true;
    void (async () => {
      const stored = parseStory(window.sessionStorage.getItem(STORY_STORAGE_KEY));
      try {
        if (stored.state.done > 0 && account === null && !live) {
          const address = await enterDemo(STORY_BONDS);
          const replayed = await replayPictured(stored.state.done, contextFor(address));
          setChanges(replayed.changes);
          setMoney(replayed.money);
          setLatest(replayed.money[replayed.money.length - 1]?.after ?? null);
        } else {
          setChanges(stored.changes);
          setMoney(stored.money ?? []);
          if (account !== null) refreshMoney(account, stored.state.done);
        }
        setStory(stored.state);
      } catch {
        resetDemo();
      }
      setStatus("ready");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-time restore, guarded by the ref
  }, [client]);

  const current = reconcileStory(story, account !== null);
  const currentChanges = current === story ? changes : NO_CHANGES;
  const currentMoney = current === story ? money : NO_MONEY;

  useEffect(() => {
    if (status === "loading") return;
    const stored = { state: current, changes: currentChanges, money: currentMoney };
    window.sessionStorage.setItem(STORY_STORAGE_KEY, serializeStory(stored));
  }, [status, current, currentChanges, currentMoney]);

  // A disabled button loses focus while it works. Give it back to the button that took its place.
  useEffect(() => {
    if (status !== "ready" || !acted.current) return;
    acted.current = false;
    if (document.activeElement === document.body) button.current?.focus({ preventScroll: true });
  }, [status]);

  if (status === "loading") {
    return (
      <p className="py-16 text-center text-muted" role="status">
        {readProblem !== null && client === null ? readProblem : "Loading the demo…"}
      </p>
    );
  }

  const phase = storyPhase(current);
  const busy = status === "busy";

  async function act() {
    setStatus("busy");
    setProblem(null);
    readings.current += 1;
    let address = account;
    try {
      if (address === null) {
        setCreating(true);
        address = await enterDemo(STORY_BONDS);
        setCreating(false);
      }
      const result = await runPictured(current.done, contextFor(address));
      setChanges([...currentChanges.slice(0, current.done), result.changes]);
      setMoney([...currentMoney.slice(0, current.done), result.money]);
      const read = result.money.after ?? result.money.before;
      if (read !== null) setLatest(read);
      setStory(completeStep(current));
      acted.current = true;
    } catch (error) {
      setProblem(isPotosiError(error) ? error.message : "Something went wrong. Start over to try again.");
      if (address !== null) refreshMoney(address, current.done);
    }
    setCreating(false);
    setStatus("ready");
  }

  function startOver() {
    setProblem(null);
    setChanges([]);
    setMoney([]);
    setLatest(null);
    readings.current += 1;
    setStory(STORY_START);
    resetDemo();
  }

  const back =
    current.view === 0 ? (
      <Link href="/" className={BACK_LINK} data-testid="story-back">
        ← Back
      </Link>
    ) : (
      <button type="button" className={BACK_LINK} data-testid="story-back" disabled={busy} onClick={() => setStory(previousScreen(current))}>
        ← Back
      </button>
    );

  // A result shows the step's own two readings; a pending step shows the money as it is now.
  const record = phase === "result" ? currentMoney[current.view] : undefined;
  const known = current === story ? (latest ?? currentMoney[current.done - 1]?.after ?? null) : null;
  const picture = record?.after ?? known ?? (account === null ? STORY_OPENING : null);
  const before = record?.after ? record.before : null;
  const moves = before && record?.after ? movements(before, record.after) : [];

  if (phase === "final") {
    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-6 py-6 sm:py-10" data-testid="story-final">
        <PtsiNote />
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">That is Potosí. Now try to break it.</h1>
        <ol className="list-decimal space-y-1 pl-5 text-base sm:text-lg" data-testid="story-recap">
          {storyRecap(currentChanges).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
        <MoneyPicture money={picture} />
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link href="/break-it" className={BIG_BUTTON} data-testid="story-break-it">
            Try to break it
          </Link>
          <Link href="/vault" className={SECOND_BUTTON} data-testid="story-dashboard">
            Open the full dashboard
          </Link>
        </div>
        <div>{back}</div>
      </div>
    );
  }

  const step = storyStep(current.view, live);
  const waiting = creating ? "Creating your test account…" : "Waiting for Stellar testnet…";
  const shown = phase === "result" ? (currentChanges[current.view] ?? []) : [];

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 py-6 sm:py-10" data-testid="story" data-step={current.view + 1}>
      <PtsiNote />
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-accent" data-testid="story-progress">
          Step {current.view + 1} of {STORY_LENGTH}
        </p>
        <Stepper names={STORY_STEPS.map((_, index) => storyStep(index, live).name)} current={current.view} done={current.done} />
      </div>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl" data-testid="story-sentence">
          {step.sentence}
        </h1>
        <p className="mt-2 text-sm text-muted sm:text-base" data-testid="story-why">
          {step.why}
        </p>
      </div>

      <MoneyPicture
        money={picture}
        before={before}
        moves={moves}
        caption={before ? explain(moves) : undefined}
      />

      {shown.length > 0 ? (
        <ul className="space-y-2 border-l-4 border-accent pl-4" aria-live="polite">
          {shown.map((change) => (
            <li key={change.label} className="numeric text-lg font-medium sm:text-xl" data-testid="story-change">
              {formatChange(change)}
            </li>
          ))}
        </ul>
      ) : null}

      {problem !== null ? (
        <p className="rounded-md border border-danger/40 bg-surface p-3 text-sm text-danger" role="alert" data-testid="story-problem">
          {problem}
        </p>
      ) : null}

      <div>
        {problem !== null ? (
          <div className="flex flex-col gap-3 sm:flex-row">
            {live ? (
              // What is done stays done on a real network, so a hiccup only costs another try.
              <button type="button" className={BIG_BUTTON} data-testid="story-retry" onClick={() => void act()}>
                Try again
              </button>
            ) : null}
            <button type="button" className={live ? SECOND_BUTTON : BIG_BUTTON} data-testid="story-restart" onClick={startOver}>
              Start over
            </button>
          </div>
        ) : phase === "result" ? (
          <button ref={button} type="button" className={BIG_BUTTON} data-testid="story-next" onClick={() => setStory(nextScreen(current))}>
            Continue
          </button>
        ) : (
          <button ref={button} type="button" className={BIG_BUTTON} data-testid="story-action" disabled={busy} onClick={() => void act()}>
            {busy && live ? waiting : step.button}
          </button>
        )}
        {busy && live ? (
          <p className="mt-3 text-sm text-muted" role="status" data-testid="story-waiting">
            This is a real transaction on a test network. It takes a few seconds.
          </p>
        ) : null}
      </div>

      <div>{back}</div>
    </div>
  );
}
