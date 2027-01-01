// @vitest-environment node
import { Account, Asset, Keypair, Networks, TransactionBuilder, type Operation, type xdr } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAINNET, PotosiError, SCALE, capRefusal, exchangeOf, leastOf, leftForAll, pathStep, quoteOf, type Activity, type Standing } from "@/lib/potosi";
import { classicFailure } from "@/lib/potosi/soroban/codec";
import { joinMoves, type TokenMove } from "@/lib/potosi/soroban/events";
import { quoteExchange, sendExchange, swapError } from "@/lib/potosi/soroban/exchange";
import { SorobanNetwork } from "@/lib/potosi/soroban/network";
import type { AccountSigner } from "@/lib/potosi/soroban/signer";

const { deployment } = MAINNET;
const user = Keypair.random().publicKey();
const NAV = 10_860_000n;

afterEach(() => vi.unstubAllGlobals());

describe("what a swap is worth telling", () => {
  it("takes 0.5% off what is shown, in favor of nobody but never of nothing", () => {
    expect([leastOf(9_210_474n), leastOf(200n), leastOf(1n)]).toEqual([9_164_421n, 199n, 1n]);
  });

  it("says the price of a bond and what it costs over the official value, rounded against the account", () => {
    const quote = quoteOf({ kind: "buy_bond", amount: SCALE, receives: 9_210_474n, reference: NAV });
    // 1 USDC for 0.9210474 bonds that are worth 1.0002574 dollars: a gain of 2.5 points, told as 2.
    expect(quote).toMatchObject({ rate: 10_857_205n, least: 9_164_421n, costBps: -2, pool: null, trust: null });
    expect(quoteOf({ kind: "buy_bond", amount: SCALE, receives: 9_000_000n, reference: NAV }).costBps).toBe(226);
    expect(quoteOf({ kind: "sell_bond", amount: SCALE, receives: 10_800_000n, reference: NAV })).toMatchObject({ rate: 10_800_000n, costBps: 56 });
  });

  it("measures PTSI against one dollar", () => {
    expect(quoteOf({ kind: "to_usdc", amount: SCALE, receives: 9_623_999n, reference: SCALE })).toMatchObject({ rate: 9_623_999n, costBps: 377 });
  });

  it("does not turn a tiny amount into nothing", () => {
    expect(quoteOf({ kind: "buy_bond", amount: 1n, receives: 1n, reference: NAV })).toMatchObject({ receives: 1n, least: 1n });
    expect(() => quoteOf({ kind: "to_usdc", amount: 1n, receives: 0n, reference: SCALE })).toThrow(PotosiError);
    expect(() => quoteOf({ kind: "to_usdc", amount: 0n, receives: 1n, reference: SCALE })).toThrow(PotosiError);
  });

  it("knows a swap by what the tokens moved", () => {
    const out = { token: "BOND", delta: 9n } as const;
    expect(exchangeOf([{ token: "USDC", delta: -10n }, out, { token: "BOND", delta: 0n }])).toEqual({ kind: "buy_bond", gave: 10n, got: 9n });
    expect(exchangeOf([{ token: "PTSI", delta: -10n }, { token: "USDC", delta: 9n }])?.kind).toBe("to_usdc");
    expect(exchangeOf([{ token: "USDC", delta: -10n }])).toBeNull();
    expect(exchangeOf([{ token: "PTSI", delta: -1n }, { token: "USDC", delta: -10n }, out])).toBeNull();
  });
});

describe("the next step with one wallet", () => {
  const none = { bonds: 0n, value: 0n, keptValue: 0n, wallet: 0n, owed: 0n, available: 0n };
  const held = { ...none, bonds: SCALE, value: NAV, wallet: SCALE, available: SCALE };
  const locked = { ...held, wallet: 0n, keptValue: NAV };

  it.each([
    ["nothing", none, 0n, 0n, "receive"],
    ["USDC and no bonds", none, 0n, 14_147_540n, "buy"],
    ["less than a cent of USDC", none, 0n, 99_999n, "receive"],
    ["bonds in the wallet and USDC left", held, 0n, SCALE, "borrow"],
    ["bonds in the wallet", held, 0n, 0n, "borrow"],
    ["locked bonds with room", locked, 0n, 0n, "borrow"],
    ["dollars that were borrowed", { ...locked, owed: SCALE }, SCALE, 0n, "convert"],
    ["the USDC they became, with more room", { ...locked, owed: SCALE }, 0n, SCALE, "bank"],
    ["no room because of a cap", { ...held, available: 0n }, 0n, SCALE, "bank"],
    ["nothing else to do", { ...locked, available: 0n, owed: SCALE }, 0n, 0n, null],
  ] as const)("with %s", (_name, statement, ptsi, usdc, step) => {
    expect(pathStep(statement, ptsi, usdc)).toBe(step);
  });

  it("names the cap that stops a loan, as the contract does", () => {
    const standing = (mine: bigint, all: bigint): Standing => ({ account: { cap: 35n, used: mine }, total: { cap: 60n, used: all }, room: 0n, trustsBond: true, trustsUsdc: true, usdc: 0n });
    expect(capRefusal(standing(30n, 40n), 5n)).toBeNull();
    expect(capRefusal(standing(30n, 40n), 6n)).toBe("AccountCapExceeded");
    expect(capRefusal(standing(0n, 50n), 11n)).toBe("TotalCapExceeded");
    expect(capRefusal(null, 99n)).toBeNull();
    expect([leftForAll(standing(0n, 34n)), leftForAll(standing(0n, 61n))]).toEqual([26n, 0n]);
  });
});

interface Setup {
  /** What the account holds, by contract. null: it does not accept it. */
  held: Record<string, bigint | null>;
  best?: string[];
  sign?: () => Promise<never>;
}

function setup({ held, best = ["0.9210474"], sign }: Setup) {
  const network = new SorobanNetwork({ on: MAINNET, pollMs: 1 });
  const views: Record<string, unknown> = { nav_accrued: NAV, get_reserves: [300_000_000n, 300_000_000n], token_0: deployment.ptsi, token_1: deployment.swapUsdc, router_get_amounts_out: [SCALE, 9_600_000n] };
  vi.spyOn(network, "view").mockImplementation(async (contract: string, method: string) => {
    if (method !== "balance") return views[method];
    if (held[contract] === null) throw new PotosiError("NotAvailable", "Contract error 13.");
    return held[contract] ?? 0n;
  });
  vi.spyOn(network, "exclusively").mockImplementation(async (_who, act) => act());
  vi.spyOn(network, "ledgerTime").mockResolvedValue(1_000);
  const asked: URL[] = [];
  let turn = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(new URL(url));
    const destination_amount = best[Math.min(turn++, best.length - 1)];
    return new Response(JSON.stringify({ _embedded: { records: destination_amount === "" ? [] : [{ destination_amount: "0.1", path: [{ asset_type: "native" }] }, { destination_amount, path: [] }] } }));
  });
  const sent: string[] = [];
  const operations: xdr.Operation[] = [];
  const done = { hash: "ab", time: 1_001, events: [], returned: null };
  const signer = {
    address: user,
    trust: async (asset: string) => {
      sent.push(`trust ${asset.split(":")[0]}`);
      held[asset === deployment.classicBond ? deployment.bond : deployment.swapUsdc] = 0n;
      return done;
    },
    classic: async (list: xdr.Operation[]) => {
      if (sign) return sign();
      sent.push("payment");
      operations.push(...list);
      return done;
    },
    send: async ({ method, args }: { method: string; args: xdr.ScVal[] }) => {
      if (sign) return sign();
      sent.push(`${method} ${args.length}`);
      return done;
    },
  } as unknown as AccountSigner;
  return { network, signers: () => signer, sent, asked, operations };
}

const read = (operation: xdr.Operation) =>
  new TransactionBuilder(new Account(user, "1"), { fee: "100", networkPassphrase: Networks.PUBLIC }).addOperation(operation).setTimebounds(0, 0).build().operations[0] as Operation.PathPaymentStrictSend;

describe("a swap on mainnet", () => {
  it("names the real assets, whose contracts are the ones on record", () => {
    for (const [asset, contract] of [[deployment.classicBond, deployment.bond], [deployment.classicUsdc, deployment.swapUsdc]] as const) {
      const [code, issuer] = asset!.split(":");
      expect(new Asset(code, issuer).contractId(Networks.PUBLIC)).toBe(contract);
    }
  });

  it("asks Horizon for the best way, and says that the bond has to be accepted first", async () => {
    const { network, asked } = setup({ held: { [deployment.bond]: null, [deployment.swapUsdc]: 14_147_540n } });
    expect(await quoteExchange(network, user, "buy_bond", SCALE)).toMatchObject({ receives: 9_210_474n, trust: deployment.classicBond });
    expect(Object.fromEntries(asked[0].searchParams)).toMatchObject({ source_asset_code: "USDC", source_amount: "1", destination_assets: deployment.classicBond });
  });

  it("accepts the bond and then buys it, in two signatures, with the least that was shown", async () => {
    const { network, signers, sent, operations } = setup({ held: { [deployment.bond]: null, [deployment.swapUsdc]: 14_147_540n } });
    const quote = await quoteExchange(network, user, "buy_bond", 14_147_540n);
    const steps: string[] = [];
    const receipt = await sendExchange(network, signers, user, user, quote, (step) => steps.push(step));
    expect([sent, steps]).toEqual([["trust USTRY", "payment"], ["trust", "exchange"]]);
    const payment = read(operations[0]);
    expect(payment).toMatchObject({ type: "pathPaymentStrictSend", destination: user, path: [] });
    expect([Number(payment.sendAmount), Number(payment.destMin)]).toEqual([1.414754, 0.9164421]);
    expect(receipt).toMatchObject({ gave: 14_147_540n, hash: "ab", explorerUrl: "https://stellar.expert/explorer/public/tx/ab" });
  });

  it("asks for one signature where the asset is accepted already", async () => {
    const { network, signers, sent } = setup({ held: { [deployment.bond]: SCALE, [deployment.swapUsdc]: 0n }, best: ["1.08"] });
    await sendExchange(network, signers, user, user, await quoteExchange(network, user, "sell_bond", SCALE));
    expect(sent).toEqual(["payment"]);
  });

  it("changes PTSI in the pool, and accepts USDC first where it is missing", async () => {
    const { network, signers, sent } = setup({ held: { [deployment.ptsi]: SCALE, [deployment.swapUsdc]: null } });
    const quote = await quoteExchange(network, user, "to_usdc", SCALE);
    expect(quote).toMatchObject({ receives: 9_600_000n, least: 9_552_000n, costBps: 400, pool: { ptsi: 300_000_000n, usdc: 300_000_000n } });
    await sendExchange(network, signers, user, user, quote);
    expect(sent).toEqual(["trust USDC", "swap_exact_tokens_for_tokens 5"]);
  });

  it("signs nothing when the price went under what was shown, when it is not there, or for somebody else", async () => {
    const rich = { [deployment.bond]: 0n, [deployment.swapUsdc]: SCALE };
    const worse = setup({ held: { ...rich }, best: ["0.9210474", "0.91"] });
    const quote = await quoteExchange(worse.network, user, "buy_bond", SCALE);
    await expect(sendExchange(worse.network, worse.signers, user, user, quote)).rejects.toMatchObject({ errorName: "BelowMinimum" });
    const poor = setup({ held: { ...rich, [deployment.swapUsdc]: 1n } });
    await expect(sendExchange(poor.network, poor.signers, user, user, quote)).rejects.toMatchObject({ errorName: "InsufficientBalance" });
    await expect(sendExchange(poor.network, poor.signers, "another", user, quote)).rejects.toMatchObject({ errorName: "NotAuthorized" });
    expect([worse.sent, poor.sent]).toEqual([[], []]);
  });

  it("says that nobody offers it", async () => {
    const { network } = setup({ held: {}, best: [""] });
    await expect(quoteExchange(network, user, "buy_bond", SCALE)).rejects.toMatchObject({ errorName: "NoOffers" });
  });

  it("passes on that the wallet said no", async () => {
    const { network, signers, sent } = setup({ held: { [deployment.bond]: 0n, [deployment.swapUsdc]: SCALE }, sign: () => Promise.reject(new PotosiError("WalletDeclined")) });
    const quote = await quoteExchange(network, user, "buy_bond", SCALE);
    await expect(sendExchange(network, signers, user, user, quote)).rejects.toMatchObject({ errorName: "WalletDeclined" });
    expect(sent).toEqual([]);
  });

  it("reads why a payment failed from its result", () => {
    const failed = (why: string) => ({ toJSON: () => ({ result: { tx_failed: [{ op_inner: { path_payment_strict_send: why } }] } }) }) as unknown as xdr.TransactionResult;
    expect([classicFailure(failed("under_destmin"))?.errorName, classicFailure(failed("too_few_offers"))?.errorName]).toEqual(["BelowMinimum", "NoOffers"]);
    expect([classicFailure(failed("malformed")), classicFailure(undefined)]).toEqual([null, null]);
    expect(swapError(new PotosiError("NotAvailable", "Contract error 507."))).toMatchObject({ errorName: "BelowMinimum" });
  });
});

describe("the activity of an account on mainnet", () => {
  const sent = { id: "s", kind: "send", hash: "d" } as unknown as Activity;
  const move = (hash: string, token: TokenMove["token"], delta: bigint, alone: Activity | null = null): TokenMove => ({ token, delta, alone, id: `${hash}-${token}`, hash, account: user, time: 5, explorerUrl: `x/${hash}` });

  it("lists each swap once, leaves out what the vault already tells, and keeps what was sent", () => {
    const vault = { id: "v", kind: "deposit", hash: "a" } as unknown as Activity;
    const items = joinMoves([move("a", "BOND", -5n), vault, move("b", "USDC", -10n), move("b", "BOND", 9n), move("b", "BOND", 0n), move("c", "PTSI", -10n, sent), move("c", "USDC", 9n), move("d", "PTSI", -3n, sent), move("e", "USDC", 7n)]);
    expect(items.map(({ kind, hash, amount, other }) => [kind, hash, amount, other])).toEqual([
      ["deposit", "a", undefined, undefined],
      ["buy", "b", 9n, 10n],
      ["to_usdc", "c", 10n, 9n],
      ["send", "d", undefined, undefined],
    ]);
  });
});
