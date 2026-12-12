import { z } from "zod";
import { caseVersionSchema } from "../src/contracts/case.ts";
import { evidenceSchema } from "../src/contracts/common.ts";
import { supportClaimSchema } from "../src/contracts/reasoning.ts";

const siteSchema = z.object({
  id: z.string(), facility: z.string(), localStatus: z.string().nullable(), mode: z.string(),
  distanceMiles: z.number().nullish(),
});
const proofSchema = z.object({
  runId: z.string().min(1),
  siteId: z.string(),
  registry: z.object({
    runId: z.string(), mode: z.literal("live"), nctId: z.string().regex(/^NCT\d{8}$/),
    localStatus: z.string().min(1), source: evidenceSchema,
  }),
  tavily: z.object({
    runId: z.string(), mode: z.literal("live"), transport: z.literal("mcp"), tool: z.literal("tavily_search"),
    evidence: z.array(evidenceSchema).min(1),
  }),
  claude: z.object({
    runId: z.string(), mode: z.literal("live"),
    claims: z.array(supportClaimSchema.extend({ source: evidenceSchema })).min(1),
  }),
});

class SmokeFailure extends Error {}

async function smoke() {
  const target = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
  if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" ||
      target.username || target.password || target.pathname !== "/" || target.search || target.hash) {
    throw new SmokeFailure("Use a loopback HTTP origin on 127.0.0.1.");
  }

  let cookie: string | undefined;
  async function request(path: string, method = "GET", input?: object) {
    const headers = new Headers();
    if (cookie) headers.set("cookie", cookie);
    if (input) headers.set("content-type", "application/json");
    const response = await fetch(new URL(path, target), {
      method, headers, body: input && JSON.stringify(input), redirect: "error", signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new SmokeFailure(`Local app returned HTTP ${response.status} for ${method}.`);
    return response;
  }

  const opened = await request("/api/cases/demo", "POST", { sampleId: "austin" });
  cookie = opened.headers.get("set-cookie")?.split(";", 1)[0];
  if (!cookie) throw new SmokeFailure("The local app did not create a sample session.");
  const { caseId } = caseVersionSchema.parse(await opened.json());
  const path = `/api/cases/${encodeURIComponent(caseId)}`;
  try {
    await request(`${path}/discover`, "POST", { condition: "Triple Negative Breast Cancer", region: "us" });
    const { sites } = z.object({ sites: z.array(siteSchema) }).parse(await (await request(`${path}/view`)).json());
    const requested = process.argv[3];
    const site = sites.filter((site) => site.mode === "live" && site.localStatus &&
      (requested ? site.id === requested || site.facility === requested : site.localStatus === "RECRUITING"))
      .sort((a, b) => (a.distanceMiles ?? Infinity) - (b.distanceMiles ?? Infinity))[0];
    if (!site) throw new SmokeFailure("Live registry evidence with a published local status is unmet.");

    await request(`${path}/selection`, "POST", { siteId: site.id });
    const proof = proofSchema.safeParse(await (await request(`${path}/proof`)).json());
    if (!proof.success) throw new SmokeFailure("Live registry, Tavily MCP or exact Claude citation evidence is unmet.");
    const { runId, registry, tavily, claude } = proof.data;
    const tavilySources = new Map(tavily.evidence.map((source) => [source.id, source]));
    if (proof.data.siteId !== site.id || registry.localStatus !== site.localStatus ||
        registry.source.mode !== "live" || registry.source.sourceType !== "registry" ||
        !registry.source.url?.startsWith("https://clinicaltrials.gov/") ||
        [registry, tavily, claude].some((step) => step.runId !== runId) ||
        claude.claims.some(({ evidenceId, excerpt, source }) => {
          const original = tavilySources.get(evidenceId);
          return source.id !== evidenceId || !source.url || source.mode !== "live" || original?.mode !== "live" ||
            source.url !== original.url || source.excerpt !== original.excerpt ||
            source.retrievedAt !== original.retrievedAt || !original.excerpt.includes(excerpt);
        })) {
      throw new SmokeFailure("Provider evidence lacks same-run linkage or exact original citation support.");
    }

    console.log(JSON.stringify({
      runId, siteId: site.id, registry, tavily, claude,
    }));
  } finally {
    try {
      await request(path, "DELETE");
    } catch {
      console.error("The local sample could not be reset.");
      process.exitCode = 1;
    }
  }
}

try {
  await smoke();
} catch (error) {
  // Only report fixed validation and local status messages. Inputs may contain operator data.
  console.error(error instanceof SmokeFailure ? error.message : "The local smoke could not read the expected response.");
  process.exitCode = 1;
}
