/** The command line of scripts/helper.ts, and the network behind one round. */
import { appendFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { mergeEvents } from "../../lib/potosi/accounts.ts";
import { readVaultEvents } from "../../lib/potosi/soroban/account-events.ts";
import { encodeAddress, readAgentGrant } from "../../lib/potosi/soroban/codec.ts";
import { TESTNET_DEPLOYMENT } from "../../lib/potosi/soroban/deployment.ts";
import { SorobanNetwork } from "../../lib/potosi/soroban/network.ts";
import { json, recordOfThisVault } from "./accounts-record.ts";
import { cli, type Signer } from "./break-it-net.ts";
import { accountsOf, failures, failureSummary, HELPER_IDENTITY, helperAddress, roundFile, runRound, summaryOf, type Round } from "./helper.ts";
import { check } from "./keeper-net.ts";
import { reasonOf } from "./reason.ts";

/** One round on testnet, signed by `helper`: the accounts of /accounts, and a check for each that named it. */
export async function roundOnTestnet(helper: Signer, log: (line: string) => void = (line) => console.log(line)): Promise<Round> {
  const { vault } = TESTNET_DEPLOYMENT;
  const kept = recordOfThisVault();
  const { events, now, searchedFrom } = await readVaultEvents();
  const network = new SorobanNetwork();
  return runRound(
    {
      agentOf: async (user) => readAgentGrant(await network.view(vault, "agent_of", [encodeAddress(user)])),
      check: (user) => check(user, helper, (line) => console.error(line)),
      clock: Date.now,
      log,
    },
    {
      helper: helper.address,
      vault,
      accounts: accountsOf(mergeEvents(kept?.events ?? [], events)),
      now,
      gap: kept === null || kept.gaps.length > 0 || searchedFrom > kept.recordedAt,
    },
  );
}

/** The CLI's key for the recorded address. Another key would sign for a helper that nobody named. */
function hostedSigner(address: string): Signer {
  const found = cli(["keys", "public-key", HELPER_IDENTITY]);
  if (!found.ok) throw new Error(`the CLI has no identity ${HELPER_IDENTITY}`);
  if (found.stdout !== address) throw new Error(`the key of ${HELPER_IDENTITY} is that of ${found.stdout}, and deployments/testnet.json records ${address}`);
  return { name: HELPER_IDENTITY, address, options: [] };
}

function summarize(text: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, text);
}

export async function main(): Promise<number> {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  const address = helperAddress(json("deployments/testnet.json"));
  if (address === null) {
    console.error("helper: deployments/testnet.json records no helper.address, so nothing was checked and nothing was sent");
    return 0;
  }
  const startedAt = new Date().toISOString();
  try {
    const round = await roundOnTestnet(hostedSigner(address));
    if (values.out !== undefined) writeFileSync(values.out, roundFile(round));
    summarize(summaryOf(round));
    const failed = failures(round).length;
    console.error(`helper: ${round.accounts.served} of ${round.accounts.total} accounts named this helper; ${round.checks.length} checks, ${failed} failed`);
    if (round.gap) console.error("helper: some events were never read, so an account may be missing: pnpm record:accounts");
    return failed === 0 ? 0 : 1;
  } catch (error) {
    const reason = reasonOf(error);
    if (values.out !== undefined) writeFileSync(values.out, `${JSON.stringify({ network: "testnet", helper: address, startedAt, error: reason }, null, 2)}\n`);
    summarize(failureSummary(reason, startedAt));
    throw error;
  }
}
