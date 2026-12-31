/**
 * Stand-ins for what Pollar sends: a recorded transaction, signed by its own
 * account, wrapped in a fee bump that a throwaway key signs and pays, with the
 * result as the network writes it for one. Nothing here was ever sent.
 */
import { Keypair, Networks, TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";
import type { RecordedTx } from "../../scripts/lib/ledger-record";

/** One stand-in of the account that pays. */
export const sponsor = Keypair.random();
/** What the stand-in is charged, in stroops. */
export const CHARGED = 171_298n;

export function wrapped(recorded: RecordedTx, payer: Keypair = sponsor): RecordedTx {
  const inner = TransactionBuilder.fromXdr(recorded.envelopeXdr, Networks.TESTNET) as Transaction;
  const bump = TransactionBuilder.buildFeeBumpTransaction(payer, "10000000", inner, Networks.TESTNET);
  bump.sign(payer);
  const { result } = xdr.TransactionResult.fromXdr(recorded.resultXdr, "base64");
  if (result.type !== "txSuccess") throw new Error("only a transaction that succeeded is wrapped here");
  const within = new xdr.InnerTransactionResult({ feeCharged: 0n, result: xdr.InnerTransactionResultResult.txSuccess(result.results), ext: xdr.InnerTransactionResultExt.v0() });
  const pair = new xdr.InnerTransactionResultPair({ transactionHash: new xdr.Hash(inner.hash()), result: within });
  const outer = new xdr.TransactionResult({ feeCharged: CHARGED, result: xdr.TransactionResultResult.txFeeBumpInnerSuccess(pair), ext: xdr.TransactionResultExt.v0() });
  return { ...recorded, hash: Buffer.from(bump.hash()).toString("hex"), envelopeXdr: bump.toXdr(), resultXdr: outer.toXdr("base64") };
}
