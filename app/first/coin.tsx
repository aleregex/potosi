import { useId } from "react";

/** The eight-reales coin with the mark in the middle and the saying on its rim: a small seal beside the story of the name. */
export function Coin({ legend, className }: { legend: string; className: string }) {
  const rim = useId();
  return (
    <svg viewBox="0 0 120 120" className={className} fill="none" aria-hidden="true" data-testid="coin">
      <defs>
        <path id={rim} d="M16 60a44 44 0 1 1 88 0a44 44 0 1 1 -88 0" />
      </defs>
      <circle cx="60" cy="60" r="58" stroke="currentColor" strokeWidth="2" />
      <circle cx="60" cy="60" r="53.5" stroke="currentColor" strokeWidth="3" strokeDasharray="1.4 2.4" />
      <text fontSize="9.5" fontWeight="500" letterSpacing="4.9" fill="currentColor" className="font-mono uppercase">
        <textPath href={`#${rim}`}>{legend}</textPath>
      </text>
      <circle cx="60" cy="60" r="34" className="fill-silver" stroke="currentColor" strokeWidth="1.5" />
      <g transform="translate(44.3 40) scale(0.714)">
        <rect x="4" y="2" width="8" height="52" fill="currentColor" />
        <rect x="16" y="2" width="8" height="52" fill="currentColor" />
        <path d="M24 12H29C38.5 12 38.5 31 29 31H24" stroke="currentColor" strokeWidth="8" />
      </g>
    </svg>
  );
}
