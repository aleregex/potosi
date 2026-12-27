/**
 * Prices the small mainnet run, transaction by transaction. READ ONLY.
 *
 * Usage: pnpm mainnet:plan [--admin G...] [--user G...] [--reporter G...]
 *        node scripts/mainnet/plan.ts --check <flags|feeds|interface>
 *
 *   (nothing)  the blockers, the table of transactions and the total
 *   --admin, --user, --reporter
 *              public keys; also POTOSI_MAINNET_ADMIN, _USER and _REPORTER.
 *              Without one, an all-zero placeholder stands in for it
 *   --check    one fact only, for pnpm proof: exit 1 when it no longer holds
 *
 * It cannot sign or send: it takes public keys only, loads no secret and calls
 * nothing that submits. tests/unit/mainnet-plan.test.ts checks that over its
 * source and everything it imports. The commands that do send are written in
 * docs/mainnet.md, for the owner to run by hand.
 *
 * Uploads are simulated on mainnet. A step that needs an earlier one to exist
 * cannot be, so it is estimated from the testnet rehearsal
 * (docs/evidence/mainnet-rehearsal.json) with mainnet's price of storage.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { StrKey } from "@stellar/stellar-sdk";
import {
  baseFee,
  bondAnswers,
  bondFlags,
  feeds,
  PLACEHOLDER,
  purchase,
  rentRules,
  uploadFee,
  usdcFor,
  venuesAnswer,
  wasmOf,
  xlmOf,
} from "./network.ts";
import { mainnetFee, type Measured } from "./rent.ts";
import { AMOUNTS, PRICE_PARAMS, refuseToSend, RESERVES, STEPS, type Role } from "./steps.ts";

export interface Rehearsal {
  ranAt: string;
  wasm: Record<string, string>;
  steps: Record<string, Measured>;
  /** The kind of bond its vault held. Absent in runs with a stand-in bond. */
  bond?: "classic asset";
}

const RECORD = new URL("../../docs/evidence/mainnet-rehearsal.json", import.meta.url);
const ROLES: Role[] = ["admin", "user", "reporter"];
/** Half an XLM. */
const BASE_RESERVE = 5_000_000n;
/** Kept on top of every fee: estimates are estimates, and fees move. */
const MARGIN_PERCENT = 25n;

const show = (amount: bigint, digits = 7) => {
  const unit = 10n ** 7n;
  const step = 10n ** BigInt(7 - digits);
  const rounded = ((amount + step - 1n) / step) * step;
  const whole = `${rounded / unit}`;
  return digits === 0 ? whole : `${whole}.${String(rounded % unit).padStart(7, "0").slice(0, digits)}`;
};
const hours = (secs: number) => `${(secs / 3600).toFixed(1)} h`;

async function check(name: string): Promise<number> {
  if (name === "flags") {
    const flags = await bondFlags();
    console.log(JSON.stringify(flags));
    const known = !flags.auth_required && flags.auth_revocable && flags.auth_clawback_enabled && !flags.auth_immutable;
    return known ? 0 : 1;
  }
  if (name === "feeds") {
    const readings = await feeds();
    for (const { name: feed, price, ageSecs } of readings) console.log(`${feed} ${show(price)} ${hours(ageSecs)}`);
    const [a, b] = readings.map(({ price }) => price);
    const apart = a > b ? a - b : b - a;
    return a > 0n && b > 0n && apart * 20n < a && readings.every(({ ageSecs }) => ageSecs < 86_400) ? 0 : 1;
  }
  if (name === "interface") {
    const [frozen, authorized] = [await bondAnswers("is_frozen"), await bondAnswers("authorized")];
    console.log(`is_frozen: ${frozen ?? "answers"}; authorized: ${authorized ?? "answers"}`);
    return authorized === null ? 0 : 1;
  }
  throw new Error(`--check takes flags, feeds or interface, not "${name}"`);
}

function accounts(values: Partial<Record<Role, string>>): Record<Role, string> {
  const found = ROLES.map((role) => {
    const address = values[role] ?? process.env[`POTOSI_MAINNET_${role.toUpperCase()}`] ?? PLACEHOLDER;
    if (!StrKey.isValidEd25519PublicKey(address)) throw new Error(`--${role} needs a public key (G...)`);
    return [role, address] as const;
  });
  return Object.fromEntries(found) as Record<Role, string>;
}

async function plan(who: Record<Role, string>): Promise<number> {
  const rehearsal = JSON.parse(readFileSync(RECORD, "utf8")) as Rehearsal;
  console.log(`Read at ${new Date().toISOString()} from Stellar mainnet. Nothing is signed or sent.\n`);

  console.log("ACCOUNTS");
  for (const role of ROLES) {
    const placeholder = who[role] === PLACEHOLDER;
    const held = placeholder ? null : await xlmOf(who[role]);
    const state = placeholder ? `PLACEHOLDER, give --${role} G...` : held === null ? "does not exist yet" : `holds ${show(held)} XLM`;
    console.log(`  ${role.padEnd(9)} ${who[role]}  ${state}`);
  }

  console.log("\nWHAT STOPS THE RUN");
  const missing = await bondAnswers("authorized");
  console.log(
    missing
      ? "  BLOCKED   the vault asks its bond authorized(), and the real bond's contract does not answer it, so deposits fail"
      : "  ok        the real bond answers authorized(), which the vault of this source asks",
  );
  if (rehearsal.bond !== "classic asset") {
    console.log("  BLOCKED   the recorded rehearsal, and the vault Wasm priced below, are from before that fix: pnpm mainnet:rehearse --record");
  }
  const readings = await feeds();
  const [official] = readings;
  console.log(`  official  --nav ${official.price} --timestamp ${official.timestamp}, for the price contract`);
  const usable = readings.filter(({ ageSecs }) => ageSecs <= PRICE_PARAMS.oracle_max_age_secs);
  for (const { name, contract, price, ageSecs } of readings) {
    console.log(`  feed      ${name.padEnd(9)} ${show(price)}, ${hours(ageSecs)} old, ${contract}`);
  }
  console.log(
    `  ${usable.length >= PRICE_PARAMS.min_oracles ? "ok      " : "BLOCKED "}  ${usable.length} feeds inside the ${hours(PRICE_PARAMS.oracle_max_age_secs)} limit, ${PRICE_PARAMS.min_oracles} needed; one repeats the value the reporter copies`,
  );
  const flags = await bondFlags();
  console.log(`  bond      approval to hold ${flags.auth_required ? "REQUIRED" : "not required"}, freeze ${flags.auth_revocable ? "possible" : "no"}, clawback ${flags.auth_clawback_enabled ? "possible" : "no"}`);
  await venuesAnswer();

  const bought = await purchase(AMOUNTS.spendUsdc);
  console.log(`\nBUYING THE BOND with ${show(AMOUNTS.spendUsdc, 2)} USDC`);
  console.log(`  exchange  ${show(bought.exchange)} bonds, ${bought.hops} hops (used by the run)`);
  console.log(`  Aquarius  ${show(bought.pool)} bonds; the pool holds ${show(bought.poolBonds, 0)} bonds and ${show(bought.poolUsdc, 0)} USDC`);

  const [{ rules, stateBytes, risesAt }, base] = [await rentRules(), await baseFee()];
  const rows: string[][] = [["#", "step", "signs", "what it does", "XLM", "basis"]];
  const fees: Record<Role, bigint> = { admin: 0n, user: 0n, reporter: 0n };
  let simulated = 0n;
  for (const [i, step] of STEPS.entries()) {
    let fee: bigint;
    let basis: string;
    if (step.kind === "upload") {
      fee = base + (await uploadFee(who[step.signer], await wasmOf(step.crate!, rehearsal.wasm[step.crate!])));
      simulated += fee;
      basis = "simulated";
    } else if (step.kind === "classic") {
      fee = base * BigInt(step.operations!);
      basis = "base fee";
    } else {
      const measured = rehearsal.steps[step.id];
      if (!measured) throw new Error(`the rehearsal has no step ${step.id}: run pnpm mainnet:rehearse`);
      fee = mainnetFee(measured, rules);
      basis = "estimated";
    }
    fees[step.signer] += fee;
    rows.push([`${i + 1}`, step.id, step.signer, step.does, show(fee), basis]);
  }
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  const line = (row: string[]) =>
    row.map((cell, c) => (c === 0 || c === 4 ? cell.padStart(widths[c]) : cell.padEnd(widths[c]))).join("  ").trimEnd();
  console.log(`\nTRANSACTIONS (rehearsed on testnet ${rehearsal.ranAt.slice(0, 10)})`);
  console.log([line(rows[0]), line(widths.map((width) => "-".repeat(width))), ...rows.slice(1).map(line)].join("\n"));

  console.log("\nXLM TO SEND TO EACH ACCOUNT");
  let total = 0n;
  let locked = 0n;
  for (const role of ROLES) {
    const reserve = BigInt(RESERVES[role].units) * BASE_RESERVE;
    const margin = (fees[role] * MARGIN_PERCENT) / 100n;
    // Whole XLM, and never less than one to move with.
    const needed = ((reserve + fees[role] + margin + 10n ** 7n - 1n) / 10n ** 7n) * 10n ** 7n;
    total += needed;
    locked += reserve;
    console.log(
      `  ${role.padEnd(9)} ${show(needed, 0).padStart(4)}  = ${show(fees[role], 2)} fees + ${show(margin, 2)} margin + ${show(reserve, 1)} reserve (${RESERVES[role].why}), rounded up`,
    );
  }
  const spent = fees.admin + fees.user + fees.reporter;
  const [totalUsdc, spentUsdc] = [await usdcFor(total), await usdcFor(spent)];
  const usdc = AMOUNTS.spendUsdc + AMOUNTS.poolUsdc;
  console.log(`\nfees, gone for good   ${show(spent, 2)} XLM (${show(simulated, 2)} simulated), about ${show(spentUsdc, 2)} USDC`);
  console.log(`reserves, locked      ${show(locked, 1)} XLM, back when the accounts are closed`);
  console.log(`storage price         state of ${show(stateBytes / 100n, 2)} GB; the price starts to rise at ${show(risesAt / 100n, 2)} GB`);
  console.log(`USDC for the run      ${show(usdc, 2)} (${show(AMOUNTS.spendUsdc, 0)} for bonds, ${show(AMOUNTS.poolUsdc, 0)} for the pool)`);
  console.log(`TOTAL                 ${show(total, 0)} XLM + ${show(usdc, 2)} USDC = about ${show(totalUsdc + usdc, 2)} USDC at today's price of XLM`);
  return 0;
}

export async function main(args: string[]): Promise<number> {
  refuseToSend(args);
  const { values } = parseArgs({
    args,
    options: {
      admin: { type: "string" },
      user: { type: "string" },
      reporter: { type: "string" },
      check: { type: "string" },
    },
  });
  return values.check === undefined ? plan(accounts(values)) : check(values.check);
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`mainnet-plan: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
