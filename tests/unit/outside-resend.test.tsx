// Written by dexalien for the outside review of 30 December 2026 (github.com/aleregex/potosi/issues/1).
// The cases that start with "ours:" were added when the finding was fixed.
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PENDING_MS, PotosiError } from "@/lib/potosi";
const visitor = vi.hoisted(() => ({ testAccount: false }));
vi.mock("@/app/potosi-provider", () => ({ usePotosi: () => ({ mode: "testnet", settle: async () => {}, testAccount: visitor.testAccount }) }));
import { useSend } from "@/app/first/use-send";

let debt = 0n;
beforeEach(() => {
  localStorage.clear();
  visitor.testAccount = false;
  debt = 0n;
  vi.useFakeTimers();
});
afterEach(() => void vi.useRealTimers());

const client = { position: async () => ({ collateral: 0n, debt, state: "active" }), balances: async () => ({ bond: 0n, ptsi: debt }), activityOf: async () => ({ items: [] }) };
const visit = { client, account: { address: "CPASSKEY", balances: { bond: 0n, ptsi: 0n } }, statement: { kept: 0n, bonds: 0n, owed: 0n } } as never;

/** Presses the button and lets the time it takes go by. Says how it ended. */
async function press(send: ReturnType<typeof useSend>, act: () => Promise<{ hash: string }>): Promise<string> {
  const end = send({ kind: "mint", amount: 100n }, act).catch((error: unknown) => (error as PotosiError).errorName);
  await vi.advanceTimersByTimeAsync(10_000);
  return end;
}

it("outside review: a second press does not send again while the first can still be applied", async () => {
  const { result } = renderHook(() => useSend(visit));
  // The sponsor took it and the connection dropped: exactly what SponsorClient.submit throws.
  const act = vi.fn(async () => { throw new PotosiError("Unconfirmed"); });
  await press(result.current, act);
  expect(await press(result.current, act)).toBe("Unconfirmed");
  expect(await press(result.current, act)).toBe("Unconfirmed");
  expect(act).toHaveBeenCalledTimes(1);
});

it("ours: a second press waits, finds the first one applied meanwhile and opens it", async () => {
  const { result } = renderHook(() => useSend(visit));
  const act = vi.fn(async () => { throw new PotosiError("Unconfirmed"); });
  await press(result.current, act);
  setTimeout(() => (debt = 100n), 1_000);
  expect(await press(result.current, act)).toBe("/account");
  expect(act).toHaveBeenCalledTimes(1);
});

it.each([
  ["the test account's", true, PENDING_MS.testAccount],
  ["a passkey's or a wallet's", false, PENDING_MS.wallet],
])("ours: it sends again once %s time is over, and not before", async (_whose, testAccount, life) => {
  visitor.testAccount = testAccount;
  const { result } = renderHook(() => useSend(visit));
  const act = vi.fn<() => Promise<{ hash: string }>>().mockRejectedValueOnce(new PotosiError("Unconfirmed")).mockResolvedValue({ hash: "aa" });
  await press(result.current, act);
  // `press` lets ten seconds go by each time.
  await vi.advanceTimersByTimeAsync(life - 25_000);
  expect(await press(result.current, act)).toBe("Unconfirmed");
  expect(act).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(6_000);
  expect(await press(result.current, act)).toBe("/receipt/aa");
  expect(act).toHaveBeenCalledTimes(2);
});

it("ours: it sends nothing while the network does not say what became of the first one", async () => {
  const { result } = renderHook(() => useSend(visit));
  const act = vi.fn(async () => { throw new PotosiError("Unconfirmed"); });
  await press(result.current, act);
  const position = vi.spyOn(client, "position").mockRejectedValue(new PotosiError("NetworkUnavailable"));
  await vi.advanceTimersByTimeAsync(PENDING_MS.wallet);
  expect(await press(result.current, act)).toBe("NetworkUnavailable");
  position.mockRestore();
  expect(await press(result.current, act)).toBe("Unconfirmed");
  expect(act).toHaveBeenCalledTimes(2);
});
