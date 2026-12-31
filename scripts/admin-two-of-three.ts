/**
 * Says how the testnet admin account is signed for and how to make it need 2 of
 * its 3 signatures, and records it afterwards. It only reads the account: it
 * never signs, never runs the `stellar` CLI and takes no secret. You run the
 * commands it prints.
 *
 * Usage: pnpm admin:signers [--check] [--record --holder "<G...>:<who>:<relation>" (three times)]
 *          [--second-key <G...> --third-key <G...>] [--second <identity>] [--third <identity>]
 *          [--admin <identity>] [--account <G...>] [--config-dir <folder>] [--out <file>]
 *
 *   (nothing)      the signers and thresholds now, and the commands in order
 *   --check        the signers, weights and thresholds; exits 0 only if there
 *                  are three signers and every threshold needs two of them
 *   --record       after the change: writes docs/evidence/admin-signers.json
 *   --holder       who holds a key and their relation to the author, as you say. A
 *                  neutral label, like "signer 2", does instead of a name
 *   --second-key, --third-key
 *                  the public keys of two other people, who keep their own keys
 *   --second/third names of the two extra `stellar` identities
 *   --admin        name of the admin's identity (potosi-issuer)
 *   --account, --config-dir
 *                  another account and another CLI folder, to rehearse. With
 *                  --account, --record needs --out
 *
 * Testnet only: the account is read from testnet's Horizon, and every command
 * names testnet.
 */
import { readFileSync, writeFileSync } from "node:fs";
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
import { ADMIN_FILE, adminProblems, holderProblems, parseHolder, type AdminRecord } from "./lib/admin-record.ts";

const HORIZON = "https://horizon-testnet.stellar.org";

async function read<T>(path: string): Promise<T> {
  const response = await fetch(`${HORIZON}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`testnet Horizon answered ${response.status} for ${path || "/"}`);
  return (await response.json()) as T;
}

interface Operations {
  _embedded: { records: Array<{ type: string; source_account: string; transaction_hash: string }> };
}

/** Writes the record, found on testnet: the holders as given, and the last transaction that set the account's options. */
async function record(address: string, account: AccountSigners, holders: string[], out: string | URL): Promise<void> {
  const named = holders.map(parseHolder);
  const found = [...notTwoOfThree(account), ...holderProblems(named, account)];
  if (found.length > 0) throw new Error(`nothing was recorded:\n- ${found.join("\n- ")}`);
  const { _embedded } = await read<Operations>(`/accounts/${address}/operations?order=desc&limit=200`);
  const set = _embedded.records.find(({ type, source_account }) => type === "set_options" && source_account === address);
  if (!set) throw new Error("testnet shows no set_options among the last operations of the account");
  const transaction = await read<{ created_at: string; envelope_xdr: string }>(`/transactions/${set.transaction_hash}`);
  const written: AdminRecord = {
    about:
      "Who holds the three keys of the testnet admin account, which needs two of them, and the transaction that added two. " +
      "Made by pnpm admin:signers --record. The keys and the transaction are testnet's; who holds each is as stated by whoever ran it.",
    network: "testnet",
    account: address,
    signers: named,
    recordedAt: new Date().toISOString(),
    transaction: { hash: set.transaction_hash, createdAt: transaction.created_at, envelopeXdr: transaction.envelope_xdr },
  };
  const wrong = adminProblems(written, address);
  if (wrong.length > 0) throw new Error(`nothing was recorded, the last set_options is not the change to 2 of 3:\n- ${wrong.join("\n- ")}`);
  writeFileSync(out, `${JSON.stringify(written, null, 2)}\n`);
  for (const { key, who, relation } of named) console.log(`${key}  ${who} (${relation})`);
  console.log(`set by https://stellar.expert/explorer/testnet/tx/${set.transaction_hash} on ${transaction.created_at}`);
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
      record: { type: "boolean" },
      holder: { type: "string", multiple: true },
      "second-key": { type: "string" },
      "third-key": { type: "string" },
      out: { type: "string" },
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
  const [second, third] = [values["second-key"], values["third-key"]];
  if ((second === undefined) !== (third === undefined)) throw new Error("--second-key and --third-key go together");
  const theirs = second === undefined || third === undefined ? undefined : { second, third };
  const names = { admin: values.admin, second: values.second, third: values.third, configDir: values["config-dir"], account: values.account, theirs };
  checkNames(names);
  const address = values.account ?? deployment.accounts.admin;
  if (!/^G[A-Z2-7]{55}$/.test(address)) throw new Error("--account takes the public address of an account");
  assertTestnet(deployment.network, (await read<{ network_passphrase: string }>("")).network_passphrase);
  const account = await read<AccountSigners>(`/accounts/${address}`);

  if (values.record) {
    if (values.account !== undefined && values.account !== deployment.accounts.admin && values.out === undefined) {
      throw new Error("another account is a rehearsal: give --out, the record of the evidence is of the deployed admin alone");
    }
    await record(address, account, values.holder ?? [], values.out ?? new URL(`../${ADMIN_FILE}`, import.meta.url));
    console.log(`recorded in ${values.out ?? ADMIN_FILE}`);
    return 0;
  }

  if (values.check) {
    console.log(describeSigners(account).join("\n"));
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
