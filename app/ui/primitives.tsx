import type { ButtonHTMLAttributes, ReactNode } from "react";

export function PageHeader({ title, lead, aside }: { title: string; lead: string; aside?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h1 className="display text-[26px] lg:text-[32px]">{title}</h1>
        <p className="mt-1 max-w-2xl text-[15px] text-muted">{lead}</p>
      </div>
      {aside}
    </header>
  );
}

export function Card({ children, className = "", ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={`${SECTION} ${className}`} {...rest}>
      {children}
    </section>
  );
}

/** The one raised surface: what holds a form the user fills in. */
export const FORM_SURFACE = "rounded-form border border-silver bg-surface p-4 lg:p-6";
/** A part of a page that is set apart by a hairline and nothing else. */
export const SECTION = "border-t border-line pt-4";
/** The title of a part of a page. */
export const SECTION_TITLE = "text-[17px] font-semibold";
/** The name above a number or a field. */
export const LABEL = "text-[13px] text-muted";
/** Text inputs. 16px on a phone, so that focusing one does not zoom the page. */
export const INPUT = "block h-11 w-full rounded-control border border-muted/70 bg-field px-3 text-base lg:h-10 lg:text-[15px]";
/** Links inside the pages. */
export const TEXT_LINK = "inline-flex min-h-11 items-center text-sm font-semibold text-accent underline decoration-mint decoration-2 underline-offset-4 hover:decoration-accent";

/** A number with its name. No box: a group of them shares a grid and a hairline. */
export function Stat({ label, value, unit, hint, testId }: { label: string; value: string; unit?: string; hint?: string; testId?: string }) {
  return (
    <div className="min-w-0">
      <p className={LABEL}>{label}</p>
      <p className="display mt-0.5 break-words text-[22px]">
        <span className="numeric" data-testid={testId}>
          {value}
        </span>
        {unit ? <span className="ml-1.5 inline-block text-[13px] font-medium tracking-normal text-muted">{unit}</span> : null}
      </p>
      {hint ? <p className="mt-1 text-[13px] text-muted">{hint}</p> : null}
    </div>
  );
}

/** Shown inside a button while what it asked for is on its way. */
export function Spinner() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0 animate-spin motion-reduce:animate-none" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** A grey block where something is about to appear. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-control bg-silver-light ${className}`} />;
}

type Tone = "neutral" | "positive" | "warning" | "danger";

const BADGE_TONES: Record<Tone, string> = {
  neutral: "border-silver text-ink",
  positive: "border-mint text-positive",
  warning: "border-amber text-warning",
  danger: "border-signal text-danger",
};

export function Badge({ children, tone = "neutral", testId }: { children: ReactNode; tone?: Tone; testId?: string }) {
  return (
    <span data-testid={testId} className={`inline-flex items-center rounded border bg-surface px-1.5 py-px text-[13px] font-semibold ${BADGE_TONES[tone]}`}>
      {children}
    </span>
  );
}

const NOTICE_TONES: Record<Tone, string> = {
  neutral: "border-silver",
  positive: "border-mint",
  warning: "border-amber",
  danger: "border-signal",
};

export function Notice({ children, tone = "neutral", title, testId }: { children: ReactNode; tone?: Tone; title?: string; testId?: string }) {
  return (
    <div
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      data-testid={testId}
      className={`rounded-control border-l-[5px] bg-surface px-3.5 py-2.5 text-sm text-ink ${NOTICE_TONES[tone]}`}
    >
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className={title ? "mt-0.5" : ""}>{children}</div>
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-white hover:bg-accent-strong active:bg-accent-strong disabled:opacity-55 disabled:hover:bg-accent",
  secondary: "border border-accent bg-transparent text-accent hover:bg-mint-light disabled:border-silver disabled:text-muted",
  ghost: "text-ink underline-offset-4 hover:bg-silver-light disabled:text-muted",
};

/** The look of a button, for links that act as one. */
export function buttonClass(variant: ButtonVariant = "primary"): string {
  return `inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-4 text-sm font-semibold disabled:cursor-not-allowed lg:min-h-10 ${BUTTON_VARIANTS[variant]}`;
}

export function Button({
  variant = "primary",
  className = "",
  pending = false,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; pending?: boolean }) {
  return (
    <button type="button" className={`${buttonClass(variant)} ${className}`} aria-busy={pending || undefined} {...rest}>
      {pending ? <Spinner /> : null}
      {children}
    </button>
  );
}

/** A label and value on one row, used in previews, results and detail lists. */
export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line/70 py-1.5 last:border-b-0">
      <dt className="break-normal text-sm text-muted">{label}</dt>
      <dd className="numeric min-w-0 text-right text-sm font-medium">{value}</dd>
    </div>
  );
}
