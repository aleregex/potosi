/**
 * The EVM side of `pnpm cctp`, through Foundry's `cast`.
 *
 * `cast` takes a private key only as an argument, which every process on the
 * machine can read, or from a prompt. So the key is written for the length of
 * one command into an encrypted keystore in a temporary directory only this user
 * can read, and `cast` is pointed at it with ETH_KEYSTORE and ETH_PASSWORD.
 * Nothing secret is ever an argument. Your Foundry keystores are not touched.
 */
import { spawnSync } from "node:child_process";
import { createCipheriv, pbkdf2Sync, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertSepolia, burnCall, SEPOLIA } from "./cctp.ts";
import type { Ports, Signed, Transfer } from "./cctp-flow.ts";

const TIMEOUT_MS = 120_000;

/** The environment of a child process: no secret of this one, no override of the tool. */
export function childEnv(env: Record<string, string | undefined>, drop: RegExp): NodeJS.ProcessEnv {
  const clean = { ...env } as NodeJS.ProcessEnv;
  for (const name of Object.keys(clean)) {
    if (drop.test(name) || /SECRET|PRIVATE_KEY|MNEMONIC|PASSWORD/.test(name)) delete clean[name];
  }
  return clean;
}

function cast(args: string[], extra: Record<string, string> = {}, input?: string): string {
  const env = { ...childEnv(process.env, /^(ETH_|CAST_|FOUNDRY_)/), ...extra };
  const result = spawnSync("cast", args, { env, input, encoding: "utf8", timeout: TIMEOUT_MS });
  if (result.error) throw new Error(`cast ${args[0]} did not run: ${result.error.message}`);
  if (result.status !== 0) {
    // The RPC address may carry an API key.
    const url = extra.ETH_RPC_URL;
    const said = url ? result.stderr.replaceAll(url, "<rpc>") : result.stderr;
    throw new Error(`cast ${args[0]} failed: ${said.trim()}`);
  }
  return result.stdout.trim();
}

/** A Web3 Secret Storage (version 3) keystore of the key, and its password. */
function keystore(privateKey: string) {
  const password = randomBytes(32).toString("hex");
  const salt = randomBytes(32);
  const iv = randomBytes(16);
  const derived = pbkdf2Sync(password, salt, 262_144, 32, "sha256");
  const cipher = createCipheriv("aes-128-ctr", derived.subarray(0, 16), iv);
  const secret = Buffer.from(privateKey.replace(/^0x/, ""), "hex");
  const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
  // Keccak-256 from `cast`, given on standard input: Node has no such hash.
  const macInput = Buffer.concat([derived.subarray(16), ciphertext]).toString("hex");
  const mac = cast(["keccak"], {}, `0x${macInput}`).slice(2);
  const file = {
    version: 3,
    id: randomUUID(),
    crypto: {
      cipher: "aes-128-ctr",
      cipherparams: { iv: iv.toString("hex") },
      ciphertext: ciphertext.toString("hex"),
      kdf: "pbkdf2",
      kdfparams: { c: 262_144, dklen: 32, prf: "hmac-sha256", salt: salt.toString("hex") },
      mac,
    },
  };
  return { json: JSON.stringify(file), password };
}

/** Runs `work` with the environment that lets `cast` sign, and removes it afterwards. */
export function withKey<T>(privateKey: string, work: (env: Record<string, string>) => T): T {
  if (!/^(0x)?[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error("POTOSI_EVM_PRIVATE_KEY is not 32 bytes of hex");
  }
  const dir = mkdtempSync(join(tmpdir(), "potosi-cctp-"));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  process.on("exit", remove);
  try {
    const { json, password } = keystore(privateKey);
    const paths = { ETH_KEYSTORE: join(dir, "keystore.json"), ETH_PASSWORD: join(dir, "password") };
    writeFileSync(paths.ETH_KEYSTORE, json, { mode: 0o600 });
    writeFileSync(paths.ETH_PASSWORD, password, { mode: 0o600 });
    return work(paths);
  } finally {
    remove();
    process.off("exit", remove);
  }
}

export const addressOfKey = (privateKey: string) =>
  withKey(privateKey, (env) => cast(["wallet", "address"], env));

export function evmClient(rpcUrl: string) {
  const rpc = { ETH_RPC_URL: rpcUrl };
  const call = (to: string, signature: string, ...args: string[]) =>
    cast(["call", to, signature, ...args], rpc);
  /** `cast call` prints large numbers as `12345 [1.234e4]`. */
  const number = (text: string) => BigInt(text.split(" ")[0]);
  return {
    assertNetwork: () => assertSepolia(Number(cast(["chain-id"], rpc))),
    weiOf: (owner: string) => BigInt(cast(["balance", owner], rpc)),
    usdcOf: (owner: string) => number(call(SEPOLIA.usdc, "balanceOf(address)(uint256)", owner)),
    allowance: (owner: string) =>
      number(
        call(SEPOLIA.usdc, "allowance(address,address)(uint256)", owner, SEPOLIA.tokenMessenger),
      ),
    rpc: (method: string, ...params: string[]) => cast(["rpc", method, ...params], rpc),
  };
}

/** The part of the flow that reads and writes Sepolia. `key` is read only to sign. */
export function evmPort(rpcUrl: string, key: () => string): Ports["evm"] {
  const client = evmClient(rpcUrl);

  function sign(owner: string, to: string, signature: string, args: string[]): Signed {
    // The next nonce, counting what is already waiting to be mined.
    const nonce = Number(cast(["nonce", owner, "--block", "pending"], { ETH_RPC_URL: rpcUrl }));
    // `--chain` binds the signature to Sepolia, whatever the node claims to be.
    const raw = withKey(key(), (env) =>
      cast(
        ["mktx", to, signature, ...args, "--nonce", String(nonce), "--chain", String(SEPOLIA.chainId)],
        { ...env, ETH_RPC_URL: rpcUrl },
      ),
    );
    return { raw, nonce, hash: cast(["keccak"], {}, raw) };
  }

  return {
    allowance: async (owner) => client.allowance(owner),
    signApprove: async ({ owner, amount }: Transfer) =>
      sign(owner, SEPOLIA.usdc, "approve(address,uint256)", [SEPOLIA.tokenMessenger, amount]),
    signBurn: async (transfer: Transfer) => {
      const burn = burnCall(
        BigInt(transfer.amount),
        BigInt(transfer.maxFee),
        transfer.finality,
        transfer.destination,
      );
      return sign(transfer.owner, SEPOLIA.tokenMessenger, burn.signature, burn.args);
    },
    broadcast: async (raw) => {
      cast(["publish", "--async", raw], { ETH_RPC_URL: rpcUrl });
    },
    receipt: async (hash) => {
      const found = JSON.parse(client.rpc("eth_getTransactionReceipt", hash)) as {
        status: string;
      } | null;
      if (!found) return null;
      return found.status === "0x1" ? "success" : "reverted";
    },
    minedCount: async (owner) => Number(cast(["nonce", owner], { ETH_RPC_URL: rpcUrl })),
  };
}
