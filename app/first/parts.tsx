"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Footer, Header } from "@/app/ui/frame";
import { BUTTON, BUTTON_SHAPE } from "./action-button";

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
    desk.style.setProperty("--intro-end", "3");
  });
  observer.observe(intro);
  return () => observer.disconnect();
}

/**
 * One of the seven screens. On a phone and on a tablet it is one column:
 * `intro`, `children`, `outro` and, at the bottom of the first screenful,
 * `actions`. From `lg` on it is a desk: the words and the buttons at the left,
 * the documents (`children`) at the right. The order of the page is the same
 * in both, so the keyboard goes headline, documents, buttons.
 */
export function Screen({
  intro,
  children,
  outro,
  actions,
  back,
  gap = "gap-4",
}: {
  intro: ReactNode;
  children?: ReactNode;
  outro?: ReactNode;
  actions?: ReactNode;
  back?: string;
  gap?: string;
}) {
  const { copy } = useCopy();
  const { readProblem } = usePotosi();
  return (
    <div className="mx-auto w-full max-w-[440px] leading-[1.3] lg:flex lg:min-h-svh lg:max-w-[1080px] lg:flex-col">
      <div className={`flex min-h-svh flex-col p-5 lg:min-h-0 lg:flex-1 lg:gap-4 lg:px-10 lg:pb-16 ${gap}`}>
        <Header>
          {back === undefined ? (
            <span>{copy.header.note}</span>
          ) : (
            <Link href={back} className="-my-[9px] inline-flex min-h-11 items-center text-[13px] text-ink underline underline-offset-2 hover:text-positive">
              {copy.header.back}
            </Link>
          )}
        </Header>
        {readProblem === null ? null : (
          <p role="alert" data-testid="first-read-problem" className="border border-ink bg-surface px-3 py-2 text-[13px]">
            {copy.common.readFailed}
          </p>
        )}
        <main
          className={`flex flex-1 flex-col lg:grid lg:flex-none lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[var(--intro-height,auto)_1fr] lg:gap-x-16 lg:gap-y-0 lg:pt-6 ${gap}`}
        >
          <div ref={measured} className="contents lg:col-start-1 lg:row-start-1 lg:row-end-[var(--intro-end,2)] lg:flex lg:flex-col lg:gap-5 lg:self-start desk:sticky desk:top-10">
            {intro}
          </div>
          {children === undefined ? null : (
            <div data-testid="documents" className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-5">
              {children}
            </div>
          )}
          {outro === undefined && actions === undefined ? null : (
            <div
              className={`contents lg:col-start-1 lg:row-start-2 lg:flex lg:flex-col lg:gap-7 lg:self-start desk:sticky desk:top-[calc(2.5rem+var(--intro-height,0px))] ${outro ? "lg:pt-5" : "lg:pt-7"}`}
            >
              {outro}
              {actions === undefined ? null : <div className="mt-auto flex flex-col gap-2.5 lg:mt-0">{actions}</div>}
            </div>
          )}
        </main>
      </div>
      <div className="px-5 pb-5 lg:px-10">
        <Footer />
      </div>
    </div>
  );
}

export function Title({ children, large = false }: { children: ReactNode; large?: boolean }) {
  return <h1 className={`text-wrap font-serif font-semibold leading-[1.15] lg:text-balance ${large ? "text-[30px] lg:text-[36px]" : "text-[28px] lg:text-[34px]"}`}>{children}</h1>;
}

/** A sheet of paper. */
export function Document({ children, gap = "gap-1.5", testId }: { children: ReactNode; gap?: string; testId?: string }) {
  return (
    <section data-testid={testId} className={`relative flex flex-col rounded-form border border-ink bg-surface px-4 py-3.5 ${gap}`}>
      {children}
    </section>
  );
}

export function Caps({ children, as: Tag = "p" }: { children: ReactNode; as?: "p" | "h2" }) {
  return <Tag className="caps">{children}</Tag>;
}

/** What something is, and its figure at the right. */
export function Line({ label, children, testId, size = "text-[15px]", figure = "font-medium" }: { label: string; children: ReactNode; testId?: string; size?: string; figure?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${size}`}>
      <span className="text-muted">{label}</span>
      <span className={`numeric ${figure}`} data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

export const Hairline = ({ className = "my-1.5" }: { className?: string }) => <div aria-hidden="true" className={`h-px shrink-0 bg-line ${className}`} />;

/** Pressed on the paper at an angle: green when something was delivered, red when it was refused. */
export function Stamp({ children, tone }: { children: ReactNode; tone: "positive" | "danger" }) {
  return (
    <p
      data-testid="stamp"
      className={`absolute right-3 top-10 -rotate-[8deg] rounded-[3px] border-2 px-2.5 py-[5px] font-mono text-[15px] font-medium uppercase leading-tight tracking-[0.12em] ${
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

export function ButtonLink({ href, look, children, testId }: { href: string; look: keyof typeof BUTTON; children: ReactNode; testId?: string }) {
  return (
    <Link href={href} data-testid={testId} className={`${BUTTON_SHAPE} ${BUTTON[look]}`}>
      {children}
    </Link>
  );
}

export function Note({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-center text-[13px] leading-[1.4] text-muted lg:text-pretty lg:text-left ${className}`}>{children}</p>;
}

/** A link inside a document. */
export const INLINE_LINK = "underline underline-offset-2 hover:text-positive";

/** Shown while the visitor's account is being read. Never a figure that is not known. */
export function Waiting() {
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
        </>
      }
    />
  );
}
