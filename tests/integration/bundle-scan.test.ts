// SEIT-C11-B inspection: no server credential name or key-shaped value in browser assets.
// Run after `pnpm build` (fixture env only); scans .next/static and the standalone copy.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { globSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..", "..");
const pattern = /ANTHROPIC_API_KEY|TAVILY_API_KEY|NEXT_PUBLIC_[A-Z0-9_]*(?:KEY|SECRET|TOKEN)|sk-ant-[A-Za-z0-9_-]{16,}|tvly-[A-Za-z0-9_-]{16,}/;

function scan(dir: string): string[] {
  return globSync("**/*.{js,mjs,css,html,json,txt,map}", { cwd: dir })
    .filter((f) => pattern.test(readFileSync(join(dir, f), "utf8")));
}

test("SEIT-C11-B-01 browser assets contain no credential names or key-shaped strings", () => {
  const dirs = [".next/static", ".next/standalone/.next/static"].map((d) => join(ROOT, d)).filter(existsSync);
  assert.ok(dirs.length > 0, "no build output: run the fixture build first");
  for (const d of dirs) assert.deepEqual(scan(d), [], d);
});

test("SEIT-C11-B-02 negative: a seeded NEXT_PUBLIC credential reference fails the scan", () => {
  const d = mkdtempSync(join(tmpdir(), "tb-s7-bundle-"));
  try {
    mkdirSync(join(d, "chunks"));
    writeFileSync(join(d, "chunks", "a.js"), 'const k=process.env.NEXT_PUBLIC_ANTHROPIC_API_KEY;');
    writeFileSync(join(d, "chunks", "b.js"), "const ok=1;");
    assert.deepEqual(scan(d), ["chunks/a.js"]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
