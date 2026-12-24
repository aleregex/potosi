/** The three readings sold by `GET /price`, from the price contract on testnet. */
import {
  Account,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";

/** Source of the reads: the all-zero key. A simulation needs no signature. */
const NOBODY = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

export interface Prices {
  /** Official value plus accrued interest, dollars per bond with 7 decimals. */
  officialPriceWithInterest: string;
  /** Median of the market readings, same units. */
  marketPrice: string;
  /** Share of the collateral's value that can be borrowed now, in basis points. */
  borrowingLimitBps: number;
  priceContract: string;
  network: string;
}

/** Decimal text of an amount with 7 decimals. */
export function decimal7(value: bigint): string {
  return `${value / 10_000_000n}.${(value % 10_000_000n).toString().padStart(7, "0")}`;
}

export async function readPrices(
  server: Pick<rpc.Server, "simulateTransaction">,
  priceContract: string,
): Promise<Prices> {
  const read = async (method: string): Promise<bigint> => {
    const transaction = new TransactionBuilder(new Account(NOBODY, "0"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(new Contract(priceContract).call(method))
      .setTimeout(0)
      .build();
    const reply = await server.simulateTransaction(transaction);
    if (!rpc.Api.isSimulationSuccess(reply) || !reply.result) {
      const why = "error" in reply ? reply.error.split("\n")[0] : "no result";
      throw new Error(`the price contract gives no ${method}: ${why}`);
    }
    return BigInt(scValToNative(reply.result.retval) as bigint | number);
  };
  const [official, market, limit] = await Promise.all([
    read("nav_accrued"),
    read("oracle_median"),
    read("max_ltv_bps"),
  ]);
  return {
    officialPriceWithInterest: decimal7(official),
    marketPrice: decimal7(market),
    borrowingLimitBps: Number(limit),
    priceContract,
    network: "stellar:testnet",
  };
}
