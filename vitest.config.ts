import { spawnSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { configDefaults, defineConfig } from "vitest/config";

const specPattern = "tests/**/*.{test,spec}.{ts,tsx}";
const e2ePattern = "tests/e2e/**";
const nodeTestFiles = globSync(specPattern, { exclude: [e2ePattern] }).filter((file) =>
  /\b(?:from|import)\s*["']node:test["']/.test(readFileSync(file, "utf8")),
);

export default defineConfig({
  test: {
    include: [specPattern],
    exclude: [...configDefaults.exclude, e2ePattern, ...nodeTestFiles],
  },
});

if (import.meta.main) {
  const filters = process.argv.slice(2);
  const files = nodeTestFiles.filter((file) => !filters.length || filters.some((filter) => file.includes(filter)));
  const nodeRun = files.length ? spawnSync(process.execPath, [
    "--experimental-strip-types", "--test", ...files,
  ], { stdio: "inherit" }) : null;
  const vitestRun = spawnSync(process.execPath, [
    "node_modules/vitest/vitest.mjs", "run", "--passWithNoTests", ...filters,
  ], { stdio: "inherit" });
  process.exitCode = Number((nodeRun !== null && nodeRun.status !== 0) || vitestRun.status !== 0);
}
