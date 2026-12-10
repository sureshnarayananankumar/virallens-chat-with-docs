import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    env: { AI_PROVIDER: "mock", NODE_ENV: "test" },
    testTimeout: 30_000,
  },
});
