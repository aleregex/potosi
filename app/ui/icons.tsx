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
  buy: <path d="M12 5v14M5 12h14" />,
  // Dollars come out of the tray, and go back into it.
  get: <path d="M12 3v11M7.5 10.5L12 15l4.5-4.5M4 16v5h16v-5" />,
  giveBack: <path d="M12 15V4M7.5 7.5L12 3l4.5 4.5M4 16v5h16v-5" />,
  sell: <path d="M6 18L18 6M9 6h9v9" />,
  more: <path d="M5 11.5v1M12 11.5v1M19 11.5v1" strokeWidth="3" />,
  // The two pillars, and an arrow that goes in or out.
  deposit: <path d="M4 4v16M9 4v16M21 12h-7M17 8.5L13.5 12l3.5 3.5" />,
  withdraw: <path d="M4 4v16M9 4v16M13 12h7M17 8.5l3.5 3.5-3.5 3.5" />,
  // A certificate with its seal.
  bonds: <path d="M12 17H4V4h16v8M8 8h8M8 12h3M15 15h5v6l-2.5-2-2.5 2z" />,
  yield: <path d="M5 20v-4M12 20v-9M19 20V4" strokeWidth="4" />,
  exit: <path d="M13 4H4v16h9M10 12h10M17 8.5l3.5 3.5-3.5 3.5" />,
  account: <path d="M4 6h16v13H4zM14 11h6v3h-6z" />,
  home: <path d="M4 11l8-7 8 7v9H4zM12 20v-5" />,
  proof: <path d="M4 4h16v16H4zM8 12l3 3 5-6" />,
  menu: <path d="M4 7h16M4 12h16M4 17h9" />,
  how: <path d="M4 4h16v16H4zM12 11v5M12 7.5v.5" />,
} as const;

export type IconName = keyof typeof DRAWN;

export const Glyph = ({ name, className }: { name: IconName; className?: string }) => <Icon className={className}>{DRAWN[name]}</Icon>;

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

export const Globe = () => (
  <Icon className="size-4">
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18" />
  </Icon>
);

/** By day it offers the night, and by night the day. The page's light picks which one shows, so it is right before any script runs. */
export const Light = () => (
  <>
    <Icon className="size-[18px] dark:hidden">
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />
    </Icon>
    <Icon className="hidden size-[18px] dark:block">
      <path d="M8 8h8v8H8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M19 5l-1 1M6 18l-1 1" />
    </Icon>
  </>
);

/** What is being waited for: the pillars of the mark, rising in turn. Whoever asked for less motion sees them still. */
export const Working = ({ className = "h-3.5" }: { className?: string }) => (
  <span aria-hidden="true" data-testid="working" className={`inline-flex shrink-0 items-end gap-[3px] ${className}`}>
    {["", "[animation-delay:150ms]", "[animation-delay:300ms]"].map((delay) => (
      <span key={delay} className={`h-full w-[3px] origin-bottom bg-current motion-safe:animate-pillar ${delay}`} />
    ))}
  </span>
);
