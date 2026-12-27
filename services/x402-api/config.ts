/** Configuration from the environment. See .env.example. */
import { spawnSync } from "node:child_process";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { NETWORK } from "./protocol.ts";

export const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
export const TESTNET_HORIZON_URL = "https://horizon-testnet.stellar.org";

export interface Config {
  host: string;
  port: number;
  payTo: string;
  rpcUrl: string;
  horizonUrl: string;
  maxFeeStroops: number | undefined;
  /** Settlements sent in a day (UTC) for one payer, and for all of them. */
  dailyPerPayer: number | undefined;
  dailyTotal: number | undefined;
  publicUrl: string | undefined;
}

type Env = Record<string, string | undefined>;

function number(env: Env, name: string, fallback: number | undefined, max: number) {
  const text = env[name];
  if (!text) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0 || value > max) throw new Error(`${name} must be a number up to ${max}`);
  return value;
}

export function readConfig(env: Env): Config {
  if (env.X402_NETWORK && env.X402_NETWORK !== NETWORK) {
    throw new Error(`X402_NETWORK must be ${NETWORK}. Mainnet and other networks are refused.`);
  }
  const payTo = env.X402_PAY_TO ?? "";
  if (!StrKey.isValidEd25519PublicKey(payTo) && !StrKey.isValidContract(payTo)) {
    throw new Error("X402_PAY_TO must be the address that receives the payments (G... or C...)");
  }
  return {
    host: env.X402_HOST || "127.0.0.1",
    port: number(env, "X402_PORT", 4021, 65_535)!,
    payTo,
    rpcUrl: env.X402_RPC_URL || TESTNET_RPC_URL,
    horizonUrl: env.X402_HORIZON_URL || TESTNET_HORIZON_URL,
    maxFeeStroops: number(env, "X402_MAX_FEE_STROOPS", undefined, 10_000_000),
    dailyPerPayer: number(env, "X402_DAILY_PER_PAYER", undefined, 1_000_000),
    dailyTotal: number(env, "X402_DAILY_TOTAL", undefined, 1_000_000),
    publicUrl: env.X402_PUBLIC_URL || undefined,
  };
}

/** The keypair of a `stellar` CLI identity, read into memory and nowhere else. */
export function identityKeypair(name: string, configDir?: string): Keypair {
  const args = ["keys", "secret", name, ...(configDir ? ["--config-dir", configDir] : [])];
  const result = spawnSync("stellar", args, { encoding: "utf8", timeout: 30_000 });
  // The CLI's output is not repeated: it could hold the key.
  if (result.error || result.status !== 0) throw new Error(`the stellar CLI gave no key for the identity ${name}`);
  return Keypair.fromSecret(result.stdout.trim());
}

export function facilitatorKeypair(env: Env): Keypair {
  if (env.X402_FACILITATOR_SECRET) {
    try {
      return Keypair.fromSecret(env.X402_FACILITATOR_SECRET);
    } catch {
      throw new Error("X402_FACILITATOR_SECRET is not a Stellar secret key");
    }
  }
  if (env.X402_FACILITATOR_IDENTITY) {
    return identityKeypair(env.X402_FACILITATOR_IDENTITY, env.X402_FACILITATOR_CONFIG_DIR);
  }
  throw new Error("set X402_FACILITATOR_IDENTITY or X402_FACILITATOR_SECRET");
}
