/** The sponsor's settings, all from the environment. Testnet only. */
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { webOrigin } from "./origin.ts";

export interface Limits {
  /** Sponsored calls one account may have in a day (UTC). */
  dailyPerAccount: number;
  /** Sponsored calls in a day for everybody together: what caps the sponsor's loss. */
  dailyTotal: number;
  /** Requests a minute from one origin, and from one address. */
  perMinute: number;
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
    limits: {
      dailyPerAccount: positive(env, "POTOSI_SPONSOR_DAILY_PER_ACCOUNT", 40),
      dailyTotal: positive(env, "POTOSI_SPONSOR_DAILY_TOTAL", 500),
      perMinute: positive(env, "POTOSI_SPONSOR_PER_MINUTE", 20),
    },
  };
}
