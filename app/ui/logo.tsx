/** Two pillars and a P: the mark of the brand, in the color of the text around it. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 44 56" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="2" width="8" height="52" fill="currentColor" />
      <rect x="16" y="2" width="8" height="52" fill="currentColor" />
      <path d="M24 12H29C38.5 12 38.5 31 29 31H24" stroke="currentColor" strokeWidth="8" />
    </svg>
  );
}
