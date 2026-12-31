/** The sponsor's settings, all from the environment. Testnet only. */
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { webOrigin } from "./origin.ts";

export interface Limits {
  /** Sponsored calls one account may have in a day (UTC). */
  dailyPerAccount: number;
  /** Sponsored calls in a day for everybody together: what caps the sponsor's loss. */
  dailyTotal: number;
  /** Requests a minute from one address that can be read, and as many that are refused. */
  perMinute: number;
  /**
   * Sponsored calls a minute for everybody at one origin together. Without it, `perMinute`.
   * The three below are what keeps one sender from taking what everybody shares: each is a
   * part of a shared limit, and none of them refuses a caller whose address is not known.
   */
  originPerMinute?: number;
  /** Sponsored calls a minute from one address, whatever accounts they are for. Without it, no limit of its own. */
  paidPerMinute?: number;
  /** Sponsored calls a day (UTC) from one address, whatever accounts they are for. Without it, no limit of its own. */
  dailyPerAddress?: number;
}

export interface Config {
  keypair: Keypair;
  port: number;
  /** Web origins that may ask. */
  origins: string[];
  rpcUrl: string;
  /** Highest fee the sponsor pays for one transaction, in stroops. */
  maxFee: bigint;
  limits: Limits;
}

function positive(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const text = env[name];
  if (text === undefined || text === "") return fallback;
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive whole number.`);
  return value;
}

/**
 * The limits that are not set follow the ones that are, so that a deployment which
 * only names the older three keeps their proportions: the origin has three times
 * the minute of one address, of which half may be paid for, and one address has
 * the day of one account and a half.
 */
function readLimits(env: Record<string, string | undefined>): Required<Limits> {
  const dailyPerAccount = positive(env, "POTOSI_SPONSOR_DAILY_PER_ACCOUNT", 40);
  const perMinute = positive(env, "POTOSI_SPONSOR_PER_MINUTE", 20);
  return {
    dailyPerAccount,
    dailyTotal: positive(env, "POTOSI_SPONSOR_DAILY_TOTAL", 500),
    perMinute,
    originPerMinute: positive(env, "POTOSI_SPONSOR_ORIGIN_PER_MINUTE", perMinute * 3),
    paidPerMinute: positive(env, "POTOSI_SPONSOR_PAID_PER_MINUTE", Math.ceil(perMinute / 2)),
    dailyPerAddress: positive(env, "POTOSI_SPONSOR_DAILY_PER_ADDRESS", Math.ceil(dailyPerAccount * 1.5)),
  };
}

export function readConfig(env: Record<string, string | undefined>): Config {
  const passphrase = env.POTOSI_SPONSOR_NETWORK_PASSPHRASE;
  if (passphrase && passphrase !== Networks.TESTNET) throw new Error("The sponsor runs on Stellar testnet only.");
  const secret = env.POTOSI_SPONSOR_SECRET;
  if (!secret) throw new Error("Set POTOSI_SPONSOR_SECRET to the secret key of a funded testnet account.");
  let keypair: Keypair;
  try {
    keypair = Keypair.fromSecret(secret);
  } catch {
    // The library's error could repeat the value.
    throw new Error("POTOSI_SPONSOR_SECRET is not a Stellar secret key.");
  }
  const origins = (env.POTOSI_SPONSOR_ORIGINS || "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean)
    // Written as a request's origin is compared.
    .map((origin) => webOrigin(origin) ?? origin);
  if (origins.includes("*")) throw new Error("POTOSI_SPONSOR_ORIGINS must list the origins: * is not accepted.");
  return {
    keypair,
    port: positive(env, "POTOSI_SPONSOR_PORT", 8787),
    origins,
    rpcUrl: env.POTOSI_SPONSOR_RPC_URL || "https://soroban-testnet.stellar.org",
    maxFee: BigInt(positive(env, "POTOSI_SPONSOR_MAX_FEE_STROOPS", 20_000_000)),
    limits: readLimits(env),
  };
}
