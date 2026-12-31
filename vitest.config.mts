import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "jsdom",
    include: ["lib/**/*.test.ts", "services/**/*.test.ts", "app/**/*.test.tsx", "tests/unit/**/*.test.{ts,tsx}"],
    exclude: ["node_modules", ".next", "tests/e2e"],
    setupFiles: ["./tests/offline.ts", "./tests/setup.ts"],
    restoreMocks: true,
  },
});
