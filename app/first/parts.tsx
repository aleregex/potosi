"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { DESK_COLUMNS, Footer, Header, PLACE_PATH, useCameFrom } from "@/app/ui/frame";
import { Chevron, Mark, type MarkName } from "@/app/ui/icons";
import { TestBand } from "@/app/ui/network-bar";
import { BUTTON, BUTTON_SHAPE, OneProblem } from "./action-button";
import { useGo, useInSheet } from "./sheet";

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
  /** Sections under all of it, over the whole width of the page. Only on a page of its own. */
  after?: ReactNode;
  /** Where the button at the top leads. "room": to the room the visitor came from. */
  back?: "room" | (string & {});
  gap?: string;
}

/** What a screen says: a page of its own, or only its words, documents and buttons when a sheet holds it. */
export function Screen(parts: Parts) {
  return useInSheet() === null ? <DeskScreen {...parts} /> : <SheetParts {...parts} />;
}

function SheetParts({ intro, children, outro, actions, more }: Parts) {
  return (
    <div className="flex flex-col gap-4">
      {intro}
      {children}
      {outro}
      {actions === undefined ? null : (
        <div className="flex flex-col gap-2.5">
          <OneProblem>{actions}</OneProblem>
        </div>
      )}
      {more}
    </div>
  );
}

/** The frame of every page here: the header, what went wrong while reading, and the foot. `leaves` is false where the page itself has the way out of the account. */
export function Page({ children, gap = "gap-4", leaves = true }: { children: ReactNode; gap?: string; leaves?: boolean }) {
  const { copy } = useCopy();
  const { readProblem, mode } = usePotosi();
  return (
    <>
    <TestBand />
    <div className="mx-auto w-full max-w-[440px] leading-[1.3] lg:max-w-[1200px]">
      {/* The band above takes one line of the window. */}
      <div className={`flex ${mode === "mainnet" ? "min-h-svh" : "min-h-[calc(100svh-2rem)]"} flex-col p-5 lg:min-h-0 lg:gap-4 lg:px-10 lg:pb-[clamp(48px,9vh,96px)] ${gap}`}>
        <Header />
        {readProblem === null ? null : (
          <p role="alert" data-testid="first-read-problem" className="border border-edge bg-surface px-3 py-2 text-note">
            {copy.common.readFailed}
          </p>
        )}
        {children}
      </div>
    </div>
    <Footer leaves={leaves} />
    </>
  );
}

/**
 * One of the first screens. On a phone and on a tablet it is one column:
 * `intro`, `children`, `outro` and, right under them, `actions`. From `lg` on it is a desk: the words and the buttons at the left,
 * the documents (`children`) at the right, a little larger as the window grows,
 * and the foot follows them instead of the bottom of the window. `more` is what
 * comes after the buttons on a phone and under the documents on a desk, and `after`
 * goes under both columns. The order of the page is the same
 * in both, so the keyboard goes headline, documents, buttons.
 */
function DeskScreen({ intro, children, outro, actions, more, after, back, gap = "gap-4" }: Parts) {
  const { copy } = useCopy();
  const room = useCameFrom();
  const target = back === "room" ? room : back;
  // With sections under both columns the words scroll away with the page: held in place, the sections would pass over them.
  const stays = after === undefined ? "desk:sticky desk:top-10" : "";
  const named = (["account", "bonds", "dollars"] as const).find((one) => PLACE_PATH[one] === target);
  return (
    <Page gap={gap}>
      <main
        className={`flex flex-1 flex-col ${DESK_COLUMNS} lg:min-h-[58vh] lg:flex-none ${more === undefined ? "lg:grid-rows-[var(--intro-height,auto)_1fr]" : "lg:grid-rows-[var(--intro-height,auto)_auto_1fr]"} lg:gap-y-0 lg:pt-(--desk-top) ${gap}`}
      >
        <div ref={measured} className={`contents lg:col-start-1 lg:row-start-1 lg:row-end-[var(--intro-end,2)] lg:flex lg:flex-col lg:gap-5 lg:self-start ${stays}`}>
          {target === undefined ? null : (
            <Link href={target} className="-my-1 inline-flex min-h-11 w-fit items-center gap-1.5 border border-edge bg-surface px-3 text-small font-medium hover:bg-desk" data-testid="back">
              <Chevron className="rotate-90" />
              {named === undefined ? copy.header.back : copy.header.places[named]}
            </Link>
          )}
          {intro}
        </div>
        {children === undefined ? null : (
          <div data-testid="documents" className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-5 lg:self-start lg:[zoom:var(--paper-scale)]">
            {children}
          </div>
        )}
        {outro === undefined && actions === undefined ? null : (
          <div
            className={`contents lg:col-start-1 lg:row-start-2 lg:flex lg:flex-col lg:gap-7 lg:self-start ${more === undefined ? "" : "lg:row-span-2"} ${after === undefined ? "desk:sticky desk:top-[calc(2.5rem+var(--intro-height,0px))]" : ""} ${outro ? "lg:pt-5" : "lg:pt-7"}`}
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
        {after === undefined ? null : <div className="mt-6 flex flex-col gap-9 max-lg:order-2 lg:col-span-2 lg:row-start-3 lg:mt-16 lg:gap-16">{after}</div>}
      </main>
    </Page>
  );
}

export function Title({ children, large = false }: { children: ReactNode; large?: boolean }) {
  // In a sheet it leaves room for the button that closes it.
  if (useInSheet() !== null) {
    return (
      <h2 data-testid="sheet-title" className="pr-11 font-serif text-title font-semibold leading-[1.15]">
        {children}
      </h2>
    );
  }
  return <h1 className={`text-wrap font-serif font-semibold leading-[1.15] lg:text-balance ${large ? "text-[30px] lg:text-[clamp(50px,3.3vw,62px)] lg:leading-[1.08] lg:tracking-[-0.01em]" : "text-[28px] lg:text-[clamp(38px,2.5vw,48px)] lg:leading-[1.12]"}`}>{children}</h1>;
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
  return (
    <div className={`flex items-baseline justify-between gap-3 ${size}`}>
      <span className="text-muted">{label}</span>
      <span className={`numeric whitespace-nowrap text-right ${figure}`} data-testid={testId} title={title}>
        {children}
      </span>
    </div>
  );
}

export const Hairline = ({ className = "my-1.5" }: { className?: string }) => <div aria-hidden="true" className={`shrink-0 border-t border-line ${className}`} />;

/** How something ended, before its title: the sign and the words, one under the other, or side by side on a desk. */
export function Ending({ mark, children }: { mark: MarkName; children: ReactNode }) {
  const inSheet = useInSheet() !== null;
  return (
    <div className={`flex flex-col gap-4 ${inSheet ? "items-center pt-3 text-center [&_h2]:pr-0" : "lg:flex-row lg:items-center lg:gap-5"}`}>
      <Mark name={mark} className="size-14 lg:size-16" />
      {children}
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
export function NetworkLink({ href, children, testId }: { href: string; children: ReactNode; testId?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" data-testid={testId} className={`${BUTTON_SHAPE} ${BUTTON.plain}`}>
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

/** What few people need, folded under one quiet word. */
export function Details({ children }: { children: ReactNode }) {
  const { copy } = useCopy();
  return (
    <details data-testid="details">
      <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 px-3 text-small font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden" data-testid="details-open">
        {copy.amount.details}
        <Chevron />
      </summary>
      <div className="flex flex-col gap-2.5 pt-1 text-small leading-[1.45] text-muted">{children}</div>
    </details>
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
export function Waiting({ children, blocks }: { children?: ReactNode; blocks?: ReactNode }) {
  const { copy } = useCopy();
  const { readProblem, refresh } = usePotosi();
  return (
    <Screen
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
