/** The last complete loan the network remembers, for whoever has no browser: a page made on the server, a script. */
import { lastLoan, type Loan } from "../loan";
import { SorobanClient } from "./client";
import { SorobanNetwork, type NetworkOptions } from "./network";
import { SessionStore, memoryStore } from "./store";

/** `loan` is null when none ended in the days the public RPC keeps. `readAt` is the network's time, in unix seconds. */
export async function readLastLoan(options: NetworkOptions = {}): Promise<{ loan: Loan | null; readAt: number }> {
  const network = new SorobanNetwork(options);
  // Nobody signs: the client only reads.
  const client = new SorobanClient(network, new SessionStore(memoryStore(), network.deployment.vault), "");
  const { items, now } = await client.recentActivity(Infinity);
  return { loan: lastLoan(items), readAt: now };
}
