/**
 * Says how the testnet admin account is signed for and how to make it need 2 of
 * its 3 signatures. It only reads the account: it never signs, never runs the
 * `stellar` CLI and takes no secret. You run the commands it prints.
 *
 * Usage: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/admin-two-of-three.ts [--check]
 *          [--second <identity>] [--third <identity>]
 *          [--admin <identity>] [--account <G...>] [--config-dir <folder>]
 *
 *   (nothing)      the signers and thresholds now, and the commands in order
 *   --check        exits 0 only if the account needs 2 of 3
 *   --second/third names of the two extra `stellar` identities
 *   --admin        name of the admin's identity (potosi-issuer)
 *   --account, --config-dir
 *                  another account and another CLI folder, to rehearse
 *
 * Testnet only: the account is read from testnet's Horizon, and every command
 * names testnet.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  CLEAN_SHELL,
  afterSteps,
  assertTestnet,
  checkNames,
  describeSigners,
  notTwoOfThree,
  setupSteps,
  shape,
  warnings,
  type AccountSigners,
  type Step,
} from "./lib/admin-two-of-three.ts";

const HORIZON = "https://horizon-testnet.stellar.org";

async function read<T>(path: string): Promise<T> {
  const response = await fetch(`${HORIZON}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`testnet Horizon answered ${response.status} for ${path || "/"}`);
  return (await response.json()) as T;
}

function print(steps: Step[]): void {
  steps.forEach(({ title, commands, expect }, index) => {
    console.log(`\n# ${index + 1}. ${title}\n${commands}\n# Expect: ${expect}`);
  });
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      check: { type: "boolean" },
      admin: { type: "string", default: "potosi-issuer" },
      second: { type: "string", default: "potosi-admin-2" },
      third: { type: "string", default: "potosi-admin-3" },
      account: { type: "string" },
      "config-dir": { type: "string" },
    },
  });
  const deployment = JSON.parse(readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8")) as {
    network: string;
    accounts: { admin: string; sources?: string };
  };
  const names = { admin: values.admin, second: values.second, third: values.third, configDir: values["config-dir"], account: values.account };
  checkNames(names);
  const address = values.account ?? deployment.accounts.admin;
  if (!/^G[A-Z2-7]{55}$/.test(address)) throw new Error("--account takes the public address of an account");
  assertTestnet(deployment.network, (await read<{ network_passphrase: string }>("")).network_passphrase);
  const account = await read<AccountSigners>(`/accounts/${address}`);

  if (values.check) {
    const found = notTwoOfThree(account);
    if (found.length === 0) console.log(`OK: ${address} needs 2 of 3 signatures`);
    else console.log(`NOT 2 of 3: ${address}\n- ${found.join("\n- ")}`);
    return found.length === 0 ? 0 : 1;
  }

  console.log(warnings(deployment.accounts.sources).join("\n"));
  console.log(`\nAccount ${address} on testnet\n${describeSigners(account).join("\n")}`);
  const now = shape(account, address);
  if (now === "other") {
    console.log("\nThis is neither one key alone nor 2 of 3. No commands: look at the signers above first.");
    return 1;
  }
  console.log(`\nRun from the root of the repository. This script runs none of it.\n\n${CLEAN_SHELL}`);
  if (now === "one-key") print(setupSteps(names));
  else console.log("\nIt already needs 2 of 3 signatures.");
  console.log("\nAfterwards:");
  print(afterSteps(names));
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`admin-two-of-three: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
