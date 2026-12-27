/** The price contract's answers, for a page made on the server. */
import type { PriceInfo } from "../client";
import { SorobanClient } from "./client";
import { SorobanNetwork, type NetworkOptions } from "./network";
import { SessionStore, memoryStore } from "./store";

export async function readPrice(options: NetworkOptions = {}): Promise<PriceInfo> {
  const network = new SorobanNetwork(options);
  // Nobody signs: the client only reads.
  return new SorobanClient(network, new SessionStore(memoryStore(), network.deployment.vault), "").price();
}
