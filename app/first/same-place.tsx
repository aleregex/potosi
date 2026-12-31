import type { ReactNode } from "react";

/**
 * One place for texts that take turns, as tall as the tallest of them, so that
 * nothing moves when one appears, changes or goes. `texts` are the ones that may
 * come: they only take their room, and nobody reads them. `atFoot`: a shorter one is next to what comes after it.
 */
export function SamePlace({ texts, className = "", atFoot = false, children }: { texts: readonly string[]; className?: string; atFoot?: boolean; children: ReactNode }) {
  return (
    <div className={`grid ${className}`}>
      {texts.map((text) => (
        <span key={text} aria-hidden="true" data-text={text} className="invisible [grid-area:1/1] before:content-[attr(data-text)]" />
      ))}
      <div className={`[grid-area:1/1] ${atFoot ? "self-end" : ""}`}>{children}</div>
    </div>
  );
}
