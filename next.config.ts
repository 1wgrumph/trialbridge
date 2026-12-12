import { cpSync, existsSync, globSync, readFileSync } from "node:fs";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  output: "standalone",
  async rewrites() {
    return [{ source: "/", destination: "/fixture" }];
  },
  outputFileTracingIncludes: { "/*": ["./skills/**/SKILL.md", "./skills/**/schema.ts", "./skills/**/examples.json"] },
  experimental: { cpus: 4 },
};

export default nextConfig;

if (import.meta.main) {
  const assetRoot = process.argv[2] ?? ".next/static";
  const assets = globSync("**/*", { cwd: assetRoot, withFileTypes: true }).filter((entry) =>
    entry.isFile() && /\.(?:js|map|css|json|html)$/.test(entry.name),
  );
  const credentialMarker = /(?:ANTHROPIC|TAVILY)_API_KEY|\b(?:sk-ant-|tvly-)[A-Za-z0-9_-]{12,}/;
  const match = assets.find((asset) => credentialMarker.test(readFileSync(`${asset.parentPath}/${asset.name}`, "utf8")));
  if (!assets.length || match) {
    console.error(match ? "Credential marker found in a client asset" : "No client assets to verify");
    process.exitCode = 1;
  } else {
    if (process.argv[2] === undefined) {
      cpSync(assetRoot, ".next/standalone/.next/static", { recursive: true });
      if (existsSync("public")) cpSync("public", ".next/standalone/public", { recursive: true });
    }
    console.log(`Client credential markers clear in ${assets.length} assets`);
  }
}
