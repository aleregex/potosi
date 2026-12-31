"use client";

import { useEffect, useRef, type CSSProperties, type PointerEvent } from "react";
import { useCopy } from "@/app/copy";
import styles from "./hero-picture.module.css";

/** A drawing of the picture. */
type Layer = {
  file: string;
  /** Its own size, in pixels. */
  width: number;
  height: number;
  /** Where it sits and how wide it is, in hundredths of the picture. */
  x: number;
  y: number;
  w: number;
  /** How much of the pointer's push it takes: little far away, all of it in front. */
  depth: number;
  /** How it moves by itself. Without it, it does not. */
  motion?: "cloud" | "ribbon" | "coin" | "glint" | "stroke";
  delay?: number;
  /** Pale and without an outline: at night it is let into the dark. */
  washed?: boolean;
  /** Not part of the land: the dark that closes over its edges at night leaves it alone. */
  over?: boolean;
};

/**
 * The picture is not one image: each drawing is a file of its own, placed here
 * from the farthest to the nearest. The ribbon goes behind the hill and comes
 * back in front of it, and the coin is at its end.
 * The picture is 4 wide by 3 tall.
 */
const LAYERS: readonly Layer[] = [
  { file: "06-cloud-left", width: 309, height: 78, x: 3, y: 6, w: 27, depth: 0.25, motion: "cloud", washed: true, over: true },
  { file: "07-cloud-right", width: 263, height: 50, x: 75, y: 19, w: 23, depth: 0.3, motion: "cloud", delay: -8, washed: true, over: true },
  { file: "01-distant-andes", width: 1030, height: 108, x: 5, y: 20, w: 90, depth: 0.2 },
  { file: "ribbon-rear", width: 526, height: 155, x: 28.5, y: 13.4, w: 46, depth: 0.85, motion: "ribbon", delay: -2 },
  { file: "08-terrain-base", width: 1007, height: 498, x: 7, y: 42, w: 88, depth: 0.72, washed: true },
  { file: "02-left-foothills", width: 652, height: 507, x: 0.5, y: 24, w: 56.5, depth: 0.45 },
  { file: "03-right-foothills", width: 561, height: 246, x: 50, y: 31, w: 49, depth: 0.48 },
  { file: "04-cerro-rico", width: 755, height: 318, x: 21, y: 17, w: 66, depth: 0.63 },
  { file: "09-right-foreground", width: 412, height: 185, x: 62, y: 54, w: 36, depth: 0.8 },
  { file: "05-villa-imperial-city", width: 664, height: 473, x: 19, y: 43, w: 58, depth: 0.85 },
  { file: "ribbon-front", width: 869, height: 311, x: 8, y: 27.5, w: 76, depth: 1, motion: "ribbon", over: true },
  { file: "blank-silver-coin", width: 223, height: 226, x: 72.5, y: 1, w: 19.5, depth: 1, motion: "coin", over: true },
  { file: "motion-upper", width: 160, height: 87, x: 61.5, y: 7, w: 9, depth: 1, motion: "stroke", over: true },
  { file: "silver-glint", width: 119, height: 147, x: 88, y: 2, w: 5.5, depth: 1, motion: "glint", over: true },
  { file: "silver-glint", width: 119, height: 147, x: 21, y: 43, w: 3.8, depth: 1, motion: "glint", delay: -2.3, over: true },
];

const src = (file: string) => `/hero/${file}.webp`;

/** Pushes the drawings a few pixels with the mouse. It only writes two variables: nothing is rendered again. */
function follow({ currentTarget, pointerType, clientX, clientY }: PointerEvent<HTMLDivElement>) {
  if (pointerType !== "mouse") return;
  const { left, top, width, height } = currentTarget.getBoundingClientRect();
  push(currentTarget, ((clientX - left) / width - 0.5) * 18, ((clientY - top) / height - 0.5) * 12);
}

function push(stage: HTMLElement, x: number, y: number) {
  stage.style.setProperty("--push-x", `${x}px`);
  stage.style.setProperty("--push-y", `${y}px`);
}

/** How long the drawings move by themselves once somebody can see them, or points at them. */
const MOVES_FOR_MS = 20_000;

/**
 * Lets the drawings move only for a while, and only in view. Moving them takes
 * a third of a processor for as long as it lasts, so a page left open rests:
 * they stop where they are, and go on from there at the next look or touch.
 */
function useMoving() {
  const stage = useRef<HTMLDivElement>(null);
  const wake = useRef<() => void>(() => {});
  useEffect(() => {
    const element = stage.current;
    if (element === null) return;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(rest);
      delete element.dataset.moving;
    };
    wake.current = () => {
      clearTimeout(rest);
      element.dataset.moving = "true";
      rest = setTimeout(stop, MOVES_FOR_MS);
    };
    // Where nothing says what is in view, it moves from the start, as it did.
    if (typeof IntersectionObserver === "undefined") {
      wake.current();
      return stop;
    }
    const watch = new IntersectionObserver(([entry]) => (entry.isIntersecting ? wake.current() : stop()));
    watch.observe(element);
    return () => {
      watch.disconnect();
      stop();
    };
  }, []);
  return { stage, wake: () => wake.current() };
}

/**
 * The Villa Imperial of Potosí at the foot of its hill, and a coin of its
 * silver, at the top of the first screen. It says nothing that the words do
 * not: a reader of the screen is told once what it shows.
 */
export function HeroPicture({ className = "" }: { className?: string }) {
  const { copy } = useCopy();
  const { stage, wake } = useMoving();
  return (
    <div
      ref={stage}
      role="img"
      aria-label={copy.enter.picture}
      data-testid="hero-picture"
      className={`${styles.stage} ${className}`}
      onPointerEnter={wake}
      onPointerDown={wake}
      onPointerMove={follow}
      onPointerLeave={({ currentTarget }) => push(currentTarget, 0, 0)}
    >
      {LAYERS.map(({ file, width, height, x, y, w, depth, motion, delay, washed, over }, index) => (
        <div key={index} data-layer={file} className={`${styles.layer} ${over ? styles.over : ""}`} style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, "--depth": depth } as CSSProperties}>
          <div className={`${motion ? styles[motion] : ""} ${washed ? styles.washed : ""}`} style={delay === undefined ? undefined : { animationDelay: `${delay}s` }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a drawing with a transparent ground, already at the size it is shown */}
            <img src={src(file)} alt="" width={width} height={height} fetchPriority={file === "04-cerro-rico" ? "high" : undefined} draggable={false} decoding="async" className={styles.drawing} />
            {file === "blank-silver-coin" ? (
              // eslint-disable-next-line @next/next/no-img-element -- the same
              <img src={src("potosi-mark")} alt="" width={163} height={234} draggable={false} decoding="async" className={styles.mark} />
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The coin of the picture alone, still. It says nothing by itself. */
export function SilverCoin({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" data-testid="silver-coin" className={`relative select-none ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a drawing with a transparent ground, already in its final format */}
      <img src={src("blank-silver-coin")} alt="" width={223} height={226} loading="lazy" draggable={false} decoding="async" className={styles.drawing} />
      {/* eslint-disable-next-line @next/next/no-img-element -- the same */}
      <img src={src("potosi-mark")} alt="" width={163} height={234} loading="lazy" draggable={false} decoding="async" className={styles.mark} />
    </div>
  );
}
