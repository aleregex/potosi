import { PTSI_SYMBOL } from "@/lib/potosi";

/** What PTSI is, in one line, for a screen that is about to use the name. */
export function PtsiNote() {
  return (
    <p className="text-small text-muted" data-testid="ptsi-note">
      {PTSI_SYMBOL} is Potosí&apos;s digital dollar. 1 {PTSI_SYMBOL} = 1 dollar.
    </p>
  );
}
