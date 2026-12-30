// @vitest-environment node
import { Address, Networks, TransactionBuilder, rpc, humanizeEvents, scValToNative, xdr, type SorobanEvent } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import type { Operation } from "../client";
import { ErrorCode, PotosiError, type ErrorName } from "../errors";
import { HOUR, LIVE_PARAMS } from "../params";
import { classifyOracles, maxLtvBps, mintPrice, navAccrued, oracleMedian } from "../pricing";
import {
  applyEvent,
  authErrorOf,
  buildEffects,
  contractError,
  decodeAmount,
  encodeAddress,
  encodeAgentLimits,
  encodeAmount,
  encodeAsset,
  encodeOperation,
  failureFromEvents,
  findEvent,
  fromJson,
  hostError,
  readAmount,
  readHealth,
  readInteger,
  readOraclePrice,
  readPosition,
  readPriceParams,
  readReport,
  readReserves,
  readStrings,
  readTotals,
  rescalePrice,
  toJson,
  type AccountState,
  readAgentGrant,
} from "./codec";
import { TESTNET_DEPLOYMENT } from "./deployment";
import { noAnswer } from "./network";
import { recorded } from "./testing";

type ViewName = keyof typeof recorded.views;
const view = (name: ViewName): unknown => scValToNative(xdr.ScVal.fromXdr(recorded.views[name], "base64"));
const nameOf = (run: () => unknown): ErrorName | null => {
  try {
    run();
    return null;
  } catch (error) {
    if (error instanceof PotosiError) return error.errorName;
    throw error;
  }
};

const ME = recorded.account;
const OTHER = TESTNET_DEPLOYMENT.payee;
const ONE = 10_000_000n;
const I128_MAX = 2n ** 127n - 1n;

describe("amounts as i128", () => {
  it.each([0n, 1n, -1n, ONE, -ONE, 2n ** 53n + 1n, 2n ** 64n - 1n, 2n ** 64n, -(2n ** 64n), I128_MAX - 1n, I128_MAX, -I128_MAX - 1n])(
    "%s survives the round trip through XDR",
    (value) => {
      const wire = encodeAmount(value).toXdr("base64");
      const back = xdr.ScVal.fromXdr(wire, "base64");
      expect(back.type).toBe("scvI128");
      expect(decodeAmount(back)).toBe(value);
    },
  );

  it("refuses what does not fit in 128 bits", () => {
    expect(nameOf(() => encodeAmount(I128_MAX + 1n))).toBe("MathOverflow");
    expect(nameOf(() => encodeAmount(-I128_MAX - 2n))).toBe("MathOverflow");
  });

  it("refuses to read anything else as an amount", () => {
    expect(() => decodeAmount(xdr.ScVal.scvBool(true))).toThrow(TypeError);
  });
});

describe("addresses and assets", () => {
  it("encodes accounts and contracts, and refuses labels", () => {
    expect(scValToNative(encodeAddress(ME))).toBe(ME);
    expect(scValToNative(encodeAddress(TESTNET_DEPLOYMENT.vault))).toBe(TESTNET_DEPLOYMENT.vault);
    expect(nameOf(() => encodeAddress("supplier-acme"))).toBe("InvalidRecipient");
    expect(nameOf(() => encodeAddress(""))).toBe("InvalidRecipient");
  });

  it("sends the asset back exactly as the contract gave it", () => {
    expect(encodeAsset(view("asset")).toXdr("base64")).toBe(recorded.views.asset);
    expect(scValToNative(encodeAsset(["Stellar", TESTNET_DEPLOYMENT.bond]))).toEqual(["Stellar", TESTNET_DEPLOYMENT.bond]);
  });
});

describe("structs, from replies recorded on testnet", () => {
  it("Position, with and without debt", () => {
    expect(readPosition(view("position"))).toEqual({ collateral: 9_990_000_000n, debt: 1_039_171_628n, state: "active" });
    expect(readPosition(view("position:empty"))).toEqual({ collateral: 0n, debt: 0n, state: "active" });
    expect(readPosition({ collateral: 1n, debt: 0n, state: 1 }).state).toBe("frozen");
    expect(readPosition({ collateral: 1n, debt: 0n, state: 2 }).state).toBe("closed");
    expect(() => readPosition({ collateral: 1n, debt: 0n, state: 3 })).toThrow("Position.state");
    expect(() => readPosition({ collateral: 1n, state: 0 })).toThrow("Position.debt");
    expect(() => readPosition(null)).toThrow("Position");
  });

  it("Totals and Health agree with each other", () => {
    const totals = readTotals(view("totals"));
    const health = readHealth(view("health"));
    expect(health).toMatchObject({ shortfall: 0n, frozen: false });
    expect(health.bondsExpected).toBe(totals.collateral + totals.reserve);
    expect(health.bondsHeld).toBe(health.bondsExpected);
    expect(totals.surplus).toBe(0n);
  });

  it("price parameters are the documented ones, except where the recorded contract was older", () => {
    // The recording is of the first contracts: no least time between reports, and readings counted for 2 hours.
    const recorded = { ...LIVE_PARAMS, minReportGapSecs: 0, oracleMaxAgeSecs: 2 * HOUR };
    expect(readPriceParams(view("params:lowered-rate"))).toEqual(recorded);
    // The rest of the recording was made earlier the same day, before the accrual rate was lowered.
    expect(readPriceParams(view("params"))).toEqual({ ...recorded, accrualRatePerDay: 1_000n });
    const later = { ...(view("params:lowered-rate") as object), min_report_gap_secs: 3_600n, oracle_max_age_secs: 43_200n };
    expect(readPriceParams(later)).toEqual(LIVE_PARAMS);
  });

  it("oracle readings are brought to 7 decimals, rounding down", () => {
    const read = (name: "Reflector" | "RedStone" | "Chainlink") =>
      readOraclePrice(view(`lastprice:${name}`), readInteger(view(`decimals:${name}`)));
    expect(read("Reflector")?.price).toBe(10_847_906n);
    expect(read("RedStone")?.price).toBe(10_850_077n);
    expect(read("Chainlink")?.price).toBe(10_853_332n);
    expect(rescalePrice(19n, 8)).toBe(1n);
    expect(rescalePrice(5n, 0)).toBe(50_000_000n);
    expect(readOraclePrice(null, 7)).toBeNull();
    expect(readOraclePrice({ price: "1", timestamp: 1n }, 7)).toBeNull();
  });

  it("the rules in pricing.ts give the numbers the contract gave", () => {
    const params = readPriceParams(view("params"));
    const report = readReport(view("last_report"));
    const age = readInteger(view("staleness_secs"));
    const accrued = readAmount(view("nav_accrued"));
    // The recording took a few seconds, so the accrual may be a ledger or two ahead of the age.
    expect(accrued - navAccrued(report.nav, age, params)).toBeLessThanOrEqual(1n);
    const readings = classifyOracles(
      (["Reflector", "RedStone", "Chainlink"] as const).map((name) => ({
        name,
        ...readOraclePrice(view(`lastprice:${name}`), readInteger(view(`decimals:${name}`)))!,
      })),
      report.timestamp + age,
      accrued,
      params,
    );
    expect(readings.map((reading) => reading.status)).toEqual(["ok", "ok", "ok"]);
    const median = oracleMedian(readings, params);
    expect(median).toBe(readAmount(view("oracle_median")));
    expect(mintPrice(accrued, median, params)).toBe(readAmount(view("mint_price")));
    expect(maxLtvBps(age, params)).toBe(readInteger(view("max_ltv_bps")));
    expect(readStrings(view("oracles"))).toEqual(recorded.oracles.map((oracle) => oracle.contractId));
  });
});

describe("agent_of", () => {
  const counter = { day: 20_000n, used: 5n };
  const grant = {
    agent: "GAGENT",
    limits: { max_per_op: 100n, max_per_day: 300n, expires_at: 1_800_000_000n },
    topups: counter,
    repayments: { day: 19_999n, used: 7n },
  };

  it("reads the vault's grant, or nothing", () => {
    expect(readAgentGrant(null)).toBeNull();
    expect(readAgentGrant(undefined)).toBeNull();
    expect(readAgentGrant(grant)).toEqual({
      agent: "GAGENT",
      limits: { maxPerOp: 100n, maxPerDay: 300n, expiresAt: 1_800_000_000 },
      topups: { day: 20_000, used: 5n },
      repayments: { day: 19_999, used: 7n },
    });
  });

  it("refuses a reply of another shape", () => {
    expect(() => readAgentGrant({ ...grant, limits: { max_per_op: 100n } })).toThrow("AgentLimits.max_per_day");
  });
});

describe("errors", () => {
  const contractNames = (Object.keys(ErrorCode) as ErrorName[]).filter((name) => ErrorCode[name] !== 0);

  it.each(contractNames)("maps the contract's code for %s", (name) => {
    expect(contractError(ErrorCode[name]).errorName).toBe(name);
    expect(hostError(`HostError: Error(Contract, #${ErrorCode[name]})`).errorName).toBe(name);
  });

  it("names every code of the vault, with a sentence each", () => {
    const vault = { 300: "Paused", 301: "AccountCapExceeded", 302: "TotalCapExceeded", 303: "InvalidConfig", 304: "MathOverflow", 305: "TargetNotEligible", 306: "NotClosable", 307: "ReserveSufficient", 308: "ExitOnly", 309: "UnbookedLoss", 310: "PtsiExists" };
    for (const [code, name] of Object.entries(vault)) expect(contractError(Number(code)).errorName).toBe(name);
    expect(contractError(200).errorName).toBe("AccountFrozen");
    expect(contractError(17).errorName).toBe("FaucetCapReached");
  });

  it("says so when a code is unknown, and never takes 0 for a name of its own", () => {
    expect(contractError(9999)).toMatchObject({ errorName: "TransactionRejected", code: 0 });
    expect(contractError(9999).message).toContain("9999");
    expect(contractError(0).errorName).toBe("TransactionRejected");
  });

  it("maps a real rejected dry run", () => {
    expect(hostError(recorded.simulations.aboveLimit.error).errorName).toBe("AboveLimit");
  });

  it("maps a missing signature", () => {
    expect(hostError("HostError: Error(Auth, InvalidAction)").errorName).toBe("NotAuthorized");
    expect(hostError("HostError: Error(Context, InvalidAction) ... failed host function call: require_auth").errorName).toBe("NotAuthorized");
    expect(hostError("HostError: Error(Context, InvalidAction)").errorName).toBe("TransactionRejected");
    expect(hostError("HostError: Error(WasmVm, MissingValue)").message).toContain("WasmVm, MissingValue");
    expect(hostError("nonsense").errorName).toBe("TransactionRejected");
  });

  it("maps a timeout and an RPC error to the same plain answer", () => {
    expect(noAnswer(new Error("timeout of 15000ms exceeded")).errorName).toBe("NetworkUnavailable");
    expect(noAnswer({ code: -32603, message: "internal error" }).errorName).toBe("NetworkUnavailable");
    expect(noAnswer(new PotosiError("AboveLimit")).errorName).toBe("AboveLimit");
  });

  it("finds why real transactions failed on chain", async () => {
    const reason = (raw: { diagnosticEventsXdr: string[] }) =>
      failureFromEvents(humanizeEvents(raw.diagnosticEventsXdr.map((event) => xdr.DiagnosticEvent.fromXdr(event, "base64")))).errorName;
    expect(recorded.transactions.failed.status).toBe(rpc.Api.GetTransactionStatus.FAILED);
    // The second of two repayments that were both prepared before either was applied.
    expect(reason(recorded.transactions.failed)).toBe("RepayExceedsDebt");
    // A deposit for somebody else, sent without their signature.
    expect(reason(recorded.transactions.unsigned)).toBe("NotAuthorized");
    expect(failureFromEvents([]).errorName).toBe("TransactionRejected");
  });

  it("quotes the network's own authorization error, and only that kind", () => {
    const quoted = (raw: { diagnosticEventsXdr: string[] }) =>
      authErrorOf(humanizeEvents(raw.diagnosticEventsXdr.map((event) => xdr.DiagnosticEvent.fromXdr(event, "base64"))));
    expect(quoted(recorded.transactions.unsigned)).toBe("Error(Auth, InvalidAction)");
    expect(quoted(recorded.transactions.failed)).toBeNull();
  });
});

describe("effects from the readings before and after", () => {
  const before: AccountState = { balances: { bond: 100n * ONE, ptsi: 50n * ONE }, position: { collateral: 20n * ONE, debt: 10n * ONE } };
  const PRICE = 10_850_000n;
  const nothing = { bondDelta: 0n, ptsiDelta: 0n, collateralDelta: 0n, debtDelta: 0n, fee: 0n, feeAsset: null, priceUsed: null, paidTo: null, paidAmount: 0n };
  const effects = (operation: Operation, event: unknown, from = before) =>
    buildEffects(operation, from, applyEvent(operation, from, event, PRICE));
  const amount = 3n * ONE;

  it("deposit, mint, repay", () => {
    expect(effects({ kind: "deposit", user: ME, amount }, { amount })).toEqual({ ...nothing, subject: ME, bondDelta: -amount, collateralDelta: amount });
    expect(effects({ kind: "mint", user: ME, amount }, { amount, price: PRICE })).toEqual({ ...nothing, subject: ME, ptsiDelta: amount, debtDelta: amount, priceUsed: PRICE });
    expect(effects({ kind: "repay", user: ME, amount }, { amount })).toEqual({ ...nothing, subject: ME, ptsiDelta: -amount, debtDelta: -amount });
  });

  it("withdraw names a price only when there is debt", () => {
    const operation: Operation = { kind: "withdraw", user: ME, amount };
    const moved = { ...nothing, subject: ME, bondDelta: amount, collateralDelta: -amount };
    expect(effects(operation, { amount })).toEqual({ ...moved, priceUsed: PRICE });
    const free = { ...before, position: { collateral: 20n * ONE, debt: 0n } };
    expect(effects(operation, { amount }, free)).toEqual(moved);
  });

  it("pay, to somebody else and to oneself", () => {
    const event = { amount, price: PRICE };
    const paid = { ...nothing, subject: ME, debtDelta: amount, priceUsed: PRICE, paidAmount: amount };
    expect(effects({ kind: "pay", user: ME, to: OTHER, amount }, event)).toEqual({ ...paid, paidTo: OTHER });
    expect(effects({ kind: "pay", user: ME, to: ME, amount }, event)).toEqual({ ...paid, paidTo: ME, ptsiDelta: amount });
  });

  it("sell and redeem carry their fee", () => {
    expect(effects({ kind: "sell", user: ME, bondAmount: amount }, { amount, paid: 7n, fee: 2n, price: PRICE })).toEqual({
      ...nothing, subject: ME, bondDelta: -amount, ptsiDelta: 7n, fee: 2n, feeAsset: "PTSI", priceUsed: PRICE,
    });
    expect(effects({ kind: "redeem", caller: ME, ptsiAmount: amount }, { amount, bonds: 5n, fee: 1n, price: PRICE })).toEqual({
      ...nothing, subject: ME, bondDelta: 5n, ptsiDelta: -amount, fee: 1n, feeAsset: "BOND", priceUsed: PRICE,
    });
  });

  it("redeem_from touches the caller's position only when the caller is the target", () => {
    const event = { amount, bonds: 5n, fee: 1n, price: PRICE, collateral_taken: 4n, debt_lowered: 3n };
    const redeemed = { ...nothing, subject: ME, bondDelta: 5n, ptsiDelta: -amount, fee: 1n, feeAsset: "BOND", priceUsed: PRICE };
    expect(effects({ kind: "redeem_from", caller: ME, ptsiAmount: amount, target: OTHER }, event)).toEqual(redeemed);
    expect(effects({ kind: "redeem_from", caller: ME, ptsiAmount: amount, target: ME }, event)).toEqual({
      ...redeemed, collateralDelta: -4n, debtDelta: -3n,
    });
  });

  it("exit asks for either redemption, with void for no target, and is read from that redemption's event", () => {
    const alone: Operation = { kind: "exit", caller: ME, ptsiAmount: amount, target: null };
    const from: Operation = { ...alone, target: ME };
    const call = encodeOperation(alone);
    expect(call).toMatchObject({ contract: "vault", method: "exit", authorizer: ME, event: "redeemed" });
    expect(call.args.map(({ type }) => type)).toEqual(["scvAddress", "scvI128", "scvVoid"]);
    expect(encodeOperation(from)).toMatchObject({ method: "exit", authorizer: ME, event: "redeemed_from" });
    expect(encodeOperation(from).args.map((arg) => scValToNative(arg) as unknown)).toEqual([ME, amount, ME]);

    const event = { amount, bonds: 5n, fee: 1n, price: PRICE };
    const left = { ...nothing, subject: ME, bondDelta: 5n, ptsiDelta: -amount, fee: 1n, feeAsset: "BOND", priceUsed: PRICE };
    expect(effects(alone, event)).toEqual(left);
    const taken = { ...event, collateral_taken: 4n, debt_lowered: 3n };
    expect(effects({ ...alone, target: OTHER }, taken)).toEqual(left);
    expect(effects(from, taken)).toEqual({ ...left, collateralDelta: -4n, debtDelta: -3n });
  });

  it("refuses to invent effects when the vault's event is missing", () => {
    expect(() => effects({ kind: "deposit", user: ME, amount }, null)).toThrow("unexpected contract reply");
  });

  // The seven calls recorded on testnet: the dry run and the applied transaction tell the same story.
  const real: Record<"deposit" | "mint" | "pay" | "sell" | "redeem" | "withdraw" | "repay", Operation> = {
    deposit: { kind: "deposit", user: ME, amount: 20n * ONE },
    mint: { kind: "mint", user: ME, amount: 10n * ONE },
    pay: { kind: "pay", user: ME, to: OTHER, amount: ONE },
    sell: { kind: "sell", user: ME, bondAmount: 2n * ONE },
    redeem: { kind: "redeem", caller: ME, ptsiAmount: ONE },
    withdraw: { kind: "withdraw", user: ME, amount: ONE },
    repay: { kind: "repay", user: ME, amount: 6n * ONE },
  };

  it.each(Object.keys(real) as Array<keyof typeof real>)("%s, from the events recorded on testnet", (kind) => {
    const operation = real[kind];
    const { vault } = TESTNET_DEPLOYMENT;
    const { event } = encodeOperation(operation);
    const dryRun: SorobanEvent[] = humanizeEvents(recorded.simulations[kind].events.map((item) => xdr.DiagnosticEvent.fromXdr(item, "base64")));
    const applied: SorobanEvent[] = recorded.transactions[kind].events.contractEventsXdr.flatMap((list) =>
      humanizeEvents(list.map((item) => xdr.ContractEvent.fromXdr(item, "base64"))),
    );
    // The recording is of one deployment; the lookup must use its vault even after a new one is deployed.
    const vaultId = recorded.vault;
    const expected = effects(operation, findEvent(dryRun, vaultId, event));
    const actual = effects(operation, findEvent(applied, vaultId, event));
    expect(actual).toMatchObject({ collateralDelta: expected.collateralDelta, debtDelta: expected.debtDelta, feeAsset: expected.feeAsset });
    if (vault !== vaultId) expect(findEvent(applied, vault, event)).toBeNull();
    const moved = [actual.bondDelta, actual.ptsiDelta, actual.collateralDelta, actual.debtDelta];
    expect(moved.some((delta) => delta !== 0n)).toBe(true);
  });
});

describe("the agent and freeze calls, recorded on testnet", () => {
  const run = recorded.agentAndFreeze;
  const { user, agent, vault, bond } = run;
  const limits = { maxPerOp: BigInt(run.limits.maxPerOp), maxPerDay: BigInt(run.limits.maxPerDay), expiresAt: run.limits.expiresAt };
  const HUNDRED = 100n * ONE;

  /** The arguments the network accepted, read from the sent transaction. */
  function sent(envelope: string): { contract: string; method: string; args: string[] } {
    const transaction = TransactionBuilder.fromXdr(envelope, Networks.TESTNET);
    const operation = "operations" in transaction ? transaction.operations[0] : null;
    if (operation?.type !== "invokeHostFunction" || operation.func.type !== "hostFunctionTypeInvokeContract") {
      throw new Error("not a contract call");
    }
    const call = operation.func.value;
    return {
      contract: Address.fromScAddress(call.contractAddress).toString(),
      method: call.functionName.toString(),
      args: call.args.map((arg) => arg.toXdr("base64")),
    };
  }

  const liveUntilLedger = (
    humanizeEvents(run.simulations.approve.events.map((item) => xdr.DiagnosticEvent.fromXdr(item, "base64"))).find(
      (event) => event.topics[0] === "approve",
    )!.data as { live_until_ledger: number }
  ).live_until_ledger;

  const CALLS = {
    set_agent: { kind: "set_agent", user, agent, limits },
    approve: { kind: "approve_topups", user, amount: 2n * HUNDRED, expiresAt: 0 },
    agent_topup: { kind: "agent_topup", agent, user, amount: HUNDRED },
    agent_repay: { kind: "agent_repay", agent, user, amount: HUNDRED },
    sync_freeze: { kind: "sync_freeze", user },
    revoke_agent: { kind: "revoke_agent", user },
  } satisfies Record<string, Operation>;

  const encode = (operation: Operation) => encodeOperation(operation, { spender: vault, liveUntilLedger });
  const eventsOf = (name: keyof typeof CALLS | "loss_booked"): SorobanEvent[] =>
    run.transactions[name].events.contractEventsXdr.flatMap((list) =>
      humanizeEvents(list.map((item) => xdr.ContractEvent.fromXdr(item, "base64"))),
    );

  it.each(Object.keys(CALLS) as Array<keyof typeof CALLS>)("encodes %s as the network accepted it", (name) => {
    const call = encode(CALLS[name]);
    expect(sent(run.transactions[name].envelopeXdr)).toEqual({
      contract: call.contract === "bond" ? bond : vault,
      method: call.method,
      args: call.args.map((arg) => arg.toXdr("base64")),
    });
  });

  it("encodes the limits with the field names of the contract's struct, and the vault reports them back", () => {
    expect(scValToNative(encodeAgentLimits(limits))).toEqual({
      max_per_op: limits.maxPerOp,
      max_per_day: limits.maxPerDay,
      expires_at: BigInt(limits.expiresAt),
    });
    expect(findEvent(eventsOf("set_agent"), vault, "agent_set")).toEqual(scValToNative(encodeAgentLimits(limits)));
    expect(nameOf(() => encodeAgentLimits({ ...limits, maxPerDay: I128_MAX + 1n }))).toBe("MathOverflow");
    expect(nameOf(() => encodeAgentLimits({ ...limits, expiresAt: -1 }))).toBe("InvalidAmount");
  });

  it("an allowance cannot be encoded without its spender and last ledger", () => {
    expect(() => encodeOperation(CALLS.approve)).toThrow(TypeError);
  });

  const before: AccountState = { balances: { bond: 100n * ONE, ptsi: 150n * ONE }, position: { collateral: 200n * ONE, debt: 150n * ONE } };
  const moved = (name: keyof typeof CALLS, events: SorobanEvent[]) => {
    const operation: Operation = CALLS[name];
    const { contract, event } = encode(operation);
    const data = findEvent(events, contract === "bond" ? bond : vault, event);
    const { bondDelta, ptsiDelta, collateralDelta, debtDelta } = buildEffects(operation, before, applyEvent(operation, before, data, null));
    return { bondDelta, ptsiDelta, collateralDelta, debtDelta };
  };
  const nothing = { bondDelta: 0n, ptsiDelta: 0n, collateralDelta: 0n, debtDelta: 0n };

  it.each([
    ["set_agent", nothing],
    ["approve", nothing],
    ["agent_topup", { ...nothing, bondDelta: -HUNDRED, collateralDelta: HUNDRED }],
    ["agent_repay", { ...nothing, ptsiDelta: -HUNDRED, debtDelta: -HUNDRED }],
    ["sync_freeze", nothing],
    ["revoke_agent", nothing],
  ] as const)("reads what %s moved, in the dry run and once applied", (name, expected) => {
    const dryRun = humanizeEvents(run.simulations[name].events.map((item) => xdr.DiagnosticEvent.fromXdr(item, "base64")));
    expect(moved(name, dryRun)).toEqual(expected);
    expect(moved(name, eventsOf(name))).toEqual(expected);
  });

  it("charges a booked loss to the collateral", () => {
    expect(moved("sync_freeze", eventsOf("loss_booked"))).toEqual({ ...nothing, collateralDelta: -50n * ONE });
  });

  it("names the bond's refusal of a top-up without allowance", () => {
    expect(hostError(run.simulations.noAllowance.error).errorName).toBe("InsufficientAllowance");
  });
});

describe("receipts in sessionStorage", () => {
  it("keep their bigints exactly", () => {
    const value = { a: 1n, b: [-(2n ** 100n)], c: "1", d: null, e: { f: 0n } };
    expect(fromJson(toJson(value))).toEqual(value);
  });
});

describe("the reserves of the pool", () => {
  // As the pair on testnet answered on 24 December 2026: PTSI is its token_0.
  const tokens = { ptsi: TESTNET_DEPLOYMENT.ptsi, usdc: TESTNET_DEPLOYMENT.market!.usdc };
  const reserves = [5_011_141_815n, 4_991_492_729n];

  it("gives each side the reserve of its own token", () => {
    expect(readReserves({ reserves, token0: tokens.ptsi, token1: tokens.usdc }, tokens)).toEqual({
      ptsi: 5_011_141_815n,
      usdc: 4_991_492_729n,
    });
  });

  it("does not swap the sides when the pair sorts PTSI second", () => {
    expect(readReserves({ reserves, token0: tokens.usdc, token1: tokens.ptsi }, tokens)).toEqual({
      ptsi: 4_991_492_729n,
      usdc: 5_011_141_815n,
    });
  });

  it("refuses a pair of other tokens or a reply of another shape", () => {
    expect(() => readReserves({ reserves, token0: tokens.ptsi, token1: "C" }, tokens)).toThrow();
    expect(() => readReserves({ reserves, token0: tokens.ptsi, token1: tokens.ptsi }, tokens)).toThrow();
    expect(() => readReserves({ reserves: [1n], token0: tokens.ptsi, token1: tokens.usdc }, tokens)).toThrow();
    expect(() => readReserves({ reserves: ["1", "2"], token0: tokens.ptsi, token1: tokens.usdc }, tokens)).toThrow();
  });
});
