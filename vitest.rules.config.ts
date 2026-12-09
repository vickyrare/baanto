import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src")
    }
  },
  test: {
    environment: "node",
    globals: false,
    include: ["test/rules/**/*.test.ts"],
    hookTimeout: 20_000,
    testTimeout: 20_000
  }
});
