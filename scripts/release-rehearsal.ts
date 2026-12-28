/**
 * Rehearses on Stellar TESTNET the release of docs/release.md: the current
 * source, on contracts of its own, with accounts made for the run.
 *
 * Usage: pnpm release:rehearse [--record] [--skip-hours]
 *
 *   --record      also write docs/evidence/release-rehearsal.txt
 *   --skip-hours  leave out the part that waits for the hour between reports
 *
 * It uploads the Wasm in contracts/{price,vault}/target, which `pnpm
 * wasm:hashes` builds, and refuses any other than the one recorded in
 * deployments/next-release.json. It then shows a complete loan, the attack of
 * S-15 with the price admin's key, that of S-14 with the reporter's, with honest
 * sources and with sources that repeat the false value, and how a holder leaves
 * meanwhile.
 *
 * Nothing in deployments/testnet.json is called except to read the time, and
 * no identity of the `stellar` CLI is used. The keys are only in memory, and
 * gone when the script ends. The delay of five days is a constant of the
 * contract, so what is shown is the change waiting and refused, not in force:
 * that is covered by the contract tests.
 *
 * A call that a contract refuses is simulated, so it has no transaction hash.
 * Exits non-zero at the first unexpected result.
 */
import "./lib/keeper-resolve.ts";
import "./lib/json-modules.ts";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { NEXT_RELEASE, nextHashes, type NextRelease } from "./lib/wasm-hashes.ts";

// After the hooks above, which let lib/potosi load.
const { SorobanNetwork, sleep } = await import("../lib/potosi/soroban/network.ts");
const plan = await import("../lib/potosi/soroban/scenario/plan.ts");
const { contractError, encodeAddress, encodeAmount, encodeAsset, readAmount, readPosition } = await import("../lib/potosi/soroban/codec.ts");
const { TESTNET_URLS, transactionUrl } = await import("../lib/potosi/soroban/deployment.ts");
const { DAY, DEFAULT_PARAMS, HOUR } = await import("../lib/potosi/params.ts");
const { SCALE: ONE, formatAmount } = await import("../lib/potosi/units.ts");

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const REPORT = "docs/evidence/release-rehearsal.txt";
/** What the contracts wait for before a change. */
const DELAY = 5 * DAY;

const network = new SorobanNetwork();
const server = new rpc.Server(TESTNET_URLS.rpc, { timeout: 30_000 });
const lines: string[] = [];
const say = (text: string) => {
  console.log(text);
  lines.push(text);
};
const title = (text: string) => say(`\n## ${text}`);
const show = (amount: bigint) => formatAmount(amount, { maxDecimals: 7 });

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`unexpected result: ${what}`);
}

/** A map with its names in order, as the contracts expect a struct. */
const struct = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(Object.keys(fields).sort().map((name) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: fields[name] })));

async function account(role: string): Promise<Keypair> {
  const key = Keypair.random();
  const response = await fetch(`${TESTNET_URLS.friendbot}?addr=${key.publicKey()}`, { signal: AbortSignal.timeout(90_000) });
  check(response.ok, `Friendbot answered ${response.status}`);
  await network.waitForAccount(key.publicKey());
  say(`account ${role}: ${key.publicKey()}`);
  return key;
}

/** The Wasm this tree built, if it is the recorded one. */
function builtWasm(crate: "price" | "vault"): Buffer {
  const next = JSON.parse(readFileSync(join(ROOT, NEXT_RELEASE), "utf8")) as NextRelease;
  const wasm = readFileSync(join(ROOT, `contracts/${crate}/target/wasm32v1-none/release/potosi_${crate}.wasm`));
  const recorded = nextHashes(next).find((entry) => entry.crate === crate)!.sha256;
  check(createHash("sha256").update(wasm).digest("hex") === recorded, `${crate} was not built from the recorded release: run pnpm wasm:hashes`);
  return wasm;
}

async function upload(crate: "price" | "vault", signer: Keypair): Promise<string> {
  const wasm = builtWasm(crate);
  const hash = createHash("sha256").update(wasm).digest("hex");
  const transaction = await server.prepareTransaction(
    new TransactionBuilder(await server.getAccount(signer.publicKey()), { fee: "100000", networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.uploadContractWasm({ wasm }))
      .setTimeout(120)
      .build(),
  );
  transaction.sign(signer);
  const sent = await server.sendTransaction(transaction);
  const done = await network.confirm(sent.hash, Math.floor(Date.now() / 1000) + 180);
  say(`code of ${crate}: ${hash}\n  tx ${done.hash}`);
  return hash;
}

async function create(name: string, signer: Keypair, wasmHash: string, args: xdr.ScVal[]): Promise<string> {
  const { hash, contractId } = await network.create(signer, { wasmHash, args });
  say(`${name}: ${contractId}\n  tx ${hash}`);
  return contractId;
}

async function send(label: string, signer: Keypair, contractId: string, method: string, args: xdr.ScVal[]): Promise<void> {
  const { hash } = await network.invoke(signer, { contractId, method, args });
  say(`${label}\n  tx ${hash}\n  ${transactionUrl(hash)}`);
}

async function refused(label: string, code: number, signer: Keypair, contractId: string, method: string, args: xdr.ScVal[]): Promise<void> {
  const found = await network.refusal(signer.publicKey(), { contractId, method, args });
  const seen = Number(found?.match(/Error\(Contract, #(\d+)\)/)?.[1] ?? NaN);
  check(seen === code, `${label}: expected ${code}, got ${found ?? "success"}`);
  say(`${label}\n  refused: Error(Contract, #${code})${code < 100 ? ` ${contractError(code).errorName}` : ""}, in simulation, not sent`);
}

const amounts = (user: Keypair, amount: bigint) => [encodeAddress(user.publicKey()), encodeAmount(amount)];

async function main(): Promise<void> {
  say(`Rehearsal of the release of docs/release.md on Stellar testnet, ${new Date().toISOString()}`);
  say("Contracts and accounts of this run only.\n");
  const admin = await account("admin of the price contract and the vault, bond issuer");
  const reporter = await account("reporter");
  const borrower = await account("borrower");
  const seller = await account("holder who sold bonds");
  const thief = await account("thief");

  title("Contracts");
  const code = { price: await upload("price", admin), vault: await upload("vault", admin) };
  const nav = plan.FIRST_NAV;
  const oracles: string[] = [];
  const publish = async (value: bigint) => {
    const now = await network.ledgerTime();
    for (const [i, oracle] of plan.ORACLES.entries()) {
      await send(`${oracle.name} stand-in says ${show(value)}`, admin, oracles[i], "set_price", [
        encodeAmount(plan.oraclePrice(value, { decimals: oracle.decimals, spreadBps: 0 })),
        plan.u64(now),
      ]);
    }
  };
  for (const oracle of plan.ORACLES) {
    oracles.push(await create(`${oracle.name} stand-in`, admin, plan.WASM.oracle, [encodeAddress(admin.publicKey()), plan.u32(oracle.decimals)]));
  }
  await publish(nav);
  const list = (ids: string[]) => xdr.ScVal.scvVec(ids.map(encodeAddress));
  const deployed = await network.ledgerTime();
  const price = await create("price contract", admin, code.price, [
    encodeAddress(admin.publicKey()),
    encodeAddress(reporter.publicKey()),
    plan.encodePriceParams(DEFAULT_PARAMS, code.price),
    list(oracles),
    encodeAsset(plan.ASSET),
    encodeAmount(nav),
    plan.u64(deployed),
  ]);
  const bond = await create("bond", admin, plan.WASM.bond, [
    encodeAddress(admin.publicKey()),
    nativeToScVal("Potosi Test Bond", { type: "string" }),
    nativeToScVal("TBOND", { type: "string" }),
    nativeToScVal(false),
    nativeToScVal(true),
    encodeAmount(plan.FAUCET_CAP),
  ]);
  const ptsi = await create("PTSI", admin, plan.WASM.ptsi, [encodeAddress(admin.publicKey())]);
  const vault = await create("vault", admin, code.vault, [admin.publicKey(), bond, ptsi, price].map(encodeAddress).concat(plan.encodeVaultConfig(DEFAULT_PARAMS)));
  await send("PTSI names its vault", admin, ptsi, "set_vault", [encodeAddress(vault)]);

  const read = (contract: string, method: string) => network.view(contract, method);
  const balance = (token: string, user: Keypair) => network.view(token, "balance", [encodeAddress(user.publicKey())]).then(readAmount);
  const position = async (user: Keypair) => readPosition(await network.view(vault, "position", [encodeAddress(user.publicKey())]));
  const params = (await read(price, "params")) as { oracle_max_age_secs: bigint };
  check(Number(params.oracle_max_age_secs) === 12 * HOUR, "the age limit is not 12 hours");
  say(`a reading counts for ${Number(params.oracle_max_age_secs) / HOUR} hours; mint_price ${await read(price, "mint_price")}, redeem_price ${await read(price, "redeem_price")}`);

  title("A complete loan");
  await send("borrower takes 1000 test bonds", borrower, bond, "faucet", amounts(borrower, 1_000n * ONE));
  await send("borrower locks them", borrower, vault, "deposit", amounts(borrower, 1_000n * ONE));
  await send("borrower gets 500 PTSI", borrower, vault, "mint", amounts(borrower, 500n * ONE));
  await refused("borrower asks for 500 more", 4, borrower, vault, "mint", amounts(borrower, 500n * ONE));
  await send("borrower offers 501 to pay it back, and only the 500 are taken", borrower, vault, "repay", amounts(borrower, 501n * ONE));
  check((await position(borrower)).debt === 0n && (await balance(ptsi, borrower)) === 0n, "the repayment did not take the debt and nothing else");
  await send("borrower takes the 1000 bonds out", borrower, vault, "withdraw", amounts(borrower, 1_000n * ONE));
  check((await balance(bond, borrower)) === 1_000n * ONE, "the borrower did not get every bond back");
  await send("borrower locks them again", borrower, vault, "deposit", amounts(borrower, 1_000n * ONE));
  await send("borrower gets 900 PTSI, 82.9% of their value", borrower, vault, "mint", amounts(borrower, 900n * ONE));
  await send("holder takes 500 test bonds", seller, bond, "faucet", amounts(seller, 500n * ONE));
  await send("holder sells them to the vault, which leaves a reserve", seller, vault, "sell", amounts(seller, 500n * ONE));

  title("One source shows a fall that the other two, older, do not");
  const dissent = async (value: bigint) => {
    const { name, decimals } = plan.ORACLES[2];
    await send(`${name} stand-in says ${show(value)}, after the others`, admin, oracles[2], "set_price", [
      encodeAmount(plan.oraclePrice(value, { decimals, spreadBps: 0 })),
      plan.u64(await network.ledgerTime()),
    ]);
  };
  await dissent((nav * 97n) / 100n);
  say(`oracle_median ${await read(price, "oracle_median")}: the two older ones`);
  await refused("holder sells one more bond at the old price", 6, seller, vault, "sell", amounts(seller, ONE));
  await dissent(nav);

  title("S-15: the thief has the price admin's key");
  const own = [
    await create("source of the thief", thief, plan.WASM.oracle, [encodeAddress(thief.publicKey()), plan.u32(7)]),
    await create("second source of the thief", thief, plan.WASM.oracle, [encodeAddress(thief.publicKey()), plan.u32(7)]),
  ];
  const rules = (changes: Partial<typeof DEFAULT_PARAMS>) => [
    struct({
      params: plan.encodePriceParams({ ...DEFAULT_PARAMS, ...changes }, code.price),
      reporter: encodeAddress(thief.publicKey()),
      oracles: list(own),
      asset: encodeAsset(plan.ASSET),
    }),
  ];
  await refused("rules that let the official value move by 100%", 100, admin, price, "propose_rules", rules({ maxNavJumpBps: 10_000 }));
  await refused("rules with a price from one source", 100, admin, price, "propose_rules", rules({ minOracles: 1 }));
  await send("the worst the bounds allow: the thief as reporter, their own sources, 2% a day", admin, price, "propose_rules", rules({ maxNavJumpBps: 200, maxDeviationBps: 100 }));
  const pending = (await read(price, "pending_rules")) as { effective_at: bigint; rules: { reporter: string } } | null;
  const now = await network.ledgerTime();
  const wait = Number(pending?.effective_at ?? 0n) - now;
  check(pending?.rules.reporter === thief.publicKey() && wait > DELAY - 600 && wait <= DELAY, "the proposal is not waiting for five days");
  say(`pending_rules: reporter ${pending!.rules.reporter}, in force at ${new Date(Number(pending!.effective_at) * 1000).toISOString()}, ${(wait / DAY).toFixed(2)} days from now`);
  check((await read(price, "reporter")) === reporter.publicKey(), "the reporter changed before the delay");
  check(((await read(price, "oracles")) as string[]).join() === oracles.join(), "the sources changed before the delay");
  await send("the thief proposes themself as admin", admin, price, "propose_admin", [encodeAddress(thief.publicKey())]);
  await refused("the thief accepts at once", 21, thief, price, "accept_admin", []);
  await send("the borrower, who saw it, gathers PTSI from the holder", seller, ptsi, "transfer", [encodeAddress(seller.publicKey()), ...amounts(borrower, ONE)]);
  await send("the borrower pays back the 900", borrower, vault, "repay", amounts(borrower, 900n * ONE));
  await send("the borrower takes every bond out, days before the change", borrower, vault, "withdraw", amounts(borrower, 1_000n * ONE));
  check((await position(borrower)).collateral === 0n && (await balance(bond, borrower)) === 1_000n * ONE, "the borrower could not leave");
  const cancel = async () => {
    await send("the owner cancels the rules", admin, price, "cancel_rules", []);
    await send("the owner cancels the new admin", admin, price, "cancel_admin", []);
    check((await read(price, "pending_rules")) == null && (await read(price, "pending_admin")) == null, "something is still waiting");
  };

  title("S-14: the thief has the reporter's key");
  const capital = 1_000n * ONE;
  await send(`thief takes ${show(capital)} test bonds`, thief, bond, "faucet", amounts(thief, capital));
  await send("thief sells them all at the true value", thief, vault, "sell", amounts(thief, capital));
  if (process.argv.includes("--skip-hours")) {
    say("The part that waits for the hour between reports was left out (--skip-hours).");
    await cancel();
    return;
  }
  const reserve = async () => ((await read(vault, "totals")) as { reserve: bigint }).reserve;
  // Without the bonds the thief just sold.
  const before = (await reserve()) - capital;
  const hourAfter = async (time: number) => {
    console.log("waiting for the hour between reports");
    while ((await network.ledgerTime()) < time + HOUR + 15) await sleep(30_000);
  };
  await hourAfter(deployed);
  // A report the contract would take now, so the only thing missing is the signature.
  const early = await network.sendUnsigned(thief, { contractId: price, method: "report_nav", args: [encodeAmount(nav), plan.u64(await network.ledgerTime())] });
  check(!early.successful && early.authError !== null, "the reporter that is still waiting could report");
  say(`the thief of S-15, reporter in the rules that wait, reports a value: failed with ${early.authError}\n  tx ${early.hash}`);
  await cancel();
  const low = (nav * 100n) / 101n;
  await hourAfter(deployed);
  await send("an hour after the last report: the value divided by 1.01", reporter, price, "report_nav", [encodeAmount(low), plan.u64(await network.ledgerTime())]);
  const all = await balance(ptsi, thief);
  await refused(`thief redeems the ${show(all)} PTSI at the low value`, 6, thief, vault, "redeem", amounts(thief, all));
  await refused("thief sells more", 6, thief, vault, "sell", amounts(thief, ONE));

  title("Leaving while redeem is refused");
  const none = xdr.ScVal.scvVoid();
  const leaving = 100n * ONE;
  const held = { bonds: await balance(bond, seller), reserve: await reserve() };
  const exitPrice = (await read(price, "exit_price")) as bigint;
  await send(`holder leaves with ${show(leaving)} PTSI, which asks no source`, seller, vault, "exit", [...amounts(seller, leaving), none]);
  const got = (await balance(bond, seller)) - held.bonds;
  const paidOut = held.reserve - (await reserve());
  check(got > 0n && got === paidOut && exitPrice > nav, "the holder could not leave");
  say(`at ${show(exitPrice)} per bond, 0.50% over the highest value of thirty days: ${show(got)} bonds`);

  title("S-14 with sources that repeat the false value");
  await publish(low);
  const paid = (await read(price, "redeem_price")) as bigint;
  check(paid >= nav, "a bond costs less than the true value");
  say(`mint_price ${await read(price, "mint_price")}, redeem_price ${paid}: the highest of thirty days, not the low one`);
  await send("thief redeems all the PTSI", thief, vault, "redeem", amounts(thief, all));
  const left = await balance(bond, thief);
  const gained = (await reserve()) + paidOut - before;
  check(left < capital && gained > 0n, "the turn took something out of the reserve");
  say(`the thief put in ${show(capital)} bonds and has ${show(left)}: ${show(capital - left)} lost, and the reserve has them (${show(gained)})`);

  title("Stopping the stolen key");
  await send("the owner suspends the reporter", admin, price, "suspend_reporter", []);
  await refused("the reporter reports again", 22, reporter, price, "report_nav", [encodeAmount(low), plan.u64(await network.ledgerTime())]);
}

try {
  await main();
  say("\nEvery step gave the expected result.");
  if (process.argv.includes("--record")) {
    writeFileSync(join(ROOT, REPORT), `${lines.join("\n")}\n`);
    console.log(`written ${REPORT}`);
  }
} catch (error) {
  console.error(`release-rehearsal: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
