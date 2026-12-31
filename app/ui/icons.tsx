import type { ReactNode } from "react";

/**
 * Every drawing of the app that is not a picture. They speak the language of
 * the mark: straight strokes of one width, cut square at the ends, and its two
 * pillars wherever something is kept in Potosí. A drawing says nothing by
 * itself: it goes beside a word, or its button has a name.
 */
const Icon = ({ children, className = "size-5", box = 24, stroke = 2 }: { children: ReactNode; className?: string; box?: number; stroke?: number }) => (
  <svg viewBox={`0 0 ${box} ${box}`} aria-hidden="true" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="square" strokeLinejoin="miter">
    {children}
  </svg>
);

const DRAWN = {
  back: <path d="M11 5l-7 7 7 7M5 12h15" />,
  buy: <path d="M12 5v14M5 12h14" />,
  // Dollars come out of the tray, and go back into it.
  get: <path d="M12 3v11M7.5 10.5L12 15l4.5-4.5M4 16v5h16v-5" />,
  giveBack: <path d="M12 15V4M7.5 7.5L12 3l4.5 4.5M4 16v5h16v-5" />,
  sell: <path d="M5 12h14" />,
  // Dollars go to somebody else, or arrive from them.
  send: <path d="M6 18L18 6M9 6h9v9" />,
  receive: <path d="M18 6L6 18M15 18H6V9" />,
  // What was lent and what is given back.
  loan: <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />,
  // A bill.
  dollars: <path d="M3 6h18v12H3zM10 10h4v4h-4z" />,
  // The two pillars, and an arrow that goes in or out.
  deposit: <path d="M4 4v16M9 4v16M21 12h-7M17 8.5L13.5 12l3.5 3.5" />,
  withdraw: <path d="M4 4v16M9 4v16M13 12h7M17 8.5l3.5 3.5-3.5 3.5" />,
  // A certificate with its seal.
  bonds: <path d="M12 17H4V4h16v8M8 8h8M8 12h3M15 15h5v6l-2.5-2-2.5 2z" />,
  // A list with its marks.
  activity: <path d="M4 6h1M10 6h10M4 12h1M10 12h10M4 18h1M10 18h10" />,
  yield: <path d="M5 20v-4M12 20v-9M19 20V4" strokeWidth="4" />,
  exit: <path d="M13 4H4v16h9M10 12h10M17 8.5l3.5 3.5-3.5 3.5" />,
  account: <path d="M4 6h16v13H4zM14 11h6v3h-6z" />,
  // A wallet with its clasp, and a finger's print: arches of one stroke, square like the rest.
  wallet: <path d="M4 8V5h13v3M4 8h16v12H4zM14 12h6v4h-6z" />,
  fingerprint: <path d="M4 10V8a8 5 0 0 1 16 0v3M4 14v3M8 20v-9a4 3 0 0 1 8 0v4M16 19v1M12 12v9M20 15v2" />,
  home: <path d="M4 11l8-7 8 7v9H4zM12 20v-5" />,
  proof: <path d="M4 4h16v16H4zM8 12l3 3 5-6" />,
  profile: <path d="M8 4h8v7H8zM4 20v-5h16v5" />,
  check: <path d="M4 13l5 5L20 6" strokeWidth="3" />,
  // Pages to read, and the tools.
  read: <path d="M4 5h16v14H4zM12 5v14" />,
  tools: <path d="M4 7h16M4 12h16M4 17h9" />,
  breakIt: <path d="M4 4h16v16H4zM12 4l-3 6 5 3-3 7" />,
  how: <path d="M4 4h16v16H4zM12 11v5M12 7.5v.5" />,
  // The settings: a cog with its teeth cut square, and what is in it.
  settings: <path d="M10 3h4v3l2 1 2.6-1.5 2 3.4L18 10.5v3l2.6 1.6-2 3.4L16 17l-2 1v3h-4v-3l-2-1-2.6 1.5-2-3.4L6 13.5v-3L3.4 8.9l2-3.4L8 7l2-1zM10.5 10.5h3v3h-3z" />,
  // One place, and the two it goes on to.
  share: <path d="M4 10h4v4H4zM16 4h4v4h-4zM16 16h4v4h-4zM8.5 11L15.5 7M8.5 13l7 4" />,
  copy: <path d="M9 9h11v11H9zM15 9V4H4v11h5" />,
  day: <path d="M8 8h8v8H8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M19 5l-1 1M6 18l-1 1" />,
  night: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />,
  language: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18" />
    </>
  ),
} as const;

export type IconName = keyof typeof DRAWN;

export const Glyph = ({ name, className }: { name: IconName; className?: string }) => <Icon className={className}>{DRAWN[name]}</Icon>;

/** Google's letter in its four colours, for the button that opens its window. The one drawing here that is not of one ink. */
export const GoogleLetter = ({ className = "size-5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${className}`} fill="none" strokeWidth="4.4">
    <path d="M18.6 5.9A9 9 0 0 0 4.2 7.6" stroke="#ea4335" />
    <path d="M4.2 7.6a9 9 0 0 0 0 8.8" stroke="#fbbc05" />
    <path d="M4.2 16.4a9 9 0 0 0 13.6 2.5" stroke="#34a853" />
    <path d="M17.8 18.9A9 9 0 0 0 21 12h-9" stroke="#4285f4" />
  </svg>
);

const SMALL = { box: 12, stroke: 1.75 } as const;

/** Beside what opens. Inside a `<summary>` it turns when the part is open. */
export const Chevron = ({ className = "" }: { className?: string }) => (
  <Icon {...SMALL} className={`size-3 motion-safe:transition-transform [[open]>summary>&]:rotate-180 ${className}`}>
    <path d="M2 4l4 4 4-4" />
  </Icon>
);

/** At the end of a row that leads somewhere. */
export const Next = ({ className = "" }: { className?: string }) => (
  <Icon {...SMALL} className={`size-3 ${className}`}>
    <path d="M4 2l4 4-4 4" />
  </Icon>
);

export const Cross = () => (
  <Icon {...SMALL} className="size-3.5">
    <path d="M2 2l8 8M10 2L2 10" />
  </Icon>
);

/** By day it offers the night, and by night the day. The page's light picks which one shows, so it is right before any script runs. */
export const Light = () => (
  <>
    <Glyph name="night" className="size-[18px] dark:hidden" />
    <Glyph name="day" className="hidden size-[18px] dark:block" />
  </>
);

const MARKS = {
  done: { tone: "text-positive", path: "M13 25l8 8 15-17" },
  /** Somebody thought it over: nothing went wrong. */
  cancelled: { tone: "text-ink", path: "M15 24h18" },
  failed: { tone: "text-danger", path: "M16 16l16 16M32 16L16 32" },
} as const;
export type MarkName = keyof typeof MARKS;

/** How something ended, in a thin ring: drawn stroke by stroke, and simply there for whoever asked for less motion. */
export const Mark = ({ name, className = "size-16" }: { name: MarkName; className?: string }) => (
  <svg viewBox="0 0 48 48" aria-hidden="true" data-testid="mark" data-mark={name} className={`shrink-0 ${MARKS[name].tone} ${className}`} fill="none" strokeLinecap="square" strokeLinejoin="miter">
    <circle cx="24" cy="24" r="22.5" stroke="currentColor" strokeWidth="2.4" />
    <path d={MARKS[name].path} stroke="currentColor" strokeWidth="3" pathLength="1" strokeDasharray="1" className="animate-draw" />
  </svg>
);

/** The mark of the brand being struck: its pillars rise one after the other, and then the letter. Still and whole for whoever asked for less motion. */
export const Striking = ({ className = "h-16 w-[50px]" }: { className?: string }) => (
  <svg viewBox="0 0 44 56" aria-hidden="true" data-testid="striking" className={`shrink-0 ${className}`} fill="none">
    <g className="text-line" stroke="currentColor" strokeWidth="8">
      <path d="M8 2v52M20 2v52" />
      <path d="M24 12H29C38.5 12 38.5 31 29 31H24" />
    </g>
    <rect x="4" y="2" width="8" height="52" fill="currentColor" className="origin-bottom [transform-box:fill-box] animate-strike" />
    <rect x="16" y="2" width="8" height="52" fill="currentColor" className="origin-bottom [transform-box:fill-box] animate-strike [animation-delay:180ms]" />
    <path d="M24 12H29C38.5 12 38.5 31 29 31H24" stroke="currentColor" strokeWidth="8" pathLength="1" strokeDasharray="1" className="animate-strike-letter" />
  </svg>
);

/** What is being waited for: the pillars of the mark, rising in turn. Whoever asked for less motion sees them still. */
export const Working = ({ className = "h-3.5" }: { className?: string }) => (
  <span aria-hidden="true" data-testid="working" className={`inline-flex shrink-0 items-end gap-[3px] ${className}`}>
    {["", "[animation-delay:150ms]", "[animation-delay:300ms]"].map((delay) => (
      <span key={delay} className={`h-full w-[3px] origin-bottom bg-current motion-safe:animate-pillar ${delay}`} />
    ))}
  </span>
);
