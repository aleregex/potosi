/** The counts of what is built, for README.md and docs/verification.md, from the sources and records they count. Used by `readme-pages.ts`. */
import { percent, type CoverageRecord } from "./coverage.ts";
import { viable, type MutationRecord, type Suite } from "./mutation.ts";
import { grouped, longDate } from "./readme.ts";

export interface Built {
  /** deployments/testnet.json: our contracts, and the stand-in price sources. */
  deployed: { bond: unknown; price: unknown; ptsi: unknown; vault: unknown; testOracles: unknown[] };
  /** How many compiled contracts deployments/wasm has. */
  compiled: number;
  /** Pages of the app: the first path, and the ones behind "Advanced". */
  screens: { first: number; advanced: number };
  /** Checks that `pnpm judge` ran without a network, from docs/evidence/judge-run.json. */
  judgeChecks: number;
  /** How many property tests the sources have. */
  properties: number;
  mutation: MutationRecord;
  coverage: CoverageRecord;
  /** The output of `pnpm mainnet:rehearse --record`. */
  rehearsal: string;
  /** docs/evidence/break-it.json: the recorded attacks on the shared contracts. */
  attacks: { status: string }[];
}

export function builtFigures(built: Built): Record<string, string> {
  const { deployed, mutation, coverage, rehearsal, attacks } = built;
  const steps = rehearsal.match(/^\d+\. /gm)?.length ?? 0;
  const date = /^Rehearsal of the mainnet run on Stellar testnet, (\S+)$/m.exec(rehearsal)?.[1];
  if (steps === 0 || date === undefined || !rehearsal.includes("Every step gave the expected result")) throw new Error("the recorded rehearsal did not end well");
  if (!attacks.every(({ status }) => status === "rejected")) throw new Error("a recorded attack was not rejected");
  const own = [deployed.vault, deployed.ptsi, deployed.price, deployed.bond];
  if (own.some((one) => !one)) throw new Error("deployments/testnet.json lacks a contract");
  const caught = (suite: Suite) => `${grouped(mutation[suite].caught)} of ${grouped(viable(mutation[suite]))}`;
  return {
    "built-contracts": String(own.length),
    "built-price-sources": String(deployed.testOracles.length),
    "built-compiled": String(built.compiled),
    "built-screens": String(built.screens.first),
    "built-advanced": String(built.screens.advanced),
    "judge-checks": String(built.judgeChecks),
    "property-tests-count": String(built.properties),
    "mutants-price": caught("price"),
    "mutants-vault": caught("vault"),
    "mutants-pricing": caught("pricing"),
    "coverage-app": percent(coverage.app.totals.lines!),
    "mainnet-steps": String(steps),
    "mainnet-rehearsed": longDate(date),
    "attacks-recorded": String(attacks.length),
  };
}
