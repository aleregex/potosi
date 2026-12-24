/**
 * The named steps of a short journey. On a phone only the current step keeps
 * its name; the others are numbered dots, so five fit without scrolling.
 */
export function Stepper({ names, current, done }: { names: readonly string[]; current: number; done: number }) {
  return (
    <ol className="mt-2 flex items-center gap-2" aria-label="Steps" data-testid="stepper">
      {names.map((name, index) => {
        const finished = index < done;
        const active = index === current;
        const circle = active
          ? "border-accent bg-accent text-white"
          : finished
            ? "border-accent text-accent"
            : "border-ink/25 text-muted";
        return (
          <li
            key={name}
            aria-current={active ? "step" : undefined}
            data-done={finished ? "true" : undefined}
            className={`flex min-w-0 items-center gap-1.5 ${index < names.length - 1 ? "sm:flex-1" : ""}`}
          >
            <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${circle}`}>
              {finished ? (
                <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M2 6.5 4.8 9 10 3.5" />
                </svg>
              ) : (
                index + 1
              )}
            </span>
            <span className={`whitespace-nowrap text-sm ${active ? "font-semibold" : "sr-only sm:not-sr-only text-muted"}`}>{name}</span>
            {finished ? <span className="sr-only">, done</span> : null}
            {index < names.length - 1 ? <span aria-hidden="true" className="hidden h-px min-w-2 flex-1 bg-line sm:block" /> : null}
          </li>
        );
      })}
    </ol>
  );
}
