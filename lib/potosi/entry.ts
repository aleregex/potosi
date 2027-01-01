/** The ways in: which ones there are, and making the visitor's test account, told step by step and tried twice. */
import type { Address, Mode } from "./client";

/** What every key of a Pollar test app starts with. The network of a key is in its name. */
const POLLAR_TEST_KEY = "pub_testnet_";

/**
 * The one setting of the way in. With a publishable key of a Pollar test app,
 * on testnet, visitors sign in through Pollar. null means the app's own ways
 * in: without the key, in the simulation, and for a key of any other network.
 */
export function pollarKey(mode: Mode, value: string | undefined = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY): string | null {
  return mode === "testnet" && value?.startsWith(POLLAR_TEST_KEY) ? value : null;
}

const POLLAR_MAINNET_KEY = "pub_mainnet_";

/** The same for mainnet, with a key of its own. Without it the way in there is a wallet extension. */
export function pollarMainnetKey(mode: Mode, value: string | undefined = process.env.NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY): string | null {
  return mode === "mainnet" && value?.startsWith(POLLAR_MAINNET_KEY) ? value : null;
}

/** What is happening while a test account is made. */
export type EntryStep = "creating" | "confirming";
export type EntryProgress = EntryStep | "retrying";

const PAUSE_MS = 1_500;

/**
 * Enters, and tries once more by itself when that fails. The second try goes on
 * with the account the first one started, so there are never two. Its failure
 * is the caller's.
 */
export async function enterTwice(
  enter: (onStep: (step: EntryStep) => void) => Promise<Address>,
  report: (progress: EntryProgress) => void,
  pauseMs = PAUSE_MS,
): Promise<Address> {
  report("creating");
  try {
    return await enter(report);
  } catch {
    report("retrying");
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
    // "Trying again" stays on the screen until there is something newer to say.
    return enter((step) => {
      if (step !== "creating") report(step);
    });
  }
}
