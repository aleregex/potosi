/**
 * The Blend v2 pool on testnet: what `SorobanClient` reads from it and the
 * calls it makes. The function names are the ones the deployed pool answers to,
 * as scripts/lib/blend-net.ts and scripts/blend-demo.ts use them.
 */
import { Asset, Networks, nativeToScVal } from "@stellar/stellar-sdk";
import type { Address } from "../client";
import { PotosiError, isPotosiError } from "../errors";
import {
  PRICE_MAX_AGE_SECS,
  REQUEST,
  checkLending,
  fromBTokens,
  fromDTokens,
  lendingAccount,
  lendingChanges,
  poolRefusal,
  type Lending,
  type LendingAction,
  type LendingChange,
  type LendingHoldings,
  type LendingReceipt,
} from "../lending";
import { SCALE } from "../units";
import {
  encodeAddress,
  encodeAmount,
  encodeAsset,
  hostError,
  readAmount,
  readInteger,
  readOraclePrice,
  readPoolConfig,
  readPoolPositions,
  readPoolReserve,
} from "./codec";
import { transactionUrl } from "./deployment";
import type { Invocation, SorobanNetwork } from "./network";
import type { Signers } from "./signer";

/** The pool's error numbers are four digits; a token's are small. */
const FIRST_POOL_ERROR = 1000;
/** A Stellar asset contract's refusal of an account that cannot hold the asset yet. */
const NO_TRUSTLINE = 13;
/** How long a swap stays valid. */
const SWAP_SECS = 300;

/** A token balance, or null when the token refuses to answer for this account. */
export async function balanceOrNull(network: SorobanNetwork, token: string, account: Address): Promise<bigint | null> {
  try {
    return readAmount(await network.view(token, "balance", [encodeAddress(account)]));
  } catch (error) {
    if (isPotosiError(error) && error.errorName !== "NetworkUnavailable") return null;
    throw error;
  }
}

export async function readLending(network: SorobanNetwork, user: Address | null): Promise<Lending> {
  const { lending, ptsi } = network.deployment;
  if (lending === null) return { available: false };
  const { pool, usdc } = lending;
  const reserve = (asset: string) => network.view(pool, "get_reserve", [encodeAddress(asset)]).then(readPoolReserve);
  const [config, collateral, borrowed, now] = await Promise.all([
    network.view(pool, "get_config").then(readPoolConfig),
    reserve(ptsi),
    reserve(usdc),
    network.ledgerTime(),
  ]);
  const price = async (asset: string) => {
    const [reply, decimals] = await Promise.all([
      network.view(config.oracle, "lastprice", [encodeAsset(["Stellar", asset])]),
      network.view(config.oracle, "decimals").then(readInteger),
    ]);
    return readOraclePrice(reply, decimals);
  };
  const [ptsiPrice, usdcPrice] = await Promise.all([price(ptsi), price(usdc)]);

  const totals = {
    ptsiSupplied: fromBTokens(collateral.bSupply, collateral.bRate),
    usdcSupplied: fromBTokens(borrowed.bSupply, borrowed.bRate),
    usdcBorrowed: fromDTokens(borrowed.dSupply, borrowed.dRate),
  };
  const priced = ptsiPrice !== null && usdcPrice !== null;
  const priceAgeSecs = priced ? Math.max(0, now - Math.min(ptsiPrice.timestamp, usdcPrice.timestamp)) : null;
  // Status 0 and 1 are the ones in which a Blend pool lends.
  const lends = config.status <= 1 && priceAgeSecs !== null && priceAgeSecs <= PRICE_MAX_AGE_SECS;

  let account = null;
  if (user !== null) {
    const [ptsiWallet, usdcWallet, positions] = await Promise.all([
      network.view(ptsi, "balance", [encodeAddress(user)]).then(readAmount),
      balanceOrNull(network, usdc, user),
      network.view(pool, "get_positions", [encodeAddress(user)]).then(readPoolPositions),
    ]);
    const holdings: LendingHoldings = {
      ptsiWallet,
      usdcWallet,
      supplied: fromBTokens(positions.collateral(collateral.index), collateral.bRate),
      owed: fromDTokens(positions.liabilities(borrowed.index), borrowed.dRate),
    };
    const terms = {
      cFactor: collateral.cFactor,
      lFactor: borrowed.lFactor,
      maxUtil: borrowed.maxUtil,
      minCollateral: config.minCollateral,
      // Without a price nothing can be borrowed; 1 keeps the arithmetic defined.
      ptsiPrice: ptsiPrice?.price ?? SCALE,
      usdcPrice: usdcPrice?.price ?? SCALE,
    };
    account = lendingAccount(holdings, terms, totals);
    if (!lends) account = { ...account, canBorrow: 0n };
  }
  return { available: true, pool, simulated: false, lends, totals, priceAgeSecs, account };
}

interface Prepared {
  invocation: Invocation;
  changes: LendingChange[];
  /** `CODE:ISSUER` of the asset the account still has to accept. */
  trust: string | null;
}

/** Works out the call of an action and asks the pool whether it would accept it. Sends nothing. */
export async function prepareLending(network: SorobanNetwork, signer: Address, action: LendingAction): Promise<Prepared> {
  const { lending, ptsi, swapRouter } = network.deployment;
  const { kind, user, amount } = action;
  if (signer !== user) throw new PotosiError("NotAuthorized");
  if (lending === null) throw new PotosiError("NotAvailable");
  const { pool, usdc } = lending;
  const read = await readLending(network, user);
  if (!read.available || read.account === null) throw new PotosiError("NotAvailable");
  const held = read.account;
  checkLending(action, held);

  let invocation: Invocation;
  let received = 0n;
  if (kind === "interest") {
    const path = nativeToScVal([Asset.native().contractId(Networks.TESTNET), usdc], { type: ["address", "address"] });
    const quoted = await network.view(swapRouter, "router_get_amounts_out", [encodeAmount(amount), path]);
    if (!Array.isArray(quoted)) throw new PotosiError("NetworkUnavailable");
    received = readAmount(quoted[1]);
    const deadline = (await network.ledgerTime()) + SWAP_SECS;
    invocation = {
      contractId: swapRouter,
      method: "swap_exact_tokens_for_tokens",
      args: [
        encodeAmount(amount),
        // At least 95% of the quote, as blend:demo asks.
        encodeAmount((received * 95n) / 100n),
        path,
        encodeAddress(user),
        nativeToScVal(BigInt(deadline), { type: "u64" }),
      ],
    };
  } else {
    const type = { supply: REQUEST.supplyCollateral, borrow: REQUEST.borrow, repay: REQUEST.repay, withdraw: REQUEST.withdrawCollateral }[kind];
    const asset = kind === "supply" || kind === "withdraw" ? ptsi : usdc;
    const request = nativeToScVal(
      { address: asset, amount, request_type: type },
      { type: { address: ["symbol", "address"], amount: ["symbol", "i128"], request_type: ["symbol", "u32"] } },
    );
    const who = encodeAddress(user);
    invocation = { contractId: pool, method: "submit", args: [who, who, who, nativeToScVal([request])] };
  }

  // A contract account holds any asset. An account of the network has to accept it first.
  const needsTrust = held.usdcWallet === null && (kind === "borrow" || kind === "interest") && user.startsWith("G");
  const trust = needsTrust ? String(await network.view(usdc, "name")) : null;
  const refused = await network.refusal(user, invocation);
  if (refused !== null) {
    const code = Number(refused.match(/Error\(Contract, #(\d+)\)/)?.[1] ?? NaN);
    // The missing trustline is added before sending; the pool checks the loan before it pays.
    if (!(trust !== null && code === NO_TRUSTLINE)) throw code >= FIRST_POOL_ERROR ? poolRefusal(code) : hostError(refused);
  }
  return { invocation, changes: lendingChanges(action, held, received), trust };
}

/** The pool's refusal of a transaction that the dry run let through. */
function inPoolWords(error: unknown): unknown {
  const code = isPotosiError(error) ? Number(error.message.match(/^Contract error (\d+)\./)?.[1] ?? NaN) : NaN;
  return code >= FIRST_POOL_ERROR ? poolRefusal(code) : error;
}

export async function sendLending(network: SorobanNetwork, signers: Signers, signer: Address, action: LendingAction): Promise<LendingReceipt> {
  const signing = signers(signer);
  if (signing === null) throw new PotosiError("NotAuthorized");
  return network.exclusively(signer, async () => {
    const { invocation, changes, trust } = await prepareLending(network, signer, action);
    if (trust !== null) {
      if (!signing.trust) throw new PotosiError("NotAvailable");
      await signing.trust(trust);
    }
    try {
      const { hash } = await signing.send(invocation);
      return { changes, hash, simulated: false, explorerUrl: transactionUrl(hash) };
    } catch (error) {
      throw inPoolWords(error);
    }
  });
}
