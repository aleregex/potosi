import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TARGET = fileURLToPath(new URL("../lib/potosi/pricing.ts", import.meta.url));

/** For `pnpm mutants` only: the tests of lib/potosi see the file named by POTOSI_MUTANT in the place of pricing.ts. */
export default defineConfig({
  root: ROOT,
  plugins: [
    {
      name: "potosi-mutant",
      enforce: "pre",
      load: (id) => (id === TARGET ? readFileSync(process.env.POTOSI_MUTANT!, "utf8") : null),
    },
  ],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["lib/potosi/**/*.test.ts"],
    restoreMocks: true,
    // The cache knows a module by its path, and would answer with the unchanged file.
    fsModuleCache: false,
  },
});
