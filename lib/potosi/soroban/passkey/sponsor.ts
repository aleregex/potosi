/**
 * The browser's side of the fee sponsor (services/sponsor). It speaks the same
 * protocol as Smart Account Kit's relayer: `{ func, auth }` in, a hash out.
 */
import { PotosiError } from "../../errors";
import { hostError } from "../codec";

/** The sponsor answers once the transaction is in a ledger, or has given up on knowing. */
const SUBMIT_TIMEOUT_MS = 120_000;

export interface Sponsored {
  hash: string;
  /** End of the transaction's validity, in unix seconds. */
  validUntil: number;
}

export class SponsorClient {
  constructor(
    private readonly url: string,
    private readonly timeoutMs = SUBMIT_TIMEOUT_MS,
  ) {}

  /**
   * false when the address answers that this site has no sponsor (503). No
   * answer at all says nothing, and is left for `check` to report.
   */
  async offered(): Promise<boolean> {
    const response = await fetch(`${this.url}/health`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    return response?.status !== 503;
  }

  /** Asked before a passkey is created, so that none is left behind without an account. */
  async check(): Promise<void> {
    const response = await fetch(`${this.url}/health`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!response?.ok) throw new PotosiError("SponsorUnavailable");
  }

  async submit(func: string, auth: string[]): Promise<Sponsored> {
    const response = await fetch(this.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ func, auth }),
      signal: AbortSignal.timeout(this.timeoutMs),
    }).catch(() => null);
    // No answer does not say whether it was sent.
    if (response === null) throw new PotosiError("Unconfirmed", "The fee sponsor did not answer. Look at your balances before trying again.");
    const body = (await response.json().catch(() => null)) as {
      success?: boolean;
      hash?: unknown;
      validUntil?: unknown;
      error?: unknown;
      contractError?: unknown;
    } | null;
    // Nor does one that cannot be read, such as that of a host that stopped a request that took too long.
    if (body === null) throw new PotosiError("Unconfirmed", "The fee sponsor's answer could not be read. Look at your balances before trying again.");
    if (body.success === true && typeof body.hash === "string" && typeof body.validUntil === "number") {
      return { hash: body.hash, validUntil: body.validUntil };
    }
    // A contract's refusal reads the same as when the account sends it itself.
    if (typeof body.contractError === "string") throw hostError(body.contractError);
    if (typeof body.error === "string") throw new PotosiError("SponsorRefused", body.error);
    throw new PotosiError("SponsorUnavailable");
  }
}
