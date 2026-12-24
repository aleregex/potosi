import type { ButtonHTMLAttributes, ReactNode } from "react";

export function PageHeader({ title, lead, aside }: { title: string; lead: string; aside?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted sm:text-base">{lead}</p>
      </div>
      {aside}
    </header>
  );
}

export function Card({ children, className = "", ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={`rounded-lg border border-line bg-surface p-4 sm:p-5 ${className}`} {...rest}>
      {children}
    </section>
  );
}

export function Stat({ label, value, unit, hint, testId }: { label: string; value: string; unit?: string; hint?: string; testId?: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 break-words text-xl font-semibold sm:text-2xl">
        <span className="numeric" data-testid={testId}>
          {value}
        </span>
        {unit ? <span className="ml-1.5 inline-block text-sm font-medium text-muted">{unit}</span> : null}
      </p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

type Tone = "neutral" | "positive" | "warning" | "danger";

const BADGE_TONES: Record<Tone, string> = {
  neutral: "border-line bg-silver text-ink",
  positive: "border-positive/30 bg-positive/10 text-positive",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-danger/30 bg-danger/10 text-danger",
};

export function Badge({ children, tone = "neutral", testId }: { children: ReactNode; tone?: Tone; testId?: string }) {
  return (
    <span data-testid={testId} className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${BADGE_TONES[tone]}`}>
      {children}
    </span>
  );
}

const NOTICE_TONES: Record<Tone, string> = {
  neutral: "border-line bg-silver/60 text-ink",
  positive: "border-positive/30 bg-positive/10 text-ink",
  warning: "border-warning/40 bg-warning/10 text-ink",
  danger: "border-danger/40 bg-danger/10 text-ink",
};

export function Notice({ children, tone = "neutral", title, testId }: { children: ReactNode; tone?: Tone; title?: string; testId?: string }) {
  return (
    <div role={tone === "danger" || tone === "warning" ? "alert" : "status"} data-testid={testId} className={`rounded-lg border p-3 text-sm ${NOTICE_TONES[tone]}`}>
      {title ? <p className="font-semibold">{title}</p> : null}
      <div className={title ? "mt-0.5" : ""}>{children}</div>
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-white hover:bg-accent-strong disabled:bg-muted/40",
  secondary: "border border-ink/20 bg-surface text-ink hover:border-ink/50 disabled:text-muted",
  ghost: "text-ink underline-offset-4 hover:underline disabled:text-muted",
};

export function Button({ variant = "primary", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${BUTTON_VARIANTS[variant]} ${className}`}
      {...rest}
    />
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
