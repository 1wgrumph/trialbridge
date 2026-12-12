// SEIT-C11-B (source inspection for S3 paths): no browser-exposed credential names or client modules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "../../src/reasoning");

test("SEIT-C11-B src/reasoning has no NEXT_PUBLIC credential reference or client directive", () => {
  assert.ok(existsSync(dir), "S3 not implemented: src/reasoning is missing");
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.(ts|tsx)$/.test(f));
  assert.ok(files.length > 0, "S3 not implemented: src/reasoning has no sources");
  for (const f of files) {
    const text = readFileSync(join(dir, f), "utf8");
    assert.doesNotMatch(text, /NEXT_PUBLIC_\w*(KEY|TOKEN|SECRET)/, f);
    assert.doesNotMatch(text, /^\s*["']use client["']/m, f);
    assert.doesNotMatch(text, /sk-ant-[A-Za-z0-9_-]{8,}|tvly-[A-Za-z0-9_-]{8,}/, `${f} contains a key-shaped string`);
  }
});
