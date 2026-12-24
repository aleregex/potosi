/**
 * USDC brought from another chain with Circle's CCTP: which token it is on
 * Stellar testnet and the one real transfer this project ran. No network here.
 * Sources: docs/cctp.md and docs/evidence/cctp.txt.
 */
import type { Address } from "./client";

/** Circle's test USDC on Stellar testnet, the token CCTP mints (docs/cctp.md). */
export const CCTP_USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

export const RECORDED_TRANSFER = {
  amount: 10_000_000n,
  date: "24 December 2026",
  recipient: "GCUV225RQ5H5BCKF72Q3H7MR5DJT3LHZNI42G73JOZTYDI65LBIUBIND" as Address,
  burnTx: "0xf9c02e6c39d0cb9e79b5dc43a41e8ce178aa7f5a531f9dba00aed938e3a7730d",
  mintTx: "8d17239c04f5bcd8710cd35684bfc6cc21bb75ae7790178a6441b847dc28071a",
  burnUrl: "https://sepolia.etherscan.io/tx/0xf9c02e6c39d0cb9e79b5dc43a41e8ce178aa7f5a531f9dba00aed938e3a7730d",
  mintUrl: "https://stellar.expert/explorer/testnet/tx/8d17239c04f5bcd8710cd35684bfc6cc21bb75ae7790178a6441b847dc28071a",
} as const;

/** The three test USDCs the project meets. They are different tokens. */
export interface BridgeBalances {
  /** Circle's, the one CCTP mints. null while the account is not set up to hold it. */
  circle: bigint | null;
  /** The one in the Soroswap pool. */
  swapPool: bigint | null;
  /** The one in the Blend lending pool. */
  lendingPool: bigint | null;
}

export interface Bridge {
  simulated: boolean;
  /** The visitor's balances. null without an account. */
  own: BridgeBalances | null;
  /** What the recorded transfer's recipient holds now. null when it is not read from the network. */
  recipientNow: bigint | null;
}
