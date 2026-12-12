// Remote-boundary doubles for S2 tests: ClinicalTrials.gov v2 payloads and a Tavily MCP server.
// All identifiers below are synthetic; none is a live NCT, facility, contact or resource.
import assert from "node:assert/strict";

export async function load(rel: string): Promise<any> {
  try {
    return await import(rel);
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes(rel.split("/").pop()!)) {
      assert.fail(`S2 not implemented: ${rel} is missing`);
    }
    throw err;
  }
}

export const RESEARCH = "../../src/research/index.ts";
export const NOW = new Date("2026-12-12T18:00:00.000Z");
export const origin = { city: "Austin", state: "Texas" };

type Loc = {
  facility: string; city: string; state: string; country?: string; status?: string;
  contacts?: { name: string; role?: string; phone?: string; email?: string }[];
  geoPoint?: { lat: number; lon: number };
};

export function study(nctId: string, locations: Loc[], over: Record<string, unknown> = {}) {
  return {
    protocolSection: {
      identificationModule: { nctId, briefTitle: `Synthetic study ${nctId}` },
      statusModule: { overallStatus: "RECRUITING", lastUpdatePostDateStruct: { date: "2026-11-30" } },
      conditionsModule: { conditions: ["Triple Negative Breast Cancer"] },
      designModule: { phases: ["PHASE2"] },
      eligibilityModule: { eligibilityCriteria: "Inclusion Criteria:\n* Synthetic criterion" },
      contactsLocationsModule: {
        centralContacts: [{ name: "Central Desk", role: "CONTACT", phone: "555-0199", email: "central@example.org" }],
        locations: locations.map((l) => ({ country: "United States", ...l })),
      },
      ...over,
    },
  };
}

export const AUSTIN: Loc = {
  facility: "Synthetic Austin Oncology Center", city: "Austin", state: "Texas", status: "RECRUITING",
  contacts: [{ name: "Site Coordinator A", role: "CONTACT", phone: "555-0100", email: "site-a@example.org" }],
  geoPoint: { lat: 30.27, lon: -97.74 },
};
// Recruiting study, but this site publishes no local status, contacts or coordinates.
export const HOUSTON: Loc = { facility: "Synthetic Houston Cancer Institute", city: "Houston", state: "Texas" };
export const BOSTON: Loc = {
  facility: "Synthetic Boston Medical", city: "Boston", state: "Massachusetts", status: "NOT_YET_RECRUITING",
  contacts: [{ name: "Site Coordinator B", role: "CONTACT", email: "site-b@example.org" }],
  geoPoint: { lat: 42.36, lon: -71.06 },
};
export const C02_NCT = "NCT09990001";
// The Austin location appears twice to prove facility+city+state deduplication.
export const c02Payload = (nextPageToken?: string) => ({
  studies: [study(C02_NCT, [AUSTIN, HOUSTON, BOSTON, AUSTIN])],
  ...(nextPageToken ? { nextPageToken } : {}),
});

export type Call = { url: string; method: string; headers: Record<string, string>; body: string | undefined };

function headersOf(init: any): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(init?.headers ?? {}).forEach((v, k) => { out[k] = v; });
  return out;
}

async function capture(input: any, init: any): Promise<Call> {
  const req = input instanceof Request ? input : null;
  const url = req ? req.url : String(input);
  const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
  const headers = req ? Object.fromEntries(req.headers) : headersOf(init);
  const body = init?.body != null ? String(init.body) : req ? await req.clone().text() : undefined;
  return { url, method, headers, body };
}

/** Registry double: `respond(call, n)` returns a payload object, a Response, or throws. */
export function registryFetch(respond: (call: Call, n: number) => unknown) {
  const calls: Call[] = [];
  const fetch = async (input: any, init?: any) => {
    const call = await capture(input, init);
    calls.push(call);
    const out = await respond(call, calls.length);
    return out instanceof Response ? out : Response.json(out);
  };
  return { fetch, calls };
}

// ---- Tavily MCP double -------------------------------------------------------------------------

export const MCP_URL = "https://mcp.tavily.com/mcp/";
export const HTTPS_SEARCH_URL = "https://api.tavily.com/search";
export const KEY = "tvly-fixture-not-a-real-key-000";
export const SESSION = "sess-fixture-1";
export const PROTOCOL = "2025-06-18";

export const searchSchema = {
  type: "object",
  properties: {
    query: { type: "string" }, search_depth: { type: "string", enum: ["basic", "advanced"] },
    max_results: { type: "number" }, include_domains: { type: "array", items: { type: "string" } },
    include_raw_content: { type: "boolean" },
  },
  required: ["query"],
};

export const NAV = {
  title: "Patient Navigation | Synthetic Austin Oncology Center",
  url: "https://www.synthetic-austin-oncology.example/patient-navigation",
  content: "Our patient navigators help families arrange lodging and transportation during treatment in Austin, Texas.",
  score: 0.91,
};
export const LODGING = {
  title: "Free lodging for cancer patients in Austin",
  url: "https://lodging.example.org/austin-hope-lodge",
  content: "Free lodging is available for cancer patients receiving treatment in Austin, Texas, with an accessible room on request.",
  score: 0.84,
};

type McpOpts = {
  sse?: boolean;
  tools?: unknown[];
  results?: unknown[];
  failOn?: "initialize" | "tools/call";
};

export function mcpFetch(opts: McpOpts = {}) {
  const calls: (Call & { rpc?: any })[] = [];
  const tools = opts.tools ?? [
    { name: "tavily_search", description: "search", inputSchema: searchSchema },
    { name: "tavily_extract", description: "extract", inputSchema: { type: "object", properties: { urls: { type: "array" } } } },
  ];
  const results = opts.results ?? [NAV, LODGING];
  const reply = (id: unknown, result: unknown, extra: Record<string, string> = {}) => {
    const msg = JSON.stringify({ jsonrpc: "2.0", id, result });
    return opts.sse
      ? new Response(`event: message\ndata: ${msg}\n\n`, { headers: { "content-type": "text/event-stream", ...extra } })
      : new Response(msg, { headers: { "content-type": "application/json", ...extra } });
  };
  const fetch = async (input: any, init?: any) => {
    const call = await capture(input, init);
    const rpc = call.body ? JSON.parse(call.body) : undefined;
    calls.push({ ...call, rpc });
    if (call.url !== MCP_URL) return new Response("not found", { status: 404 });
    if (opts.failOn === rpc?.method) throw new TypeError("fetch failed: synthetic timeout");
    switch (rpc?.method) {
      case "initialize":
        return reply(rpc.id, {
          protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "fake-tavily", version: "0.0.0" },
        }, { "mcp-session-id": SESSION });
      case "notifications/initialized":
        return new Response(null, { status: 202 });
      case "tools/list":
        return reply(rpc.id, { tools });
      case "tools/call":
        return reply(rpc.id, {
          content: [{ type: "text", text: JSON.stringify({ query: rpc.params?.arguments?.query, results }) }],
          isError: false,
        });
      default:
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc?.id, error: { code: -32601, message: "no" } }), { status: 200 });
    }
  };
  const methods = () => calls.filter((c) => c.url === MCP_URL).map((c) => c.rpc?.method);
  const paidCalls = () => calls.filter((c) => c.rpc?.method === "tools/call" || c.url.startsWith(HTTPS_SEARCH_URL)).length;
  return { fetch, calls, methods, paidCalls };
}
