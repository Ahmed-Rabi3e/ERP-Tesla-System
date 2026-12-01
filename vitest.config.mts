import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
  // tsconfig uses `jsx: preserve` for Next.js; tests need JSX compiled.
  oxc: {
    jsx: { runtime: "automatic" },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/setup/global-mongo.ts"],
    setupFiles: ["tests/setup/next-mocks.ts"],
    // Each file gets its own database on a shared in-memory replica set,
    // but files run one at a time to keep the module-level connection simple.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
