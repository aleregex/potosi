// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PAUSES_MS, untilTaken, wasBusy } from "@/scripts/lib/busy";

const BUSY = { ok: false, stdout: "", stderr: "error: transaction simulation failed: preflight queue full; retry later" };
const DONE = { ok: true, stdout: "1", stderr: "" };

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

it("runs the command again, after a pause, while the network has no room for it", () => {
  const run = vi.fn().mockReturnValueOnce(BUSY).mockReturnValueOnce(BUSY).mockReturnValue(DONE);
  const pause = vi.fn();
  expect(untilTaken(run, pause)).toBe(DONE);
  expect(pause.mock.calls).toEqual([[PAUSES_MS[0]], [PAUSES_MS[1]]]);
});

it("gives up with the failure itself, so that the script still ends in error", () => {
  const run = vi.fn(() => BUSY);
  expect(untilTaken(run, () => {})).toBe(BUSY);
  expect(run).toHaveBeenCalledTimes(PAUSES_MS.length + 1);
});

it("never repeats what a contract refused, nor what may have been sent", () => {
  expect(wasBusy({ ...BUSY, stderr: "Error(Contract, #4)" })).toBe(false);
  expect(wasBusy({ ...BUSY, stderr: `Signing transaction: ${"a".repeat(64)}\n${BUSY.stderr}` })).toBe(false);
  expect(wasBusy({ ...BUSY, ok: true })).toBe(false);
});
