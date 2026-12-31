"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { DESK_COLUMNS, Footer, Header, TitlePlaceProvider, useTitlePlace, type Back } from "@/app/ui/frame";
import { Chevron, Mark, type MarkName } from "@/app/ui/icons";
import { TestBand } from "@/app/ui/network-bar";
import { BUTTON, BUTTON_SHAPE, OneProblem } from "./action-button";
import { useGo, useInSheet } from "./sheet";
import { SheetHead, StepBack } from "./shell";

/**
 * Tells the grid how tall the headline is. With that the headline and the
 * buttons under it stay in view together while longer documents scroll by.
 * Until it is known, or without it, they are only one above the other.
 */
function measured(intro: HTMLElement | null) {
  const desk = intro?.parentElement;
  if (!intro || !desk || typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(() => {
    desk.style.setProperty("--intro-height", `${intro.getBoundingClientRect().height}px`);
    desk.style.setProperty("--intro-end", "-1");
  });
  observer.observe(intro);
  return () => observer.disconnect();
}

interface Parts {
  intro: ReactNode;
  children?: ReactNode;
  outro?: ReactNode;
  actions?: ReactNode;
  more?: ReactNode;
  /** Where the way back in the header leads. */
  back?: Back;
  gap?: string;
}

/** What a screen says: a page of its own, or only its words, documents and buttons when a sheet holds it. */
export function Screen(parts: Parts) {
  return useInSheet() === null ? <DeskScreen {...parts} /> : <SheetParts {...parts} />;
}

function SheetParts({ intro, children, outro, actions, more }: Parts) {
  // Apart from each other 24px; what belongs together is closer, inside each part.
  return (
    <div className="flex flex-col gap-6">
      {intro}
      {children}
      {outro}
      {actions === undefined ? null : (
        <SheetFoot free={more !== undefined}>
          <OneProblem>{actions}</OneProblem>
        </SheetFoot>
      )}
      {more}
    </div>
  );
}

/** The frame of every page here: the header, what went wrong while reading, and the foot. `bare` leaves out the line under the header, and `outside` keeps the light and the language in it with an account too. */
export function Page({ children, back, bare = false, outside = false, gap = "gap-4" }: { children: ReactNode; back?: Back; bare?: boolean; outside?: boolean; gap?: string }) {
  const { copy } = useCopy();
  const { readProblem, mode } = usePotosi();
  /** The middle of the header, on a page with a way back: its title goes there. */
  const [titlePlace, setTitlePlace] = useState<HTMLElement | null>(null);
  return (
    <TitlePlaceProvider value={titlePlace}>
    <TestBand />
    <div className="mx-auto w-full max-w-[440px] leading-[1.3] lg:max-w-[1200px]">
      {/* The band above takes one line of the window, and under one of the three places there is room for the bar. */}
      <div className={`flex ${mode === "mainnet" ? "min-h-[calc(100svh-var(--bar))]" : "min-h-[calc(100svh-2rem-1px-var(--bar))]"} flex-col p-5 lg:min-h-0 lg:gap-4 lg:px-10 lg:pb-[clamp(48px,9vh,96px)] ${gap}`}>
        <Header back={back} bare={bare} outside={outside} titlePlace={setTitlePlace} />
        {readProblem === null ? null : (
          <p role="alert" data-testid="first-read-problem" className="border border-edge bg-surface px-3 py-2 text-note">
            {copy.common.readFailed}
          </p>
        )}
        {children}
      </div>
    </div>
    <Footer />
    </TitlePlaceProvider>
  );
}

/**
 * One of the first screens. On a phone and on a tablet it is one column:
 * `intro`, `children`, `outro` and, right under them, `actions`. From `lg` on it is a desk: the words and the buttons at the left,
 * the documents (`children`) at the right, a little larger as the window grows,
 * and the foot follows them instead of the bottom of the window. `more` is what
 * comes after the buttons on a phone and under the documents on a desk. The order of the page is the same
 * in both, so the keyboard goes headline, documents, buttons.
 */
function DeskScreen({ intro, children, outro, actions, more, back, gap = "gap-4" }: Parts) {
  return (
    <Page gap={gap} back={back}>
      <main
        className={`flex flex-1 flex-col ${DESK_COLUMNS} lg:min-h-[58vh] lg:flex-none ${more === undefined ? "lg:grid-rows-[var(--intro-height,auto)_1fr]" : "lg:grid-rows-[var(--intro-height,auto)_auto_1fr]"} lg:gap-y-0 lg:pt-(--desk-top) ${gap}`}
      >
        <div ref={measured} className="contents lg:col-start-1 lg:row-start-1 lg:row-end-[var(--intro-end,2)] lg:flex lg:flex-col lg:gap-5 lg:self-start desk:sticky desk:top-10">
          {intro}
        </div>
        {children === undefined ? null : (
          <div data-testid="documents" className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-5 lg:self-start lg:[zoom:var(--paper-scale)]">
            {children}
          </div>
        )}
        {outro === undefined && actions === undefined ? null : (
          <div
            className={`contents lg:col-start-1 lg:row-start-2 lg:flex lg:flex-col lg:gap-7 lg:self-start desk:sticky desk:top-[calc(2.5rem+var(--intro-height,0px))] ${more === undefined ? "" : "lg:row-span-2"} ${outro ? "lg:pt-5" : "lg:pt-7"}`}
          >
            {outro}
            {actions === undefined ? null : <div className="mt-1 flex flex-col gap-2.5 lg:mt-0 lg:max-w-[360px]">
                <OneProblem>{actions}</OneProblem>
              </div>}
          </div>
        )}
        {more === undefined ? null : (
          <div className="contents lg:col-start-2 lg:row-start-3 lg:flex lg:flex-col lg:gap-5 lg:self-start lg:pt-5 lg:[zoom:var(--paper-scale)]">{more}</div>
        )}
      </main>
    </Page>
  );
}

/** `onBack`: the title is of a step, and there is one before it. */
export function Title({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  const inSheet = useInSheet() !== null;
  const inHeader = useTitlePlace();
  if (inSheet) {
    return (
      <SheetHead onBack={onBack}>
        {children}
      </SheetHead>
    );
  }
  // A page with a way back has one title, in the middle of its header, and none under it.
  if (inHeader !== null && onBack === undefined) return createPortal(<h1 className="truncate text-body font-semibold leading-tight lg:text-lead">{children}</h1>, inHeader);
  const title = <h1 className="text-wrap font-serif text-[28px] font-semibold leading-[1.15] lg:text-balance lg:text-[clamp(38px,2.5vw,48px)] lg:leading-[1.12]">{children}</h1>;
  return onBack === undefined ? (
    title
  ) : (
    <div className="flex items-center gap-1">
      <StepBack onBack={onBack} />
      {title}
    </div>
  );
}

/** The sentence under a title. */
export const Lead = ({ children, testId, ...data }: { children: ReactNode; testId?: string; "data-lacks"?: string }) => <p data-testid={testId} {...data} className="text-body leading-[1.45] text-muted lg:text-[clamp(17px,0.95vw,19px)] lg:text-pretty">{children}</p>;

/** A sheet of paper. `flat` leaves out its frame inside a sheet, which already has one. `hash` names the transaction a receipt is of. */
export function Document({ children, gap = "gap-1.5", testId, flat = false, hash }: { children: ReactNode; gap?: string; testId?: string; flat?: boolean; hash?: string }) {
  const inSheet = useInSheet() !== null;
  if (flat && inSheet) {
    return (
      <section data-testid={testId} data-hash={hash} className={`flex flex-col ${gap}`}>
        {children}
      </section>
    );
  }
  return (
    <section data-testid={testId} data-hash={hash} className={`relative flex flex-col border border-edge bg-surface px-4 py-3.5 lg:px-6 lg:py-[18px] ${gap}`}>
      {children}
    </section>
  );
}

/** The paper with the double frame of a certificate: what the visitor has. */
export function Certificate({ children, testId = "certificate" }: { children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="border border-edge bg-surface p-[3px]">
      <div className="relative flex flex-col gap-1.5 border border-edge px-4 py-4 lg:px-5 lg:py-5">{children}</div>
    </section>
  );
}

export function Caps({ children, as: Tag = "p" }: { children: ReactNode; as?: "p" | "h2" }) {
  return <Tag className="caps">{children}</Tag>;
}

/** What something is, and its figure at the right. The figure never breaks in two. */
export function Line({ label, children, testId, title, size = "text-body", figure = "font-medium" }: { label: string; children: ReactNode; testId?: string; title?: string; size?: string; figure?: string }) {
  // In a sheet, which is narrow, a long pair is written smaller: neither side goes to a second line.
  const length = label.length + (typeof children === "string" ? children.length : 0);
  const fit = useInSheet() === null || length <= 32 ? size : length <= 38 ? "text-small" : "text-note";
  return (
    <div className={`flex items-baseline justify-between gap-3 ${fit}`}>
      <span className={`text-muted ${length <= 44 ? "whitespace-nowrap" : ""}`}>{label}</span>
      <span className={`numeric whitespace-nowrap text-right ${figure}`} data-testid={testId} title={title}>
        {children}
      </span>
    </div>
  );
}

/** Lines that belong together, in one box with a hairline between them. Its frame is a hairline too: the dark one is for what can be typed in or pressed. */
export const Rows = ({ children, testId, as: Tag = "div" }: { children: ReactNode; testId?: string; as?: "div" | "dl" | "ul" }) => (
  <Tag data-testid={testId} className="divide-y divide-line border border-line bg-surface empty:hidden [&>*]:min-h-[52px] [&>*]:items-center [&>*]:px-4 [&>*]:py-2.5">
    {children}
  </Tag>
);

/** The one figure that a sheet is about, in the middle over its rows. */
export const Main = ({ label, children, testId, tone = "" }: { label: ReactNode; children: string; testId?: string; tone?: string }) => (
  <p className="flex flex-col gap-2 text-center">
    <span className="text-small text-muted">{label}</span>
    <BigFigure testId={testId} tone={tone}>
      {children}
    </BigFigure>
  </p>
);
/** Smaller for a longer one, whose unit counts for less: it stays in one line on a phone, also with a sign beside it. */
const figureSize = (length: number) => (length <= 11 ? "text-[40px]" : length <= 14 ? "text-[32px]" : length <= 17 ? "text-[26px]" : length <= 22 ? "text-[20px]" : "text-[16px]");
const UNIT = 0.6;

/** The one strong figure: the number, and after it a smaller unit when it has one. The two never part. */
export function BigFigure({ children, testId, title, tone = "" }: { children: string; testId?: string; title?: string; tone?: string }) {
  const cut = children.lastIndexOf(" ");
  const number = cut < 0 ? children : children.slice(0, cut);
  const unit = cut < 0 ? "" : children.slice(cut + 1);
  return (
    <span className={`numeric whitespace-nowrap font-semibold leading-[1.1] tracking-[-0.02em] ${figureSize(number.length + (unit.length + 1) * UNIT)} ${tone}`} data-testid={testId} title={title}>
      {number}
      {unit === "" ? null : <span className="text-[0.6em]">{`\u00a0${unit}`}</span>}
    </span>
  );
}

export const Hairline = ({ className = "my-1.5" }: { className?: string }) => <div aria-hidden="true" className={`shrink-0 border-t border-line ${className}`} />;

/** How something ended: the sign and the title, one under the other, or side by side on a desk. In a sheet only the title is its head: the sign goes beside the figure (Outcome in shell.tsx). */
export function Ending({ mark, children }: { mark: MarkName; children: ReactNode }) {
  if (useInSheet() !== null) return <Title>{children}</Title>;
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-5">
      <Mark name={mark} className="size-14 lg:size-16" />
      <Title>{children}</Title>
    </div>
  );
}

/** One word in a frame: green when something was delivered, red when it was refused. */
export function Stamp({ children, tone }: { children: ReactNode; tone: "positive" | "danger" }) {
  return (
    <p
      data-testid="stamp"
      className={`shrink-0 border px-2 py-0.5 font-mono text-caps font-medium uppercase leading-normal tracking-[0.08em] ${
        tone === "positive" ? "border-positive text-positive" : "border-danger text-danger"
      }`}
    >
      {children}
    </p>
  );
}

/** Two columns of a receipt: names and what they are. */
export function Entries({ rows }: { rows: Array<{ label: string; value: ReactNode; testId?: string }> }) {
  return (
    <dl className="grid grid-cols-[92px_1fr] gap-y-1.5 text-body">
      {rows.map(({ label, value, testId }) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd data-testid={testId} className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const Figure = ({ children }: { children: ReactNode }) => <span className="numeric font-medium">{children}</span>;

interface Way {
  href: string;
  look: keyof typeof BUTTON;
  children: ReactNode;
  testId?: string;
}

/** A way on that looks like a button. In a sheet it is one: the next thing opens in the same sheet. */
export function ButtonLink(way: Way) {
  const { href, look, children, testId } = way;
  return useInSheet() === null ? (
    <Link href={href} data-testid={testId} className={`${BUTTON_SHAPE} ${BUTTON[look]}`}>
      {children}
    </Link>
  ) : (
    <SheetButton {...way} />
  );
}

function SheetButton({ href, look, children, testId }: Way) {
  const go = useGo();
  return (
    <button type="button" data-testid={testId} className={`${BUTTON_SHAPE} ${BUTTON[look]}`} onClick={() => go(href)}>
      {children}
    </button>
  );
}

/** A public explorer, in a tab of its own: a quiet line of words, for whoever wants to check. */
export function NetworkLink({ href, children, testId, fits = false }: { href: string; children: ReactNode; testId?: string; /** Beside something else: only as wide as its words, and in line with what is over it. */ fits?: boolean }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" data-testid={testId} className={fits ? "inline-flex min-h-11 items-center gap-1.5 text-left text-small font-medium text-muted hover:text-ink" : `${BUTTON_SHAPE} ${BUTTON.plain}`}>
      {children}
      <span aria-hidden="true">↗</span>
    </a>
  );
}

/** The part of a page that opens: it looks like a button, with a mark that turns. */
export function OpenLine({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <summary className={`flex min-h-11 w-fit list-none items-center gap-2 border border-edge bg-surface px-3 text-small font-medium hover:bg-desk [&::-webkit-details-marker]:hidden ${className}`}>
      <span>{children}</span>
        <Chevron />
    </summary>
  );
}

/** A question or a title, and its answer one press away. Several of them make a list. */
export function Fold({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <details data-testid={testId}>
      <summary className="flex min-h-12 list-none items-center justify-between gap-3 px-4 py-2 text-body font-medium outline-offset-[-3px] hover:bg-desk lg:px-5 [&::-webkit-details-marker]:hidden">
        {title}
        <Chevron />
      </summary>
      <div className="flex flex-col gap-2.5 px-4 pb-4 pt-1 text-small leading-[1.5] text-muted lg:px-5">{children}</div>
    </details>
  );
}
export const Folds = ({ children }: { children: ReactNode }) => <div className="divide-y divide-line border border-edge bg-surface">{children}</div>;

/** The main button of a sheet and the line over it. While the rest scrolls it stays at the foot, in view. `free`: more comes after it, and it scrolls too. */
export function SheetFoot({ children, free = false }: { children: ReactNode; free?: boolean }) {
  const inSheet = useInSheet() !== null && !free;
  return (
    <div
      data-testid="sheet-foot"
      data-foot={inSheet || undefined}
      className={`flex flex-col gap-3 ${
        inSheet
          ? "sticky bottom-0 z-[5] -mx-(--sheet-side) bg-surface px-(--sheet-side) pb-(--sheet-foot) before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-4 before:bg-linear-to-t before:from-surface before:to-transparent"
          : ""
      }`}
    >
      {children}
    </div>
  );
}

export function Note({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-center text-note leading-[1.4] text-muted lg:text-pretty lg:text-left ${className}`}>{children}</p>;
}

/** A link inside a document. */
export const INLINE_LINK = "underline underline-offset-2 hover:text-positive";

/** A grey block in the place of something that is being read. */
export const Block = ({ className }: { className: string }) => <span aria-hidden="true" className={`block bg-line motion-safe:animate-pulse ${className}`} />;

/** Shown while the visitor's account is being read. Never a figure that is not known. */
export function Waiting({ children, blocks, back }: { children?: ReactNode; blocks?: ReactNode; back?: Back }) {
  const { copy } = useCopy();
  const { readProblem, refresh } = usePotosi();
  return (
    <Screen
      back={back}
      intro={
        <>
          <p role="status" className="text-body text-muted">
            {readProblem === null ? copy.common.loading : copy.errors.NetworkUnavailable}
          </p>
          {readProblem === null ? (
            <>
              <Block className="h-12 w-3/5" />
              <Block className="h-5 w-2/5" />
            </>
          ) : (
            <button type="button" onClick={refresh} className={`${BUTTON_SHAPE} ${BUTTON.outlined}`}>
              {copy.common.retry}
            </button>
          )}
          {children}
        </>
      }
    >
      {readProblem === null
        ? (blocks ?? (
            <div className="flex flex-col gap-3 border border-edge bg-surface p-4">
              <Block className="h-5 w-1/2" />
              <Block className="h-5 w-3/4" />
              <Block className="h-14 w-full" />
            </div>
          ))
        : null}
    </Screen>
  );
}
