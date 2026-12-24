/**
 * Payments already taken for settlement, so that one payment buys one response
 * even while its transaction is still in flight. It lives in memory: after a
 * restart the network itself refuses a used authorization nonce.
 */
export class ReplayStore {
  /** Key to the ledger after which the authorization can no longer be used. */
  private readonly taken = new Map<string, number>();

  has(key: string): boolean {
    return this.taken.has(key);
  }

  /** Takes a key. `false` if it was already taken. Synchronous on purpose: there is no gap to race. */
  claim(key: string, expiresAtLedger: number): boolean {
    if (this.taken.has(key)) return false;
    this.taken.set(key, expiresAtLedger);
    return true;
  }

  /** Gives a key back, only when nothing was sent to the network. */
  release(key: string): void {
    this.taken.delete(key);
  }

  /** Forgets the keys whose authorization has expired. */
  prune(currentLedger: number): void {
    for (const [key, expiresAt] of this.taken) {
      if (expiresAt < currentLedger) this.taken.delete(key);
    }
  }
}
