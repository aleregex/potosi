"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import styles from "./steps.module.css";
import { ORBIT, STILL, STOPS, TALL, WAITING, clamp, follow, placesAt, posesAt, stepAt, type Pose } from "./steps-timeline";

/** The drawings, with their own size in pixels. */
const PIECES = {
  "press-frame": [497, 553],
  "press-screw": [408, 412],
  bond: [429, 356],
  coin: [271, 264],
  sun: [366, 369],
  moon: [253, 290],
  arch: [521, 688],
  dollars: [420, 321],
} as const;

const round = (value: number) => Math.round(value * 1000) / 1000;

/** A pose as styles. They are rounded, so the server and every browser write the same. */
const styleOf = ({ x = 0, y = 0, rotate = 0, scale = 1, opacity = 1 }: Pose = {}) => ({
  translate: `${round(x)}cqw ${round(y)}cqw`,
  rotate: `${round(rotate)}deg`,
  scale: `${round(scale)}`,
  opacity: `${round(opacity)}`,
});

/** A drawing with its middle at `x`, `y` and `w` wide, in hundredths of the width of its scene. With a `part` it moves. */
function Piece({ file, x, y, w, part }: { file: keyof typeof PIECES; x: number; y: number; w: number; part?: string }) {
  const [width, height] = PIECES[file];
  const top = ((y - (w * height) / width / 2) / TALL) * 100;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a drawing with a transparent ground, already in its final size and format
    <img
      src={`/steps/${file}.webp`}
      alt=""
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      draggable={false}
      data-part={part}
      className={styles.piece}
      style={{ left: `${round(x - w / 2)}%`, top: `${round(top)}%`, width: `${w}%`, ...(part === undefined ? {} : styleOf(STILL[part])) }}
    />
  );
}

/** Lines drawn between the pieces. */
const Lines = ({ part, children }: { part?: string; children: ReactNode }) => (
  <svg viewBox={`0 0 100 ${TALL}`} data-part={part} className={styles.lines} style={part === undefined ? undefined : { opacity: styleOf(STILL[part]).opacity }}>
    {children}
  </svg>
);

const Press = () => (
  <>
    <Lines part="queue">
      <path d="M2 41q9 8 23 6" />
    </Lines>
    <Piece file="press-screw" part="screw" x={48} y={25.4} w={41.5} />
    <Piece file="press-frame" x={48} y={50.7} w={51} />
    <Lines part="strike">
      <path d="M42.5 54.4l-3.5-.4M42.5 55.8l-3 1.2M53.5 54.4l3.5-.4M53.5 55.8l3 1.2" className={styles.spark} />
    </Lines>
    <Piece file="bond" part="struck" x={79.5} y={56.2} w={37} />
    {WAITING.map(({ x, y }, index) => (
      <Piece key={index} file="coin" part={`waiting-${index}`} x={x} y={y} w={12} />
    ))}
  </>
);

const Orbit = () => (
  <>
    <Lines>
      <ellipse cx={ORBIT.x} cy={ORBIT.y} rx={ORBIT.rx} ry={ORBIT.ry} />
    </Lines>
    <Piece file="sun" part="sun" x={50} y={10.6} w={21} />
    <Piece file="moon" part="moon" x={22} y={68} w={13} />
    {STOPS.map((stop, index) => (
      <Piece key={stop} file="coin" part={`orbiting-${index}`} x={ORBIT.x} y={ORBIT.y} w={10} />
    ))}
    <Piece file="bond" part="held" x={50} y={44} w={46} />
  </>
);

const Arch = () => (
  <>
    <div data-part="niche" className={styles.niche} style={styleOf(STILL.niche)}>
      <Piece file="arch" x={50} y={41} w={57.6} />
      <Piece file="bond" part="kept" x={50} y={52.9} w={32} />
    </div>
    <Lines part="exchange">
      <path d="M50 44h5.5M53.5 42l2 2-2 2" />
    </Lines>
    <Piece file="dollars" part="dollars" x={50} y={43} w={53} />
  </>
);

const SCENES = [Press, Orbit, Arch];

/** Writes the moment `progress` on the drawings. Nothing is rendered again. */
function draw(track: HTMLElement, progress: number) {
  const poses = posesAt(progress);
  for (const piece of track.querySelectorAll<HTMLElement>("[data-part]")) Object.assign(piece.style, styleOf(poses[piece.dataset.part!]));
  const [places, now] = [placesAt(progress), stepAt(progress)];
  track.querySelectorAll<HTMLElement>("[data-step]").forEach((step, index) => {
    step.style.setProperty("--place", `${round(places[index])}`);
    step.toggleAttribute("data-active", index === now);
  });
  track.style.setProperty("--progress", `${round(progress)}`);
}

/** The drawings as the server sent them. */
function rest(track: HTMLElement) {
  delete track.dataset.moving;
  for (const piece of track.querySelectorAll<HTMLElement>("[data-part]")) Object.assign(piece.style, styleOf(STILL[piece.dataset.part!]));
  for (const step of track.querySelectorAll("[data-step]")) step.removeAttribute("data-active");
}

/** How far the page has to scroll while the scenes stay in the window. */
const distance = (track: HTMLElement) => Math.max(1, track.offsetHeight - (track.firstElementChild as HTMLElement).offsetHeight);

/**
 * How it works: a press strikes a bond, coins go around it, and an arch keeps
 * it while dollars come out beside it. The stage stays in the window while the
 * page scrolls past it, and the scroll moves what is on it: one scene at a
 * time, large, and the next one comes up from below. On a desk the pictures
 * change sides: right, left, right. It is a metaphor beside
 * the words, never in their place. What the server sends is the three scenes
 * still, one under another, and so they stay without scripts or for whoever
 * asked for less motion.
 */
export function Steps() {
  const { copy } = useCopy();
  const { title, steps } = copy.account.strip;
  const track = useRef<HTMLDivElement>(null);
  const jump = useRef(() => {});

  useEffect(() => {
    const element = track.current;
    if (element === null) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    /** What is drawn now. Nothing yet, and the next frame goes straight to the scroll. */
    let shown: number | null = null;
    let last: number | null = null;

    const update = (now: number) => {
      frame = 0;
      const { top, bottom } = element.getBoundingClientRect();
      const target = clamp(-top / distance(element));
      const seen = top < window.innerHeight && bottom > 0;
      const next = shown === null || !seen ? target : follow(shown, target, last === null ? 16 : clamp(now - last, 8, 48));
      if (next !== shown) draw(element, next);
      shown = next;
      last = next === target ? null : now;
      if (next !== target) schedule();
    };
    const schedule = () => {
      if (frame === 0 && !still.matches) frame = requestAnimationFrame(update);
    };
    const restart = () => {
      shown = null;
      schedule();
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const choose = () => {
      stop();
      if (still.matches) return rest(element);
      element.dataset.moving = "";
      restart();
    };

    jump.current = () => {
      window.scrollTo({ top: window.scrollY + element.getBoundingClientRect().top + distance(element), behavior: "instant" });
      restart();
    };
    choose();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", restart, { passive: true });
    still.addEventListener("change", choose);
    return () => {
      stop();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", restart);
      still.removeEventListener("change", choose);
    };
  }, []);

  return (
    <section data-testid="how-strip" aria-labelledby="how-title">
      <div ref={track} data-testid="how-track" className={styles.track}>
        <div data-testid="how-stage" className={styles.stage}>
          {/* First for the keyboard, at the foot of the window for the eye: over nothing, and beside no title. */}
          <button type="button" data-testid="how-skip" onClick={() => jump.current()} className={`${styles.skip} min-h-11 items-center px-4 text-small text-muted hover:text-ink`}>
            {copy.enter.skip}
          </button>
          <ol className={styles.steps}>
            {steps.map(({ name, text }, index) => {
              const Scene = SCENES[index];
              return (
                <li key={index} data-step={index + 1} className={styles.step}>
                  {/* The title of the section belongs to the first scene, and leaves with it. */}
                  {index === 0 ? (
                    <h2 id="how-title" className={`${styles.title} font-serif text-[28px] font-semibold leading-[1.1] lg:text-[32px]`}>
                      {title}
                    </h2>
                  ) : null}
                  <div aria-hidden="true" className={styles.scene}>
                    <Scene />
                  </div>
                  <div className={`${styles.words} flex flex-col gap-2 lg:gap-5`}>
                    <h3 className="font-serif text-[36px] font-semibold leading-[1.1] lg:text-[clamp(44px,4.8vw,72px)] lg:leading-[1.04] lg:tracking-[-0.015em]">
                      <span className="numeric mr-2 font-medium text-muted lg:mb-3 lg:block lg:text-[32px] lg:leading-none lg:tracking-normal">{index + 1}</span>
                      {name}
                    </h3>
                    <p className="text-[18px] leading-[1.45] text-muted lg:text-[22px]">{text}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
