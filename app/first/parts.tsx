"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { DESK_COLUMNS, Footer, Header, PLACE_PATH, useCameFrom } from "@/app/ui/frame";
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

/** The frame of every page here: the header, what went wrong while reading, and the foot. */
export function Page({ children, gap = "gap-4" }: { children: ReactNode; gap?: string }) {
  const { copy } = useCopy();
  const { readProblem, mode } = usePotosi();
  return (
    <>
    <TestBand />
    <div className="mx-auto w-full max-w-[440px] leading-[1.3] lg:max-w-[1200px]">
      {/* The band above takes one line of the window. */}
      <div className={`flex ${mode === "mainnet" ? "min-h-svh" : "min-h-[calc(100svh-1.75rem)]"} flex-col p-5 lg:min-h-0 lg:gap-4 lg:px-10 lg:pb-[clamp(48px,9vh,96px)] ${gap}`}>
        <Header />
        {readProblem === null ? null : (
          <p role="alert" data-testid="first-read-problem" className="border border-ink bg-surface px-3 py-2 text-[13px]">
            {copy.common.readFailed}
          </p>
        )}
        {children}
      </div>
      <div className="px-5 pb-5 lg:px-10">
        <Footer />
      </div>
    </div>
    </>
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
  const { copy } = useCopy();
  const room = useCameFrom();
  const target = back === "room" ? room : back;
  const named = (["account", "bonds", "dollars"] as const).find((one) => PLACE_PATH[one] === target);
  return (
    <Page gap={gap}>
      <main
        className={`flex flex-1 flex-col ${DESK_COLUMNS} lg:min-h-[58vh] lg:flex-none ${more === undefined ? "lg:grid-rows-[var(--intro-height,auto)_1fr]" : "lg:grid-rows-[var(--intro-height,auto)_auto_1fr]"} lg:gap-y-0 lg:pt-(--desk-top) ${gap}`}
      >
        <div ref={measured} className="contents lg:col-start-1 lg:row-start-1 lg:row-end-[var(--intro-end,2)] lg:flex lg:flex-col lg:gap-5 lg:self-start desk:sticky desk:top-10">
          {target === undefined ? null : (
            <Link href={target} className="-my-1 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-control border border-line bg-surface px-3 text-[14px] font-medium hover:border-ink" data-testid="back">
              <span aria-hidden="true">←</span>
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
            className={`contents lg:col-start-1 lg:row-start-2 lg:flex lg:flex-col lg:gap-7 lg:self-start ${more === undefined ? "" : "lg:row-span-2"} desk:sticky desk:top-[calc(2.5rem+var(--intro-height,0px))] ${outro ? "lg:pt-5" : "lg:pt-7"}`}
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

export function Title({ children, large = false }: { children: ReactNode; large?: boolean }) {
  // In a sheet it leaves room for the button that closes it.
  if (useInSheet() !== null) {
    return (
      <h2 data-testid="sheet-title" className="pr-11 font-serif text-[23px] font-semibold leading-[1.15]">
        {children}
      </h2>
    );
  }
  return <h1 className={`text-wrap font-serif font-semibold leading-[1.15] lg:text-balance ${large ? "text-[30px] lg:text-[clamp(50px,3.3vw,62px)] lg:leading-[1.08] lg:tracking-[-0.01em]" : "text-[28px] lg:text-[clamp(38px,2.5vw,48px)] lg:leading-[1.12]"}`}>{children}</h1>;
}

/** The sentence under a title. */
export const Lead = ({ children, testId, ...data }: { children: ReactNode; testId?: string; "data-lacks"?: string }) => <p data-testid={testId} {...data} className="text-[16px] leading-[1.45] text-muted lg:text-[clamp(17px,0.95vw,19px)] lg:text-pretty">{children}</p>;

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
    <section data-testid={testId} data-hash={hash} className={`relative flex flex-col rounded-form border border-ink bg-surface px-4 py-3.5 lg:px-6 lg:py-[18px] ${gap}`}>
      {children}
    </section>
  );
}

/** The paper with the double frame of a certificate: what the visitor has. */
export function Certificate({ children, testId = "certificate" }: { children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="rounded-form border border-ink bg-surface p-[3px]">
      <div className="relative flex flex-col gap-1.5 border border-ink px-4 py-4 lg:px-5 lg:py-5">{children}</div>
    </section>
  );
}

export function Caps({ children, as: Tag = "p" }: { children: ReactNode; as?: "p" | "h2" }) {
  return <Tag className="caps">{children}</Tag>;
}

/** What something is, and its figure at the right. The figure never breaks in two. */
export function Line({ label, children, testId, size = "text-[15px]", figure = "font-medium" }: { label: string; children: ReactNode; testId?: string; size?: string; figure?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${size}`}>
      <span className="text-muted">{label}</span>
      <span className={`numeric whitespace-nowrap text-right ${figure}`} data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

export const Hairline = ({ className = "my-1.5" }: { className?: string }) => <div aria-hidden="true" className={`shrink-0 border-t border-line ${className}`} />;

/** Pressed on the paper at an angle: green when something was delivered, red when it was refused. `low` keeps it off a first line that needs the width. */
export function Stamp({ children, tone, low = false }: { children: ReactNode; tone: "positive" | "danger"; low?: boolean }) {
  return (
    <p
      data-testid="stamp"
      className={`absolute right-3 ${low ? "top-[74px]" : "top-10"} -rotate-[8deg] rounded-[3px] border-2 px-2.5 py-[5px] font-mono text-[15px] font-medium uppercase leading-tight tracking-[0.12em] ${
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
    <dl className="grid grid-cols-[92px_1fr] gap-y-1.5 text-[15px]">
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

/** A public explorer, in a tab of its own. */
export function NetworkLink({ href, children, testId }: { href: string; children: ReactNode; testId?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" data-testid={testId} className={`${BUTTON_SHAPE} ${BUTTON.outlined}`}>
      {children}
      <span aria-hidden="true">↗</span>
    </a>
  );
}

/** The part of a page that opens: it looks like a button, with a mark that turns. */
export function OpenLine({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <summary className={`flex min-h-11 w-fit list-none items-center gap-2 rounded-control border border-line bg-surface px-3 text-[14px] font-medium hover:border-ink [&::-webkit-details-marker]:hidden ${className}`}>
      <span>{children}</span>
      <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 shrink-0 transition-transform [[open]>summary>&]:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 4l4 4 4-4" />
      </svg>
    </summary>
  );
}

/** What few people need, folded under one quiet word. */
export function Details({ children }: { children: ReactNode }) {
  const { copy } = useCopy();
  return (
    <details data-testid="details">
      <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 rounded-control px-3 text-[14px] font-medium text-muted hover:text-ink [&::-webkit-details-marker]:hidden" data-testid="details-open">
        {copy.amount.details}
        <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 shrink-0 motion-safe:transition-transform [[open]>summary>&]:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 4l4 4 4-4" />
        </svg>
      </summary>
      <div className="flex flex-col gap-2.5 pt-1 text-[14px] leading-[1.45] text-muted">{children}</div>
    </details>
  );
}

export function Note({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-center text-[13px] leading-[1.4] text-muted lg:text-pretty lg:text-left ${className}`}>{children}</p>;
}

/** A link inside a document. */
export const INLINE_LINK = "underline underline-offset-2 hover:text-positive";

/** Shown while the visitor's account is being read. Never a figure that is not known. */
export function Waiting({ children }: { children?: ReactNode }) {
  const { copy } = useCopy();
  const { readProblem, refresh } = usePotosi();
  return (
    <Screen
      intro={
        <>
          <p role="status" className="text-[15px] text-muted">
            {readProblem === null ? copy.common.loading : copy.errors.NetworkUnavailable}
          </p>
          {readProblem === null ? null : (
            <button type="button" onClick={refresh} className={`${BUTTON_SHAPE} ${BUTTON.outlined}`}>
              {copy.common.retry}
            </button>
          )}
          {children}
        </>
      }
    />
  );
}
