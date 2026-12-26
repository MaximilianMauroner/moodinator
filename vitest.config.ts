import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";
import { timezoneTestFiles } from "./__tests__/timezoneTestFiles";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@db": path.resolve(__dirname, "db"),
      "@assets": path.resolve(__dirname, "assets"),
    },
  },
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["./__tests__/setup.ts"],
    projects: [
      {
        extends: true,
        test: {
          name: "threads",
          pool: "threads",
          include: ["__tests__/**/*.test.{ts,tsx}"],
          exclude: [...configDefaults.exclude, ...timezoneTestFiles],
        },
      },
      {
        extends: true,
        test: { name: "timezone", pool: "forks", include: timezoneTestFiles },
      },
    ],
  },
});
