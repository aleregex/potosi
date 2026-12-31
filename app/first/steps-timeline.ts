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
    const way = ease(t, 0.13 + index * 0.059, 0.4 + index * 0.064);
    const angle = (mix(-150, stop, way) * Math.PI) / 180;
    return [
      `orbiting-${index}`,
      { x: ORBIT.rx * Math.cos(angle), y: ORBIT.ry * Math.sin(angle), rotate: mix(-25, 5, way), scale: mix(0.35, 1, way) * mix(0.75, 1.15, index / 8), opacity: ease(t, 0.1 + index * 0.059, 0.19 + index * 0.059) },
    ];
  });
  return {
    ...Object.fromEntries(coins),
    held: { y: mix(4, 0, ease(t, 0, 0.3)), rotate: -3, scale: mix(0.84, 1, ease(t, 0, 0.25)), opacity: ease(t, 0, 0.24) },
    ring: { opacity: ease(t, 0.06, 0.35) },
    sun: { rotate: mix(-18, 0, t), opacity: ease(t, 0.1, 0.33) },
    moon: { opacity: ease(t, 0.35, 0.65) },
  };
}

/** The bond is put away in the arch, dollars come out beside it, and at the end they are in the middle alone. */
function keep(t: number): Poses {
  const kept = ease(t, 0.015, 0.17);
  const aside = ease(t, 0.2, 0.39);
  const out = ease(t, 0.32, 0.51);
  const leave = ease(t, 0.73, 0.91);
  const middle = ease(t, 0.7, 0.96);
  return {
    // The arch and the bond in it move as one, so the bond never leaves its shelf.
    niche: { x: mix(0, -23, aside), scale: mix(1, 0.76, aside) * mix(1, 0.87, leave), opacity: 1 - leave },
    kept: { y: mix(-3, 0, kept), rotate: mix(-4, 1.5, kept), scale: mix(0.78, 1, kept), opacity: ease(t, 0.015, 0.13) },
    exchange: { opacity: ease(t, 0.36, 0.5) * (1 - ease(t, 0.7, 0.77)) },
    dollars: { x: mix(mix(-7, 23, out), 0, middle), rotate: mix(-6, -3, out), scale: mix(mix(0.54, 0.66, out), 1.07, middle), opacity: ease(t, 0.32, 0.48) },
  };
}

/** Every drawing at `progress`. */
export const posesAt = (progress: number): Poses => ({
  ...press(part(progress, 0.015, 0.29)),
  ...orbit(part(progress, 0.37, 0.6)),
  ...keep(part(progress, 0.71, 0.94)),
  "to-orbit": { opacity: ease(progress, 0.335, 0.38) },
  "to-arch": { opacity: ease(progress, 0.665, 0.71) },
});

/**
 * The three scenes without movement, each at the moment that tells it whole:
 * the coins beside the press and the bond out of it, every coin on its path,
 * and the bond in its arch with the dollars beside it.
 */
export const STILL: Poses = {
  ...posesAt(1),
  ...press(1),
  ...Object.fromEntries(Object.entries(press(0)).filter(([name]) => name === "queue" || name.startsWith("waiting"))),
  ...keep(0.6),
};

/** Which of the three steps is being told. */
export const stepAt = (progress: number): 0 | 1 | 2 => (progress < 0.34 ? 0 : progress < 0.67 ? 1 : 2);

/** In a row: how much of each scene is there. What was told stays. */
export const shownAt = (progress: number) => [1, ease(progress, 0.345, 0.38), ease(progress, 0.675, 0.71)] as const;

/** One at a time: how much of each step is there. One is gone before the next one comes, so two texts are never over each other. */
export const turnsAt = (progress: number) => [1 - ease(progress, 0.3, 0.335), ease(progress, 0.345, 0.38) * (1 - ease(progress, 0.635, 0.665)), ease(progress, 0.675, 0.71)] as const;

/** What is drawn follows the scroll with a little delay and never faster than this, so that a jump of the wheel is not a jump of the press. The scroll itself is the browser's. */
const LAG = 200;
const FASTEST = 0.00048;

/** The progress to draw next, `elapsed` milliseconds after `shown`, on the way to `target`. */
export function follow(shown: number, target: number, elapsed: number): number {
  const step = clamp((target - shown) * (1 - Math.exp(-elapsed / LAG)), -elapsed * FASTEST, elapsed * FASTEST);
  return Math.abs(target - shown - step) <= 0.001 ? target : shown + step;
}
