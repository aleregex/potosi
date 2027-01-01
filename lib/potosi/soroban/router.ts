/** Soroswap's router: what a swap would pay now, and the call that makes it. The app's two swaps on testnet and mainnet are made here. */
import { nativeToScVal } from "@stellar/stellar-sdk";
import type { Address } from "../client";
import { PotosiError } from "../errors";
import { encodeAddress, encodeAmount, readAmount } from "./codec";
import type { Invocation, SorobanNetwork } from "./network";

/** How long a swap stays valid. */
const SWAP_SECS = 300;

interface Swap {
  from: string;
  to: string;
  amount: bigint;
}

const pathOf = ({ from, to }: Pick<Swap, "from" | "to">) => nativeToScVal([from, to], { type: ["address", "address"] });

export async function quoteSwap(network: SorobanNetwork, swap: Swap): Promise<bigint> {
  const quoted = await network.view(network.deployment.swapRouter, "router_get_amounts_out", [encodeAmount(swap.amount), pathOf(swap)]);
  if (!Array.isArray(quoted) || quoted.length !== 2) throw new PotosiError("NetworkUnavailable");
  return readAmount(quoted[1]);
}

/** Gives exactly `amount` and is refused under `least`. */
export async function swapCall(network: SorobanNetwork, swap: Swap & { least: bigint; user: Address }): Promise<Invocation> {
  const deadline = (await network.ledgerTime()) + SWAP_SECS;
  return {
    contractId: network.deployment.swapRouter,
    method: "swap_exact_tokens_for_tokens",
    args: [encodeAmount(swap.amount), encodeAmount(swap.least), pathOf(swap), encodeAddress(swap.user), nativeToScVal(BigInt(deadline), { type: "u64" })],
  };
}
