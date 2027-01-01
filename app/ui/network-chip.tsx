import { usePotosi } from "@/app/potosi-provider";
import { MODE_LABEL, MODE_NOTE } from "@/lib/potosi";

/** The page footer holds the sentence that explains the chip, under this id. */
export const NETWORK_NOTE_ID = "network-note";

const DOT = { mock: "bg-silver", testnet: "bg-ink", mainnet: "bg-danger" } as const;

/** Always visible: says which world the numbers on the page belong to. */
export function NetworkChip() {
  const { mode } = usePotosi();
  return (
    <span
      data-testid="mode-strip"
      data-mode={mode}
      title={MODE_NOTE[mode]}
      aria-describedby={NETWORK_NOTE_ID}
      className="inline-flex h-7 shrink-0 items-center gap-1.5 px-2 text-note text-ink lg:self-start"
    >
      <span aria-hidden="true" className={`size-2 ${DOT[mode]}`} />
      <span className="capitalize">{MODE_LABEL[mode]}</span>
    </span>
  );
}
