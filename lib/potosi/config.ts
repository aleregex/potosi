import type { Mode } from "./client";

/** Symbols shown in the interface. The bond is a test stand-in, see docs/simulated.md. */
export const BOND_SYMBOL = "TBOND";
export const PTSI_SYMBOL = "PTSI";

/** Reads NEXT_PUBLIC_POTOSI_MODE. Anything other than testnet or mainnet means mock. */
export function resolveMode(value: string | undefined = process.env.NEXT_PUBLIC_POTOSI_MODE): Mode {
  return value === "testnet" || value === "mainnet" ? value : "mock";
}

export const MODE_LABEL: Record<Mode, string> = {
  mock: "simulated",
  testnet: "testnet",
  mainnet: "mainnet",
};

export const MODE_NOTE: Record<Mode, string> = {
  mock: "In-memory demo. Nothing on this page is on a network and no value is real.",
  testnet: "Stellar testnet. Test tokens with no value.",
  mainnet: "Stellar mainnet. Real value, capped amounts.",
};
