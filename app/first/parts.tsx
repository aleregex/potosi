"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Footer, Header } from "@/app/ui/frame";
import { BUTTON, BUTTON_SHAPE } from "./action-button";

/**
 * One of the seven screens: a column as wide as a phone. `children` start at
 * the top and `actions` stay at the bottom of the first screenful.
 */
export function Screen({ children, actions, back, gap = "gap-4" }: { children: ReactNode; actions?: ReactNode; back?: string; gap?: string }) {
  const { copy } = useCopy();
  const { readProblem } = usePotosi();
  return (
    <div className="mx-auto w-full max-w-[440px] leading-[1.3]">
      <div className={`flex min-h-svh flex-col p-5 ${gap}`}>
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
        <main className={`flex flex-1 flex-col ${gap}`}>
          {children}
          {actions === undefined ? null : <div className="mt-auto flex flex-col gap-2.5">{actions}</div>}
        </main>
      </div>
      <div className="px-5 pb-5">
        <Footer />
      </div>
    </div>
  );
}

export function Title({ children, large = false }: { children: ReactNode; large?: boolean }) {
  return <h1 className={`text-wrap font-serif font-semibold leading-[1.15] ${large ? "text-[30px]" : "text-[28px]"}`}>{children}</h1>;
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
  return <p className={`text-center text-[13px] leading-[1.4] text-muted ${className}`}>{children}</p>;
}

/** A link inside a document. */
export const INLINE_LINK = "underline underline-offset-2 hover:text-positive";

/** Shown while the visitor's account is being read. Never a figure that is not known. */
export function Waiting() {
  const { copy } = useCopy();
  const { readProblem, refresh } = usePotosi();
  return (
    <Screen>
      <p role="status" className="text-[15px] text-muted">
        {readProblem === null ? copy.common.loading : copy.errors.NetworkUnavailable}
      </p>
      {readProblem === null ? null : (
        <button type="button" onClick={refresh} className={`${BUTTON_SHAPE} ${BUTTON.outlined}`}>
          {copy.common.retry}
        </button>
      )}
    </Screen>
  );
}
