import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: {
      reporter: ["text", "html"],
      include: [
        "src/domain/**/*.ts",
        "src/editor/**/*.ts",
        "src/geometry/**/*.ts",
        "src/validation/**/*.ts",
      ],
    },
  },
});
