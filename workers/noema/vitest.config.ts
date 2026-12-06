import { defineConfig } from "vitest/config";

const junit = process.env.NOEMA_VITEST_JUNIT;

export default defineConfig({
  test: {
    setupFiles: ["./test/setup.ts"],
    ...(junit ? { reporters: ["default", "junit"], outputFile: { junit } } : {}),
  },
});
