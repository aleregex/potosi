import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/** Tests that send real testnet transactions. Slow, and not part of `pnpm test`. */
export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "jsdom",
    include: ["tests/testnet/**/*.test.tsx"],
    setupFiles: ["./tests/testnet/setup.ts", "./tests/setup.ts"],
    testTimeout: 180_000,
  },
});
