/** Making the visitor's test account, told step by step and tried twice. */
import type { Address } from "./client";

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
