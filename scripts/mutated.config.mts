import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TARGET = join(ROOT, process.env.POTOSI_MUTATED!);

/** For `pnpm mutants` only: the tests of lib/potosi see the file named by POTOSI_MUTANT in the place of POTOSI_MUTATED. */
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
