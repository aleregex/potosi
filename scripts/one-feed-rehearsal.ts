/**
 * Shows on Stellar TESTNET a bond with one price feed and the end of finding
 * S-2, on contracts of its own, with accounts made for the run.
 *
 * Usage: pnpm one-feed:rehearse [--record] [--skip-hours]
 *
 *   --record      also write docs/evidence/one-feed-rehearsal.txt
 *   --skip-hours  leave out the part that waits for the hour between reports
 *
 * It uploads the Wasm in contracts/{price,vault}/target, so build both first
 * with `stellar contract build`. It says whether that is the code recorded for
 * testnet. First, a test bond whose only source is one stand-in: which rules the
 * price contract refuses, a loan up to 70%, and what goes on when the source
 * disagrees. Then, with two sources and the usual limits, a loan reported over
 * the close line whose clock a part of the debt clears. That vault has its
 * close line at 90% instead of 92%, so that one report is enough.
 *
 * Nothing in deployments/testnet.json is called except to read the time, and no
 * identity of the `stellar` CLI is used. A call that a contract refuses is
 * simulated, so it has no transaction hash. A report that runs out after three
 * days is shown by the contract tests, not here. Exits non-zero at the first
 * unexpected result.
 */
import { type Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { account, amounts, check, create, isDeployed, network, refused, rehearse, say, send, show, struct, title, upload } from "./lib/rehearsal.ts";

// After the hooks of the import above, which let lib/potosi load.
const { sleep } = await import("../lib/potosi/soroban/network.ts");
const plan = await import("../lib/potosi/soroban/scenario/plan.ts");
const { encodeAddress, encodeAmount, encodeAsset, readAmount, readPosition } = await import("../lib/potosi/soroban/codec.ts");
const { DEFAULT_PARAMS, HOUR, ONE_FEED_PARAMS } = await import("../lib/potosi/params.ts");
const { maxDebt } = await import("../lib/potosi/pricing.ts");
const { SCALE: ONE } = await import("../lib/potosi/units.ts");

type Params = typeof DEFAULT_PARAMS;

const NAV = plan.FIRST_NAV;
const BONDS = 1_000n * ONE;
const list = (ids: string[]) => xdr.ScVal.scvVec(ids.map(encodeAddress));

interface Contracts {
  bond: string;
  ptsi: string;
  price: string;
  vault: string;
  oracles: string[];
  deployed: number;
}

/** Writes the same price in some of the sources, dated now. */
async function publish(owner: Keypair, oracles: string[], value: bigint): Promise<void> {
  for (const [i, oracle] of oracles.entries()) {
    const { name, decimals } = plan.ORACLES[i];
    await send(`${name} stand-in says ${show(value)}`, owner, oracle, "set_price", [
      encodeAmount(plan.oraclePrice(value, { decimals, spreadBps: 0 })),
      plan.u64(await network.ledgerTime()),
    ]);
  }
}

/** A bond, its sources, its price contract, its PTSI and its vault. */
async function deploy(owner: Keypair, code: { price: string; vault: string }, sources: number, params: Params): Promise<Contracts> {
  const admin = encodeAddress(owner.publicKey());
  const bond = await create("test bond", owner, plan.WASM.bond, [
    admin,
    nativeToScVal("Potosi Test Bond", { type: "string" }),
    nativeToScVal("TBOND", { type: "string" }),
    nativeToScVal(false),
    nativeToScVal(true),
    encodeAmount(plan.FAUCET_CAP),
  ]);
  const oracles: string[] = [];
  for (const { name, decimals } of plan.ORACLES.slice(0, sources)) {
    oracles.push(await create(`${name} stand-in`, owner, plan.WASM.oracle, [admin, plan.u32(decimals)]));
  }
  await publish(owner, oracles, NAV);
  const deployed = await network.ledgerTime();
  const price = await create(`price contract, ${sources === 1 ? "one source" : `${sources} sources`}`, owner, code.price, [
    admin,
    admin,
    plan.encodePriceParams(params, code.price),
    list(oracles),
    encodeAsset(plan.ASSET),
    encodeAmount(NAV),
    plan.u64(deployed),
  ]);
  const ptsi = await create("PTSI", owner, plan.WASM.ptsi, [admin]);
  const vault = await create("vault", owner, code.vault, [admin, ...[bond, ptsi, price].map(encodeAddress), plan.encodeVaultConfig(params)]);
  await send("PTSI names its vault", owner, ptsi, "set_vault", [encodeAddress(vault)]);
  return { bond, ptsi, price, vault, oracles, deployed };
}

const balance = (token: string, user: Keypair) => network.view(token, "balance", [encodeAddress(user.publicKey())]).then(readAmount);
const positionOf = async (vault: string, user: Keypair) => readPosition(await network.view(vault, "position", [encodeAddress(user.publicKey())]));

async function oneFeed(owner: Keypair, borrower: Keypair, seller: Keypair, code: { price: string; vault: string }): Promise<void> {
  title("A bond with one price feed");
  const { bond, ptsi, price, vault, oracles } = await deploy(owner, code, 1, ONE_FEED_PARAMS);
  const rules = (changes: Partial<Params>, sources = oracles) => [
    struct({
      params: plan.encodePriceParams({ ...ONE_FEED_PARAMS, ...changes }, code.price),
      reporter: encodeAddress(owner.publicKey()),
      oracles: list(sources),
      asset: encodeAsset(plan.ASSET),
    }),
  ];

  title("The rules it refuses, even from its admin");
  await refused("the limits of two sources, 90% and 1% a day", 100, owner, price, "propose_rules", rules({ ...DEFAULT_PARAMS, minOracles: 1 }));
  await refused("a borrowing limit of 70.01%", 100, owner, price, "propose_rules", rules({ ltvFreshBps: 7_001 }));
  await refused("a value that may move 0.51% a day", 100, owner, price, "propose_rules", rules({ maxNavJumpBps: 51 }));
  await refused("one answer out of a list of two", 101, owner, price, "propose_rules", rules({}, [oracles[0], bond]));

  title("A loan");
  check(BigInt((await network.view(price, "mint_price")) as bigint) === NAV, "the price is not the one the source gives");
  const most = maxDebt(BONDS, NAV, ONE_FEED_PARAMS.ltvFreshBps);
  await send("borrower takes 1000 test bonds", borrower, bond, "faucet", amounts(borrower, BONDS));
  await send("borrower locks them", borrower, vault, "deposit", amounts(borrower, BONDS));
  await refused(`borrower asks for ${show(most + 1n)}`, 4, borrower, vault, "mint", amounts(borrower, most + 1n));
  await send(`borrower gets ${show(most)} PTSI, 70% of what the bonds are worth`, borrower, vault, "mint", amounts(borrower, most));
  await send("holder takes 100 test bonds", seller, bond, "faucet", amounts(seller, 100n * ONE));
  await send("holder sells them to the vault, which leaves a reserve", seller, vault, "sell", amounts(seller, 100n * ONE));

  title("The only source says 1% less");
  await publish(owner, oracles, (NAV * 99n) / 100n);
  await refused("holder sells one more bond", 6, seller, vault, "sell", amounts(seller, ONE));
  await refused("holder redeems 10 PTSI", 6, seller, vault, "redeem", amounts(seller, 10n * ONE));
  await send("holder leaves with 10 PTSI by `exit`, which asks no source", seller, vault, "exit", [...amounts(seller, 10n * ONE), xdr.ScVal.scvVoid()]);
  await send("borrower pays everything back", borrower, vault, "repay", amounts(borrower, most));
  await send("borrower takes every bond out", borrower, vault, "withdraw", amounts(borrower, BONDS));
  check((await positionOf(vault, borrower)).debt === 0n && (await balance(bond, borrower)) === BONDS && (await balance(ptsi, borrower)) === 0n, "the borrower did not get every bond back");
}

async function clock(owner: Keypair, borrower: Keypair, code: { price: string; vault: string }): Promise<void> {
  title("S-2: a loan near its limit, with two sources");
  const { bond, price, vault, oracles, deployed } = await deploy(owner, code, 2, { ...DEFAULT_PARAMS, closeLtvBps: 9_000 });
  const since = () => network.view(vault, "over_limit_since", [encodeAddress(borrower.publicKey())]);
  const most = maxDebt(BONDS, NAV, DEFAULT_PARAMS.ltvFreshBps);
  await send("borrower takes 1000 test bonds", borrower, bond, "faucet", amounts(borrower, BONDS));
  await send("borrower locks them", borrower, vault, "deposit", amounts(borrower, BONDS));
  await send(`borrower gets ${show(most)} PTSI, 90%`, borrower, vault, "mint", amounts(borrower, most));
  console.log("waiting for the hour between reports");
  while ((await network.ledgerTime()) < deployed + HOUR + 15) await sleep(30_000);
  const low = (NAV * 991n) / 1_000n;
  await send(`the official value falls to ${show(low)}`, owner, price, "report_nav", [encodeAmount(low), plan.u64(await network.ledgerTime())]);
  await publish(owner, oracles, low);
  await send("anybody reports the loan over the line", owner, vault, "close", [owner, borrower].map((key) => encodeAddress(key.publicKey())));
  const started = await since();
  check(started != null, "the clock did not start");
  say(`over_limit_since: ${started}`);
  await send("borrower pays 1 back, which is not enough", borrower, vault, "repay", amounts(borrower, ONE));
  check((await since()) === started, "the clock stopped too early");
  await send("borrower pays 20 more", borrower, vault, "repay", amounts(borrower, 20n * ONE));
  check((await since()) == null && (await positionOf(vault, borrower)).debt === most - 21n * ONE, "the clock did not stop with the debt under the line");
  say("over_limit_since: nothing, with the loan still open. The next time somebody reports it, a new day starts");
}

async function main(): Promise<void> {
  say(`A bond with one price feed, and the close clock, on Stellar testnet, ${new Date().toISOString()}`);
  say("Contracts and accounts of this run only. The sources and the bonds are stand-ins of ours.\n");
  const owner = await account("admin of every contract, reporter, writer of the sources and bond issuer");
  const borrower = await account("borrower");
  const seller = await account("holder who sold bonds");
  title("Code");
  const code = { price: await upload("price", owner, { deployed: false }), vault: await upload("vault", owner, { deployed: false }) };
  const recorded = isDeployed("price", code.price) && isDeployed("vault", code.vault);
  say(recorded ? "This is the code recorded for testnet." : "This is not the code recorded for testnet: it is built from the source, before a deployment.");
  await oneFeed(owner, borrower, seller, code);
  if (process.argv.includes("--skip-hours")) say("\nThe part about S-2, which waits for the hour between reports, was left out (--skip-hours).");
  else await clock(owner, borrower, code);
}

await rehearse("one-feed-rehearsal", "docs/evidence/one-feed-rehearsal.txt", main);
