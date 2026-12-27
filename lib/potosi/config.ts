import type { Mode } from "./client";

/** Symbols shown in the interface. The bond is a test stand-in, see docs/simulated.md. */
export const BOND_SYMBOL = "TBOND";
export const PTSI_SYMBOL = "PTSI";

let warned = false;

/** Reads NEXT_PUBLIC_POTOSI_MODE. Only testnet leaves the mock; mainnet cannot be selected. */
export function resolveMode(value: string | undefined = process.env.NEXT_PUBLIC_POTOSI_MODE): Mode {
  if (value === "testnet") return "testnet";
  if (value === "mainnet" && !warned) {
    warned = true;
    console.warn("Potosí does not run on mainnet. Using the simulated mode instead.");
  }
  return "mock";
}

/**
 * Whether an account can ask for bonds on this network: only where they are
 * test tokens and a faucet gives them. On a real network they are bought.
 */
export const bondsFromFaucet = (mode: Mode): boolean => mode === "mock" || mode === "testnet";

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
