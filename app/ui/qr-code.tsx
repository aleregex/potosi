import { qrOf } from "./qr";

/** The light border that a camera needs around the code, in modules. */
const BORDER = 4;

/** A text as a QR code: dark on a light plate by day and by night, because a camera needs it so. Nothing when the text does not fit. */
export function QrCode({ text, label, testId, className = "" }: { text: string; label: string; testId?: string; className?: string }) {
  const grid = qrOf(text);
  if (grid === null) return null;
  const size = grid.length + 2 * BORDER;
  // One path of runs: squares side by side would show hairlines between them.
  const path = grid
    .flatMap((row, y) => [...row.map((dark) => (dark ? "#" : ".")).join("").matchAll(/#+/g)].map(({ index, 0: { length } }) => `M${index + BORDER} ${y + BORDER}h${length}v1h-${length}z`))
    .join("");
  return (
    <svg role="img" aria-label={label} data-testid={testId} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className={`bg-white text-[#121212] ${className}`}>
      <path d={path} fill="currentColor" />
    </svg>
  );
}
