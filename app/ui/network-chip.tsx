import { MODE_LABEL, MODE_NOTE, resolveMode } from "@/lib/potosi";

/** The page footer holds the sentence that explains the chip, under this id. */
export const NETWORK_NOTE_ID = "network-note";

const DOT = { mock: "bg-warning", testnet: "bg-positive", mainnet: "bg-accent" } as const;

/** Always visible: says which world the numbers on the page belong to. */
export function NetworkChip() {
  const mode = resolveMode();
  return (
    <span
      data-testid="mode-strip"
      data-mode={mode}
      title={MODE_NOTE[mode]}
      aria-describedby={NETWORK_NOTE_ID}
      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full lg:self-start border border-line bg-surface px-2.5 text-xs font-semibold"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${DOT[mode]}`} />
      <span className="capitalize">{MODE_LABEL[mode]}</span>
    </span>
  );
}
