/**
 * How scripts/deploy-price.sh records itself in deployments/testnet.json: its
 * entries are merged in and every other entry (bond, ptsi, vault) is kept.
 */

export interface PriceEntries {
  network: string;
  accounts: Record<string, string>;
  price: unknown;
  testOracles: unknown;
}

type Deployment = Record<string, unknown>;

/** Parses the current file, `undefined` when there is none yet. */
function parse(current: string | undefined, network: string): Deployment {
  if (current === undefined) return {};
  const found = JSON.parse(current) as Deployment;
  if (found.network !== network) {
    throw new Error(`the file is for "${String(found.network)}", not ${network}`);
  }
  return found;
}

/** Refuses to replace a recorded price contract or test oracles without `fresh`. */
export function assertCanRecordPrice(
  current: string | undefined,
  network: string,
  fresh: boolean,
): void {
  const found = parse(current, network);
  if (!fresh && (found.price !== undefined || found.testOracles !== undefined)) {
    throw new Error(
      "the file already names a price contract or test oracles. " +
        "Not overwriting it; use --fresh for new instances.",
    );
  }
}

/** The new content of the file. */
export function mergePriceDeployment(
  current: string | undefined,
  entries: PriceEntries,
  fresh: boolean,
): string {
  assertCanRecordPrice(current, entries.network, fresh);
  const found = parse(current, entries.network);
  const merged = {
    ...found,
    network: entries.network,
    accounts: { ...(found.accounts as object | undefined), ...entries.accounts },
    price: entries.price,
    testOracles: entries.testOracles,
  };
  return `${JSON.stringify(merged, null, 2)}\n`;
}
