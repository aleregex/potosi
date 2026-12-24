import { MODE_LABEL, MODE_NOTE, resolveMode } from "@/lib/potosi";

const STRIP_TONE = {
  mock: "bg-ink text-paper",
  testnet: "bg-positive text-white",
  mainnet: "bg-accent text-white",
} as const;

/** Always visible: says which world the numbers on the page belong to. */
export function ModeStrip() {
  const mode = resolveMode();
  return (
    <div data-testid="mode-strip" data-mode={mode} className={`px-4 py-1.5 text-center text-xs ${STRIP_TONE[mode]}`}>
      <span className="font-semibold uppercase tracking-widest">{MODE_LABEL[mode]}</span>
      <span className="ml-2 opacity-80">{MODE_NOTE[mode]}</span>
    </div>
  );
}
