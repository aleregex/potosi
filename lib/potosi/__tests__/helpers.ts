import { expect } from "vitest";
import { ErrorCode, PotosiError, type ErrorName } from "../errors";
import { MockWorld, type MockWorldOptions } from "../mock/world";
import { SCALE } from "../units";

export const units = (whole: number | bigint) => BigInt(whole) * SCALE;

/** Asserts that `action` is rejected with exactly this error, name and code. */
export function expectReject(action: () => unknown, name: ErrorName): void {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught, `expected rejection ${name}`).toBeInstanceOf(PotosiError);
  expect((caught as PotosiError).errorName).toBe(name);
  expect((caught as PotosiError).code).toBe(ErrorCode[name]);
}

/** An empty world (no other participants) with `alice` holding 10,000 test bonds. */
export function worldWithAlice(options: MockWorldOptions = {}): MockWorld {
  const world = new MockWorld({ seed: false, ...options });
  world.faucet("alice");
  return world;
}

/** Deterministic pseudo-random numbers for property tests. */
export function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
