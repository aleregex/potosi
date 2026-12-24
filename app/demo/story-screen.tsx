"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePotosi } from "@/app/potosi-provider";
import {
  STORY_BONDS,
  STORY_LENGTH,
  STORY_START,
  STORY_STEPS,
  completeStep,
  formatChange,
  isPotosiError,
  nextScreen,
  parseStory,
  previousScreen,
  reconcileStory,
  replayStory,
  runStep,
  serializeStory,
  storyPhase,
  type Address,
  type StoryChange,
  type StoryContext,
  type StoryState,
} from "@/lib/potosi";

export const STORY_STORAGE_KEY = "potosi.story";

const NO_CHANGES: StoryChange[][] = [];

const BIG_BUTTON =
  "inline-flex min-h-14 w-full items-center justify-center rounded-lg bg-accent px-6 text-lg font-semibold text-white transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-72";
const SECOND_BUTTON =
  "inline-flex min-h-14 w-full items-center justify-center rounded-lg border border-ink/30 bg-surface px-6 text-lg font-semibold text-ink transition-colors hover:border-ink sm:w-auto sm:min-w-72";
const BACK_LINK = "inline-flex min-h-11 items-center text-sm font-semibold text-muted underline-offset-4 hover:text-ink hover:underline";

function Progress({ step }: { step: number }) {
  return (
    <div>
      <p className="text-sm font-semibold uppercase tracking-widest text-accent" data-testid="story-progress">
        Step {step + 1} of {STORY_LENGTH}
      </p>
      <div className="mt-2 flex gap-1.5" aria-hidden="true">
        {STORY_STEPS.map((item, index) => (
          <span key={item.id} className={`h-1.5 flex-1 rounded-full ${index <= step ? "bg-accent" : "bg-silver"}`} />
        ))}
      </div>
    </div>
  );
}

/** The guided story at /demo: one sentence, one button, one line of what changed. */
export function StoryScreen() {
  const { client, account, enterDemo, resetDemo, demo } = usePotosi();
  const [story, setStory] = useState<StoryState>(STORY_START);
  const [changes, setChanges] = useState<StoryChange[][]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "busy">("loading");
  const [problem, setProblem] = useState<string | null>(null);
  const restored = useRef(false);

  function contextFor(address: Address): StoryContext {
    return {
      client,
      account: address,
      jumpToSunday:
        demo === null
          ? null
          : () => {
              if (new Date(demo.now() * 1000).getUTCDay() !== 0) demo.advanceToWeekday(0);
            },
    };
  }

  // Runs once per page load. A reload loses the simulated world, so the
  // finished steps are carried out again through the same client.
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    void (async () => {
      const stored = parseStory(window.sessionStorage.getItem(STORY_STORAGE_KEY));
      try {
        if (stored.state.done > 0 && account === null) {
          const address = enterDemo(STORY_BONDS);
          setChanges(await replayStory(stored.state.done, contextFor(address)));
        } else {
          setChanges(stored.changes);
        }
        setStory(stored.state);
      } catch {
        resetDemo();
      }
      setStatus("ready");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-time restore, guarded by the ref
  }, []);

  const current = reconcileStory(story, account !== null);
  const currentChanges = current === story ? changes : NO_CHANGES;

  useEffect(() => {
    if (status === "loading") return;
    window.sessionStorage.setItem(STORY_STORAGE_KEY, serializeStory({ state: current, changes: currentChanges }));
  }, [status, current, currentChanges]);

  if (status === "loading") {
    return (
      <p className="py-16 text-center text-muted" role="status">
        Loading the demo…
      </p>
    );
  }

  const phase = storyPhase(current);
  const busy = status === "busy";

  async function act() {
    setStatus("busy");
    setProblem(null);
    try {
      const address = account ?? enterDemo(STORY_BONDS);
      const result = await runStep(current.done, contextFor(address));
      setChanges([...currentChanges.slice(0, current.done), result]);
      setStory(completeStep(current));
    } catch (error) {
      setProblem(isPotosiError(error) ? error.message : "Something went wrong. Start over to try again.");
    }
    setStatus("ready");
  }

  function startOver() {
    setProblem(null);
    setChanges([]);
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

  if (phase === "final") {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-8 py-8 sm:py-16" data-testid="story-final">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">That is Potosí. Now try to break it.</h1>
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

  const step = STORY_STEPS[current.view];
  const shown = phase === "result" ? (currentChanges[current.view] ?? []) : [];

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-8 py-8 sm:py-16" data-testid="story" data-step={current.view + 1}>
      <Progress step={current.view} />
      <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl" data-testid="story-sentence">
        {step.sentence}
      </h1>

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
          <button type="button" className={BIG_BUTTON} data-testid="story-restart" onClick={startOver}>
            Start over
          </button>
        ) : phase === "result" ? (
          <button type="button" className={BIG_BUTTON} data-testid="story-next" onClick={() => setStory(nextScreen(current))}>
            Continue
          </button>
        ) : (
          <button type="button" className={BIG_BUTTON} data-testid="story-action" disabled={busy} onClick={() => void act()}>
            {step.button}
          </button>
        )}
      </div>

      <div>{back}</div>
    </div>
  );
}
