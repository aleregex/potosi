/**
 * Testnet mode. Kept out of `lib/potosi/index.ts` on purpose: it brings the
 * Stellar SDK with it, and the simulated mode must not download that.
 */
export { testnetBackend, type TestnetOptions } from "./backend";
export { mainnetBackend, type MainnetOptions } from "./mainnet";
export { SorobanClient } from "./client";
