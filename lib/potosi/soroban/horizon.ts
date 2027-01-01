/** What Horizon knows of an account: whether it exists, and the XLM it holds. */
import type { Address } from "../client";
import { PotosiError } from "../errors";
import { SCALE } from "../units";
import type { SorobanNetwork } from "./network";

export function horizonAccounts(network: SorobanNetwork, horizonUrl: string) {
  const get = (url: string) => fetch(url, { signal: AbortSignal.timeout(network.timeoutMs) });
  const account = (address: Address) => network.retry(() => get(`${horizonUrl}/accounts/${address}`));
  return {
    get,
    async exists(address: Address): Promise<boolean> {
      const response = await account(address);
      if (response.status === 404) return false;
      if (!response.ok) throw new PotosiError("NetworkUnavailable");
      return true;
    },
    /** In stroops. */
    async xlm(address: Address): Promise<bigint> {
      const response = await account(address);
      const { balances } = (await response.json()) as { balances: Array<{ asset_type: string; balance: string }> };
      const [whole, decimals = ""] = (balances.find(({ asset_type }) => asset_type === "native")?.balance ?? "0").split(".");
      return BigInt(whole) * SCALE + BigInt(decimals.padEnd(7, "0"));
    },
  };
}
