import Link from "next/link";

const PRIMARY =
  "inline-flex min-h-12 items-center justify-center rounded-md bg-accent px-5 text-base font-semibold text-white transition-colors hover:bg-accent/90";
const SECONDARY =
  "inline-flex min-h-12 items-center justify-center rounded-md border border-ink/30 bg-surface px-5 text-base font-semibold text-ink transition-colors hover:border-ink";

/** The two ways in: the guided story, or straight to the attacks. */
export function HomeActions() {
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      <Link href="/demo" className={PRIMARY} data-testid="start-story">
        Enter the demo
      </Link>
      <Link href="/break-it" className={SECONDARY} data-testid="home-break-it">
        Try to break it
      </Link>
    </div>
  );
}
