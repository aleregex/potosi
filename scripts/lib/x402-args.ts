/** The arguments of scripts/x402-call.ts. */

export const USAGE = `Usage: pnpm x402:call --identity <name> [--config-dir <dir>] [--url <url>]
       pnpm x402:call --throwaway [--url <url>]

Calls the paid price API and pays 0.01 PTSI on Stellar testnet.
--identity signs with an identity of the stellar CLI that already holds PTSI.
--throwaway creates an account, gets PTSI for it through the vault and uses it.
The default URL is http://127.0.0.1:4021/price.`;

export type CallOptions =
  | { mode: "help" }
  | { mode: "identity"; url: string; identity: string; configDir: string | undefined }
  | { mode: "throwaway"; url: string };

export function parseCallArgs(args: string[]): CallOptions {
  const values: Record<string, string> = {};
  let throwaway = false;
  for (let index = 0; index < args.length; index++) {
    const name = args[index];
    if (name === "--help" || name === "-h") return { mode: "help" };
    if (name === "--throwaway") {
      throwaway = true;
      continue;
    }
    if (!["--identity", "--config-dir", "--url"].includes(name) || !args[index + 1]) {
      throw new Error(`unexpected argument ${name}\n${USAGE}`);
    }
    values[name] = args[++index];
  }
  const url = values["--url"] ?? "http://127.0.0.1:4021/price";
  const identity = values["--identity"];
  if (throwaway === Boolean(identity)) throw new Error(`give one of --identity or --throwaway\n${USAGE}`);
  if (throwaway) return { mode: "throwaway", url };
  return { mode: "identity", url, identity, configDir: values["--config-dir"] };
}
