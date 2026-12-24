/** Circle's attestation service, its sandbox. No key is needed. See docs/cctp.md. */
import { IRIS_URL, SEPOLIA, STELLAR } from "./cctp.ts";
import type { Attestation, Ports } from "./cctp-flow.ts";

interface Messages {
  messages: {
    status: string;
    message?: string;
    attestation?: string | null;
    delayReason?: string | null;
    destinationMintTxHash?: string;
  }[];
}

async function request(path: string, method: "GET" | "POST" = "GET"): Promise<Response> {
  return fetch(`${IRIS_URL}${path}`, { method, signal: AbortSignal.timeout(20_000) });
}

export function readMessages(body: Messages): Attestation | null {
  const found = body.messages[0];
  if (!found) return null;
  const complete = found.status === "complete" && found.attestation?.startsWith("0x") === true;
  return {
    status: complete ? "complete" : "pending",
    message: found.message,
    attestation: found.attestation ?? undefined,
    delayReason: found.delayReason ?? undefined,
    mintHash: found.destinationMintTxHash,
  };
}

/** Basis points of a burn at that finality from Sepolia to Stellar. */
export async function quoteFee(finality: number): Promise<number> {
  const response = await request(`/v2/burn/USDC/fees/${SEPOLIA.domain}/${STELLAR.domain}`);
  if (!response.ok) throw new Error(`Circle gave no fee quote: ${response.status}`);
  const quotes = (await response.json()) as { finalityThreshold: number; minimumFee: number }[];
  const quote = quotes.find((q) => q.finalityThreshold === finality);
  if (!quote) throw new Error(`Circle quotes no fee for finality ${finality}`);
  return quote.minimumFee;
}

export const irisPort: Ports["iris"] = {
  message: async (burnHash) => {
    const response = await request(`/v2/messages/${SEPOLIA.domain}?transactionHash=${burnHash}`);
    // It has not seen the burn yet.
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`it answered ${response.status}`);
    return readMessages((await response.json()) as Messages);
  },
  reattest: async (nonce) => {
    const response = await request(`/v2/reattest/${nonce}`, "POST");
    if (!response.ok) throw new Error(`Circle refused to attest again: ${response.status}`);
  },
};
