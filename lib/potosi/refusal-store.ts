/** The refused request of this visit, so that its screen survives a reload. */
import type { Address } from "./client";
import type { Refusal } from "./counter";
import { pack, unpack } from "./mock/persist";
import type { KeyValueStore } from "./storage";

const KEY = "potosi.refusal";

export function saveRefusal(storage: KeyValueStore, account: Address, refusal: Refusal): void {
  storage.setItem(KEY, pack({ account, refusal }));
}

/** null when this account has none. */
export function readRefusal(storage: KeyValueStore, account: Address): Refusal | null {
  const text = storage.getItem(KEY);
  const saved = text === null ? null : (unpack(text) as { account?: Address; refusal?: Refusal } | null);
  return saved?.account === account && typeof saved.refusal?.asked === "bigint" ? saved.refusal : null;
}
