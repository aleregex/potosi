import { MODE_LABEL, MODE_NOTE, resolveMode } from "@/lib/potosi";

/** The page footer holds the sentence that explains the chip, under this id. */
export const NETWORK_NOTE_ID = "network-note";

const DOT = { mock: "bg-[#e0a83a]", testnet: "bg-mint", mainnet: "bg-signal" } as const;

/** Always visible: says which world the numbers on the page belong to. */
export function NetworkChip({ dark = false }: { dark?: boolean }) {
  const mode = resolveMode();
  return (
    <span
      data-testid="mode-strip"
      data-mode={mode}
      title={MODE_NOTE[mode]}
      aria-describedby={NETWORK_NOTE_ID}
      className={`inline-flex h-7 shrink-0 items-center gap-1.5 text-[13px] lg:self-start ${dark ? "px-1 text-white" : "px-2 text-ink"}`}
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${DOT[mode]}`} />
      <span className="capitalize">{MODE_LABEL[mode]}</span>
    </span>
  );
}
