import { defineConfig } from "vitest/config";
import path from "node:path";

// Unit tests run in Node. The "@" alias matches tsconfig so tests can import app code.
export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts", "tests/**/*.test.ts"] },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
