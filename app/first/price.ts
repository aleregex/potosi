/** The price that the first screen's example is worked out from, read on the server so that it is in the HTML itself. */
import { cacheLife } from "next/cache";
import { MockClient, MockWorld, type PriceInfo } from "@/lib/potosi";
import { resolveMode } from "@/lib/potosi/config";
import { readPrice } from "@/lib/potosi/soroban/read-price";

const PATIENCE_MS = 20_000;

/** null when the network did not answer. Never throws. */
export async function priceToShow(read: (options: { timeoutMs: number }) => Promise<PriceInfo> = readPrice): Promise<PriceInfo | null> {
  // The simulation starts the same way for everybody.
  if (resolveMode() !== "testnet") return new MockClient(new MockWorld(), "").price();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("too long")), PATIENCE_MS);
  });
  try {
    return await Promise.race([read({ timeoutMs: 8_000 }), tooLong]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The same, read at most every two minutes however many visitors there are. A failure is tried again sooner. */
export async function cachedPrice(): Promise<PriceInfo | null> {
  "use cache";
  const price = await priceToShow();
  cacheLife({ stale: 30, revalidate: price === null ? 30 : 120, expire: 600 });
  return price;
}
