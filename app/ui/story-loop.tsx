"use client";

import { useEffect, useState } from "react";
import { STORY_STEPS, movements, sampleStory } from "@/lib/potosi";
import { useStill } from "./count";
import { MoneyMap } from "./money-map";

const FRAMES = sampleStory();
/** Right after the second step: what the page shows before it moves, and all it shows when it must not. */
const EXAMPLE = 2;
const FRAME_MS = 3_600;

/** What each frame shows, in the words the guided story uses for it. */
const CAPTIONS = [
  STORY_STEPS[0].sentence,
  STORY_STEPS[0].why,
  "Your bonds stay locked. You hold dollars you can spend today.",
  STORY_STEPS[2].why,
  STORY_STEPS[3].why,
  STORY_STEPS[4].why,
];

/** The guided story on the landing page, with sample numbers, over and over. */
export function StoryLoop() {
  const still = useStill();
  const [frame, setFrame] = useState(EXAMPLE);
  const [paused, setPaused] = useState(false);
  const [started, setStarted] = useState(false);
  const running = !still && !paused;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      setStarted(true);
      setFrame((current) => (current + 1) % FRAMES.length);
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [running]);

  const shown = still ? EXAMPLE : frame;
  const { money, price } = FRAMES[shown];
  const moves = started && !still && shown > 0 ? movements(FRAMES[shown - 1].money, money) : [];

  return (
    <div>
      <div className="mb-2 flex min-h-11 items-center justify-between px-3">
        <p className="text-small font-semibold">Example</p>
        {still ? null : (
          <button type="button" className="min-h-11 px-1 text-small text-muted underline underline-offset-4 hover:text-ink" onClick={() => setPaused(!paused)}>
            {paused ? "Play" : "Pause"}
          </button>
        )}
      </div>
      <MoneyMap money={money} price={price} moves={moves} turn={shown} stacked caption={<span className="block min-h-[4.5rem] px-3">{CAPTIONS[shown]}</span>} />
    </div>
  );
}
