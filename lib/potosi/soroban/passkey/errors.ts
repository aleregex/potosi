/** What a failure around a passkey means to the person looking at the screen. */
import { PotosiError, isPotosiError } from "../../errors";

/** Smart Account Kit's ways of saying that no account can be shown to be this passkey's. */
const UNVERIFIED = ["WalletProvenanceError", "WalletOwnershipError", "WalletCodeNotAcceptedError", "WalletAmbiguousError"];

function nameOf(error: unknown): string {
  return typeof error === "object" && error !== null && "name" in error ? String(error.name) : "";
}

/**
 * Browsers answer a cancelled prompt, a timed out one and a device without a
 * passkey for the site with the same `NotAllowedError`, on purpose. An error
 * that already says more passes through.
 */
export function passkeyError(error: unknown): PotosiError {
  if (isPotosiError(error)) return error;
  const name = nameOf(error);
  if (name === "NotAllowedError" || name === "AbortError") return new PotosiError("PasskeyCancelled");
  if (name === "NotSupportedError" || name === "SecurityError") return new PotosiError("PasskeyUnsupported");
  if (UNVERIFIED.includes(name)) return new PotosiError("PasskeyAccountMissing");
  const message = error instanceof Error ? error.message : "";
  if (/WebAuthn is not supported/i.test(message)) return new PotosiError("PasskeyUnsupported");
  // Smart Account Kit's words for a passkey whose account was never deployed.
  if (/contract not found on-chain/i.test(message)) return new PotosiError("PasskeyAccountMissing");
  return new PotosiError("NetworkUnavailable");
}
