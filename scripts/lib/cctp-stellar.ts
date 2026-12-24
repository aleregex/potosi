/**
 * The Stellar side of `pnpm cctp`: the `stellar` CLI signs and submits, Horizon
 * answers about accounts. Keys are identities in the project's own CLI config
 * directory, never in yours. The network is named by its passphrase on every
 * call, so no configuration can point it at the public one.
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { StrKey } from "@stellar/stellar-sdk";
import { assertRecipient, assertStellarTestnet, STELLAR } from "./cctp.ts";
import { childEnv } from "./cctp-evm.ts";
import type { Ports } from "./cctp-flow.ts";

const TIMEOUT_MS = 180_000;
const NETWORK = ["--rpc-url", STELLAR.rpcUrl, "--network-passphrase", STELLAR.passphrase];

export interface StellarSettings {
  configDir: string;
  /** The identity that pays the mint's fee, and receives when no one else is named. */
  identity: string;
  horizonUrl: string;
}

export function stellarSettings(env: Record<string, string | undefined>, root: string): StellarSettings {
  return {
    configDir: resolve(root, env.POTOSI_STELLAR_CONFIG_DIR || ".potosi/stellar"),
    identity: env.POTOSI_CCTP_STELLAR_IDENTITY || "potosi-cctp",
    horizonUrl: env.NEXT_PUBLIC_POTOSI_HORIZON_URL || STELLAR.horizonUrl,
  };
}

interface Account {
  balances: { asset_code?: string; asset_issuer?: string; balance: string }[];
}

export function stellarClient(settings: StellarSettings) {
  function cli(args: string[]) {
    const env = childEnv(process.env, /^STELLAR_/);
    const result = spawnSync("stellar", args, { env, encoding: "utf8", timeout: TIMEOUT_MS });
    if (result.error) throw new Error(`stellar ${args[0]} did not run: ${result.error.message}`);
    return { ok: result.status === 0, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
  }

  function must(args: string[]) {
    const result = cli(args);
    if (!result.ok) throw new Error(`stellar ${args.slice(0, 2).join(" ")} failed:\n${result.stderr}`);
    return result;
  }

  const inProject = ["--config-dir", settings.configDir];

  async function horizon<T>(path: string): Promise<T | null> {
    const response = await fetch(`${settings.horizonUrl}${path}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
    return (await response.json()) as T;
  }

  const addressOf = (identity: string): string | null => {
    const found = cli(["keys", "public-key", identity, ...inProject]);
    return found.ok ? found.stdout : null;
  };

  const isAddress = (text: string) =>
    StrKey.isValidEd25519PublicKey(text) || StrKey.isValidContract(text);

  /** An address as given, or the address of an identity of the project. */
  function destinationOf(named: string): string {
    if (StrKey.isValidEd25519SecretSeed(named)) {
      throw new Error("that destination is a secret key: give the address or the identity's name");
    }
    if (isAddress(named)) return named;
    const address = addressOf(named);
    if (!address) throw new Error(`"${named}" is not an address or an identity in ${settings.configDir}`);
    assertRecipient(address);
    return address;
  }

  const usdcLine = (account: Account) =>
    account.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === STELLAR.usdcIssuer);

  /** A view of a contract: simulated, nothing signed. */
  const view = (id: string, ...call: string[]) =>
    JSON.parse(
      must([
        ...["contract", "invoke", "--id", id, "--source-account", STELLAR.usdcIssuer],
        ...[...NETWORK, "--send=no", "--", ...call],
      ]).stdout,
    ) as unknown;

  /** The recipient's USDC, in the 7 decimals of Stellar; `null` if it cannot hold any yet. */
  async function usdcOf(address: string): Promise<bigint | null> {
    if (StrKey.isValidContract(address)) {
      return BigInt(view(STELLAR.usdcContract, "balance", "--id", address) as string);
    }
    const account = await horizon<Account>(`/accounts/${address}`);
    const line = account && usdcLine(account);
    return line ? BigInt(line.balance.replace(".", "")) : null;
  }

  /** Makes a funded identity and its USDC trustline, when they are missing. */
  async function ensureIdentity(name: string, log: (line: string) => void): Promise<string> {
    let address = addressOf(name);
    if (!address) {
      must(["keys", "generate", name, "--fund", "--network", "testnet", ...inProject]);
      address = addressOf(name)!;
      log(`  created the identity ${name} (${address}) in ${settings.configDir}`);
    }
    let account = await horizon<Account>(`/accounts/${address}`);
    if (!account) {
      must(["keys", "fund", name, "--network", "testnet", ...inProject]);
      account = await horizon<Account>(`/accounts/${address}`);
    }
    if (!account || !usdcLine(account)) {
      must([
        ...["tx", "new", "change-trust", "--source-account", name, ...inProject, ...NETWORK],
        ...["--line", `USDC:${STELLAR.usdcIssuer}`],
      ]);
      log(`  added the USDC trustline of ${name}`);
    }
    return address;
  }

  /** Stops, before anything is burned, unless the mint will be able to pay the recipient. */
  async function prepare(destination: string, log: (line: string) => void): Promise<void> {
    await ensureIdentity(settings.identity, log);
    if (StrKey.isValidContract(destination)) {
      // A token sent to an address with no contract behind it cannot be moved.
      if (!cli(["contract", "info", "interface", "--id", destination, ...NETWORK]).ok) {
        throw new Error(`there is no contract with code at ${destination} on testnet`);
      }
      return;
    }
    if (addressOf(settings.identity) === destination) return;
    if ((await usdcOf(destination)) === null) {
      throw new Error(
        `${destination} cannot receive USDC yet: it needs to exist and to trust USDC:${STELLAR.usdcIssuer}`,
      );
    }
  }

  return {
    addressOf,
    isAddress,
    destinationOf,
    ensureIdentity,
    usdcOf,
    prepare,
    async assertNetwork() {
      const root = await horizon<{ network_passphrase: string }>("/");
      assertStellarTestnet(root?.network_passphrase ?? "unknown");
    },
    port(log: (line: string) => void): Ports["stellar"] {
      return {
        nonceUsed: async (nonce) =>
          view(STELLAR.messageTransmitter, "is_nonce_used", "--nonce", nonce.slice(2)) === true,
        ledger: async () => {
          const latest = await horizon<{ _embedded: { records: { sequence: number }[] } }>(
            "/ledgers?order=desc&limit=1",
          );
          return latest!._embedded.records[0].sequence;
        },
        prepare: (destination) => prepare(destination, log),
        mint: async (message, attestation) => {
          const result = must([
            ...["contract", "invoke", "--id", STELLAR.forwarder],
            ...["--source-account", settings.identity, ...inProject, ...NETWORK, "--send=yes", "--"],
            ...["mint_and_forward", "--message", message.slice(2)],
            ...["--attestation", attestation.slice(2)],
          ]);
          const hash = result.stderr.match(/Signing transaction: ([0-9a-f]{64})/)?.[1];
          if (!hash) throw new Error(`the mint returned no transaction hash:\n${result.stderr}`);
          return hash;
        },
      };
    },
  };
}
