/**
 * Where every drawing of "How it works" is at each moment of the scroll. The
 * whole section goes from 0 to 1, and everything here depends on that number
 * alone, so scrolling back plays it backwards.
 *
 * Lengths are in hundredths of the width of a scene, and a scene is `TALL` of them high.
 */

export const TALL = 87;

/** How far a drawing is from its own place. What is left out is at rest: in its place, straight, whole and solid. */
export interface Pose {
  x?: number;
  y?: number;
  rotate?: number;
  scale?: number;
  opacity?: number;
}

export type Poses = Record<string, Pose>;

/** The coins that wait beside the press, and the die where they are struck. */
export const WAITING = [
  { x: 9, y: 36 },
  { x: 15, y: 46 },
  { x: 5, y: 49 },
] as const;
const DIE = { x: 48, y: 53 };

/** The path of the coins around the bond, and where on it each one stops, in degrees. */
export const ORBIT = { x: 50, y: 42.6, rx: 40, ry: 31.3 } as const;
export const STOPS = [-145, -60, -32, -5, 22, 46, 69, 91, 113] as const;

/** How far the screw comes down until its die is on the lower one. */
const STROKE = 7.1;

export const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const part = (value: number, from: number, to: number) => clamp((value - from) / (to - from));
/** 0 before `from`, 1 after `to`, and between them it starts and ends slowly. */
const ease = (value: number, from: number, to: number) => {
  const t = part(value, from, to);
  return t * t * (3 - 2 * t);
};
const mix = (from: number, to: number, t: number) => from + (to - from) * t;

/** The coins go into the press, the screw strikes them, and a bond comes out. */
function press(t: number): Poses {
  const down = ease(t, 0.2, 0.42) * (1 - ease(t, 0.45, 0.64));
  const out = ease(t, 0.48, 0.91);
  const coins = WAITING.map(({ x, y }, index) => {
    const way = ease(t, 0.015 + index * 0.075, 0.23 + index * 0.075);
    return [`waiting-${index}`, { x: (DIE.x - x) * way, y: (DIE.y - y) * way, rotate: way * 42 - 9, scale: mix(1, 0.56, way), opacity: 1 - ease(way, 0.74, 1) }];
  });
  return {
    ...Object.fromEntries(coins),
    queue: { opacity: 1 - ease(t, 0.1, 0.35) },
    screw: { y: STROKE * down },
    strike: { opacity: ease(t, 0.35, 0.43) * (1 - ease(t, 0.43, 0.53)) },
    struck: { x: mix(-24, 0, out), y: mix(6.75, 0, out), rotate: mix(-18, -7, out), scale: mix(0.62, 1, out), opacity: ease(t, 0.45, 0.66) },
  };
}

/** Coins go around the bond, one more each time, under the sun and the moon. */
function orbit(t: number): Poses {
  const coins = STOPS.map((stop, index) => {
    const way = ease(t, 0.02 + index * 0.062, 0.36 + index * 0.08);
    const angle = (mix(-150, stop, way) * Math.PI) / 180;
    return [
      `orbiting-${index}`,
      { x: ORBIT.rx * Math.cos(angle), y: ORBIT.ry * Math.sin(angle), rotate: mix(-25, 5, way), scale: mix(0.35, 1, way) * mix(0.75, 1.15, index / 8), opacity: ease(t, index * 0.062, 0.1 + index * 0.062) },
    ];
  });
  return {
    ...Object.fromEntries(coins),
    held: { rotate: -3, scale: mix(0.92, 1, ease(t, 0, 0.3)) },
    sun: { rotate: mix(-18, 0, t) },
    moon: { opacity: ease(t, 0.35, 0.65) },
  };
}

/** The bond is put away in the arch, and dollars come out beside it. Both stay. */
function keep(t: number): Poses {
  const kept = ease(t, 0, 0.3);
  const aside = ease(t, 0.36, 0.7);
  const out = ease(t, 0.55, 0.95);
  return {
    // The arch and the bond in it move as one, so the bond never leaves its shelf.
    niche: { x: mix(0, -24, aside), scale: mix(1, 0.8, aside) },
    kept: { y: mix(-5, 0, kept), rotate: mix(-4, 1.5, kept), scale: mix(0.78, 1, kept), opacity: ease(t, 0, 0.2) },
    exchange: { opacity: ease(t, 0.7, 0.95) },
    dollars: { x: mix(4, 25, out), rotate: mix(-6, -3, out), scale: mix(0.54, 0.7, out), opacity: ease(t, 0.55, 0.8) },
  };
}

/** When one step gives its place to the next one. */
const CHANGES = [
  [0.23, 0.39],
  [0.61, 0.77],
] as const;

/** Every drawing at `progress`. A scene begins as it arrives, and is whole before it leaves. */
export const posesAt = (progress: number): Poses => ({
  ...press(part(progress, 0.01, 0.23)),
  ...orbit(part(progress, 0.33, 0.6)),
  ...keep(part(progress, 0.71, 0.9)),
});

/**
 * The three scenes without movement, each at the moment that tells it whole:
 * the coins beside the press and the bond out of it, every coin on its path,
 * and the bond in its arch with the dollars beside it.
 */
export const STILL: Poses = {
  ...posesAt(1),
  ...Object.fromEntries(Object.entries(press(0)).filter(([name]) => name === "queue" || name.startsWith("waiting"))),
};

/** Which of the three steps is being told: the one that fills more of the stage. */
export const stepAt = (progress: number) => CHANGES.filter(([from, to]) => progress >= (from + to) / 2).length;

/**
 * Where each step is, in heights of the stage: 0 in it, 1 under it, -1 over it.
 * They go up like one strip: the next one comes from below as the other leaves,
 * so the stage is never empty and two texts are never over each other.
 */
export function placesAt(progress: number): readonly number[] {
  const gone = CHANGES.reduce((sum, [from, to]) => sum + ease(progress, from, to), 0);
  return [0, 1, 2].map((step) => clamp(step - gone, -1, 1));
}

/** What is drawn follows the scroll with a little delay and never faster than this, so that a jump of the wheel is not a jump of the press. The scroll itself is the browser's. */
const LAG = 160;
const FASTEST = 0.0009;

/** The progress to draw next, `elapsed` milliseconds after `shown`, on the way to `target`. */
export function follow(shown: number, target: number, elapsed: number): number {
  const step = clamp((target - shown) * (1 - Math.exp(-elapsed / LAG)), -elapsed * FASTEST, elapsed * FASTEST);
  return Math.abs(target - shown - step) <= 0.001 ? target : shown + step;
}
