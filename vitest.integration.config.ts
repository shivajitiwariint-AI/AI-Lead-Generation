import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Isolated-database integration tests. Run explicitly:
//   npx vitest run --config vitest.integration.config.ts
// They create and drop a scratch TiDB database and need DATABASE_URL in .env.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    globals: true,
    include: ["lib/**/*.integration.ts"],
    testTimeout: 120_000,
    hookTimeout: 300_000,
    fileParallelism: false,
  },
});
