import type { ReactNode } from "react";

/** One figure of a definition list, with where it is read from. */
export function Figure({ label, value, source, testId }: { label: string; value: ReactNode; source: string; testId: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 border-b border-line/70 py-2.5 last:border-b-0">
      <dt className="text-[15px]">
        {label}
        <span className="block text-[13px] text-muted">{source}</span>
      </dt>
      <dd className="display numeric text-right text-[20px]" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}
