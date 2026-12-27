"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { DESK_COLUMNS, Footer, Header, type Place } from "@/app/ui/frame";
import { BUTTON, BUTTON_SHAPE, OneProblem } from "./action-button";
import { Coin } from "./coin";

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

/**
 * One of the first screens. On a phone and on a tablet it is one column:
 * `intro`, `children`, `outro` and, at the bottom of the first screenful,
 * `actions`. From `lg` on it is a desk: the words and the buttons at the left,
 * the documents (`children`) at the right, a little larger as the window grows,
 * and the foot follows them instead of the bottom of the window. `more` is what
 * comes after the buttons on a phone and under the documents on a desk. The order of the page is the same
 * in both, so the keyboard goes headline, documents, buttons.
 */
export function Screen({
  intro,
  children,
  outro,
  actions,
  more,
  back,
  place,
  gap = "gap-4",
}: {
  intro: ReactNode;
  children?: ReactNode;
  outro?: ReactNode;
  actions?: ReactNode;
  more?: ReactNode;
  back?: string;
  /** What the line in the header marks: an action, or the account. */
  place?: Place;
  gap?: string;
}) {
  const { copy } = useCopy();
  const { readProblem } = usePotosi();
  return (
    <div className="mx-auto w-full max-w-[440px] leading-[1.3] lg:max-w-[1200px]">
      <div className={`flex min-h-svh flex-col p-5 lg:min-h-0 lg:gap-4 lg:px-10 lg:pb-[clamp(48px,9vh,96px)] ${gap}`}>
        <Header place={place}>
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
              className={`contents lg:col-start-1 lg:row-start-2 lg:flex lg:flex-col lg:gap-7 lg:self-start ${more === undefined ? "" : "lg:row-span-2"} desk:sticky desk:top-[calc(2.5rem+var(--intro-height,0px))] ${outro ? "lg:pt-5" : "lg:pt-7"}`}
            >
              {outro}
              {actions === undefined ? null : <div className="mt-auto flex flex-col gap-2.5 lg:mt-0 lg:max-w-[360px]">
                  <OneProblem>{actions}</OneProblem>
                </div>}
            </div>
          )}
          {more === undefined ? null : (
            <div className="contents lg:col-start-2 lg:row-start-3 lg:flex lg:flex-col lg:gap-5 lg:self-start lg:pt-5 lg:[zoom:var(--paper-scale)]">{more}</div>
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
  return <h1 className={`text-wrap font-serif font-semibold leading-[1.15] lg:text-balance ${large ? "text-[30px] lg:text-[clamp(50px,3.3vw,62px)] lg:leading-[1.08] lg:tracking-[-0.01em]" : "text-[28px] lg:text-[clamp(38px,2.5vw,48px)] lg:leading-[1.12]"}`}>{children}</h1>;
}

/** A sheet of paper. */
export function Document({ children, gap = "gap-1.5", testId }: { children: ReactNode; gap?: string; testId?: string }) {
  return (
    <section data-testid={testId} className={`relative flex flex-col rounded-form border border-ink bg-surface px-4 py-3.5 lg:px-6 lg:py-[18px] ${gap}`}>
      {children}
    </section>
  );
}

/**
 * The certificate, with its double frame and, on a desk, its seal. As an
 * `example` a phone shows only what is under the line, without the paper.
 */
export function Certificate({
  corner,
  value,
  valueTestId,
  example = false,
  about,
  children,
}: {
  corner: ReactNode;
  value: ReactNode;
  valueTestId: string;
  example?: boolean;
  /** A quiet sentence about the bonds, under what they are. */
  about?: ReactNode;
  children: ReactNode;
}) {
  const { copy } = useCopy();
  const t = copy.account;
  return (
    <section data-testid="certificate" className={example ? "lg:rounded-form lg:border lg:border-ink lg:bg-surface lg:p-[3px]" : "rounded-form border border-ink bg-surface p-[3px]"}>
      <div className={example ? "lg:relative lg:flex lg:flex-col lg:gap-1.5 lg:border lg:border-ink lg:px-5 lg:py-4" : "relative flex flex-col gap-1.5 border border-ink px-4 py-3 lg:px-5 lg:py-4"}>
        <div className={example ? "hidden lg:contents" : "contents"}>
          <div className="flex justify-between gap-3">
            <Caps as="h2">{t.certificate}</Caps>
            {corner}
          </div>
          <Coin legend={copy.enter.coin} className="absolute right-5 top-[45px] hidden size-[86px] lg:block" />
          <p className="numeric text-[34px] font-medium leading-[1.15] lg:mt-3" data-testid={valueTestId}>
            {value}
          </p>
          <p className={`text-[14px] text-muted ${about ? "" : "lg:mb-5"}`}>{t.bonds}</p>
          {about ? (
            // On a desk it stops short of the seal at the right.
            <p className="text-[13px] leading-[1.4] text-muted lg:mb-3 lg:pr-28 lg:text-pretty" data-testid="bonds-from">
              {about}
            </p>
          ) : null}
          <Hairline className="my-1" />
        </div>
        {children}
      </div>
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

export const Hairline = ({ className = "my-1.5" }: { className?: string }) => <div aria-hidden="true" className={`shrink-0 border-t border-line ${className}`} />;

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
export function Waiting({ place, children }: { place?: Place; children?: ReactNode }) {
  const { copy } = useCopy();
  const { readProblem, refresh } = usePotosi();
  return (
    <Screen
      place={place}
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
