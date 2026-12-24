"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { MoneyPicture } from "@/app/ui/money-picture";
import { Stepper } from "@/app/ui/stepper";
import { PtsiNote } from "@/app/ui/ptsi-note";
import { Card, Skeleton, Spinner, buttonClass } from "@/app/ui/primitives";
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

const PRIMARY = buttonClass();
const SECONDARY = buttonClass("secondary");
const BACK_LINK =
  "inline-flex min-h-11 items-center rounded-md text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline disabled:opacity-55 lg:min-h-9";

/** What the arrows alone do not say. */
function explain(moves: readonly Move[]): string | undefined {
  if (moves.length === 0) return "Nothing moved on this step.";
  if (moves.some((move) => move.lane === "payee")) {
    return "The vault sends the dollars straight to the supplier. Your wallet keeps its own, and you owe that much more.";
  }
}

/** The round mark in front of a step: its number, or a check once it is done. */
function Mark({ number, done, current }: { number: number; done: boolean; current: boolean }) {
  const tone = current ? "border-accent bg-accent text-white" : done ? "border-accent text-accent" : "border-ink/25 text-muted";
  return (
    <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${tone}`}>
      {done ? (
        <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2 6.5 4.8 9 10 3.5" />
        </svg>
      ) : (
        number
      )}
    </span>
  );
}

/** The title of the tour, with what its dollar is. */
function TourHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
      <div>
        <p className="text-xl font-semibold tracking-tight lg:text-[22px]">Guided tour</p>
        <PtsiNote />
      </div>
      {children}
    </header>
  );
}

/** On a wide window the steps sit left and the money stays in view on the right. */
const COLUMNS = "flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start";
const MONEY_COLUMN = "order-1 min-w-0 lg:order-2 lg:sticky lg:top-4";

/** The guided story at /demo: five steps as a checklist, next to where the money is. */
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
      <div className="space-y-3">
        <p className="text-sm text-muted" role="status">
          {readProblem !== null && client === null ? readProblem : "Loading the demo…"}
        </p>
        <div className="grid gap-4 lg:grid-cols-[420px_minmax(0,1fr)]">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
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
      <div data-testid="story-final">
        <TourHeader />
        <div className={COLUMNS}>
          <Card className="order-1 min-w-0">
            <h1 className="text-xl font-semibold tracking-tight">That is Potosí. Now try to break it.</h1>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-[15px]" data-testid="story-recap">
              {storyRecap(currentChanges).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/break-it" className={PRIMARY} data-testid="story-break-it">
                Try to break it
              </Link>
              <Link href="/vault" className={SECONDARY} data-testid="story-dashboard">
                Open the full dashboard
              </Link>
            </div>
            <div className="mt-2">{back}</div>
          </Card>
          <div className="order-2 min-w-0 lg:sticky lg:top-4">
            <MoneyPicture money={picture} wide stacked />
          </div>
        </div>
      </div>
    );
  }

  const step = storyStep(current.view, live);
  const waiting = creating ? "Creating your test account…" : "Waiting for Stellar testnet…";
  const shown = phase === "result" ? (currentChanges[current.view] ?? []) : [];
  const names = STORY_STEPS.map((_, index) => storyStep(index, live).name);

  const open = (
    <div className="min-w-0 flex-1 pb-1">
      <h1 className="text-[17px] font-semibold leading-snug" data-testid="story-sentence">
        {step.sentence}
      </h1>
      <p className="mt-1 text-sm text-muted" data-testid="story-why">
        {step.why}
      </p>

      {shown.length > 0 ? (
        <ul className="mt-3 space-y-1 border-l-[3px] border-accent pl-3" aria-live="polite">
          {shown.map((change) => (
            <li key={change.label} className="numeric text-sm font-medium motion-safe:animate-settle" data-testid="story-change">
              {formatChange(change)}
            </li>
          ))}
        </ul>
      ) : null}

      {problem !== null ? (
        <p className="mt-3 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger" role="alert" data-testid="story-problem">
          {problem}
        </p>
      ) : null}

      <div className="mt-3">
        {problem !== null ? (
          <div className="flex flex-wrap gap-2">
            {live ? (
              // What is done stays done on a real network, so a hiccup only costs another try.
              <button type="button" className={PRIMARY} data-testid="story-retry" onClick={() => void act()}>
                Try again
              </button>
            ) : null}
            <button type="button" className={live ? SECONDARY : PRIMARY} data-testid="story-restart" onClick={startOver}>
              Start over
            </button>
          </div>
        ) : phase === "result" ? (
          <button ref={button} type="button" className={PRIMARY} data-testid="story-next" onClick={() => setStory(nextScreen(current))}>
            Continue
          </button>
        ) : (
          <button ref={button} type="button" className={PRIMARY} data-testid="story-action" disabled={busy} aria-busy={busy || undefined} onClick={() => void act()}>
            {busy ? <Spinner /> : null}
            {busy && live ? waiting : step.button}
          </button>
        )}
        {busy && live ? (
          <p className="mt-2 text-sm text-muted" role="status" data-testid="story-waiting">
            This is a real transaction on a test network. It takes a few seconds.
          </p>
        ) : null}
      </div>
    </div>
  );

  return (
    <div data-testid="story" data-step={current.view + 1}>
      <TourHeader>
        <p className="text-xs font-semibold uppercase tracking-widest text-accent" data-testid="story-progress">
          Step {current.view + 1} of {STORY_LENGTH}
        </p>
      </TourHeader>
      <div className={COLUMNS}>
        <div className={MONEY_COLUMN}>
          <div className="mb-3 lg:hidden">
            <Stepper names={names} current={current.view} done={current.done} />
          </div>
          <MoneyPicture money={picture} before={before} moves={moves} caption={before ? explain(moves) : undefined} wide stacked />
        </div>

        <Card className="order-2 min-w-0 lg:order-1">
          <ol aria-label="Tour steps">
            {names.map((name, index) => {
              const active = index === current.view;
              const done = index < current.done;
              const result = currentChanges[index]?.[0];
              return (
                <li
                  key={name}
                  aria-current={active ? "step" : undefined}
                  className={`flex gap-3 border-b border-line/70 py-2.5 first:pt-0 last:border-b-0 ${active ? "" : "items-center"}`}
                >
                  <Mark number={index + 1} done={done} current={active && !done} />
                  {active ? (
                    open
                  ) : done ? (
                    <p className="flex min-w-0 flex-1 items-baseline gap-2 text-sm">
                      <span className="shrink-0 font-medium">{name}</span>
                      {result ? (
                        <span className="numeric truncate text-xs text-muted" title={formatChange(result)}>
                          {result.before} → {result.after}
                        </span>
                      ) : null}
                      <span className="sr-only">, done</span>
                    </p>
                  ) : (
                    <p className="text-sm text-muted">{name}</p>
                  )}
                </li>
              );
            })}
          </ol>
          <div className="mt-1">{back}</div>
        </Card>
      </div>
    </div>
  );
}
