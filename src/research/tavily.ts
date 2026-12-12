import { z } from "zod";
import { readResponse } from "./transport.ts";

const endpoint = "https://mcp.tavily.com/mcp/";
const protocolVersion = "2025-03-26";
const searchTool = "tavily_search";

const initSchema = z.object({ protocolVersion: z.enum([protocolVersion, "2025-06-18"]) });
const rpcSchema = z.object({ jsonrpc: z.literal("2.0"), id: z.number(), result: z.unknown().optional(), error: z.unknown().optional() });
const annotations = {
  title: z.string().optional(),
  description: z.string().optional(),
  default: z.unknown().optional(),
  examples: z.array(z.unknown()).optional(),
};
const concretePropertySchema = z.strictObject({
  ...annotations,
  type: z.enum(["string", "integer", "number", "array", "boolean"]),
  enum: z.array(z.unknown()).optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  minLength: z.number().int().nonnegative().optional(),
  maxLength: z.number().int().nonnegative().optional(),
  minItems: z.number().int().nonnegative().optional(),
  maxItems: z.number().int().nonnegative().optional(),
  items: z.strictObject({ ...annotations, type: z.literal("string") }).optional(),
});
const nullPropertySchema = z.strictObject({ ...annotations, type: z.literal("null") });
const propertySchema = z.union([
  concretePropertySchema,
  z.strictObject({
    ...annotations,
    anyOf: z.union([
      z.tuple([concretePropertySchema, nullPropertySchema]).transform(([concrete]) => concrete),
      z.tuple([nullPropertySchema, concretePropertySchema]).transform(([, concrete]) => concrete),
    ]),
  }).transform(({ anyOf }) => anyOf),
]);
const searchSchema = z.object({
  type: z.literal("object"),
  properties: z.object({
    query: propertySchema,
    search_depth: propertySchema,
    max_results: propertySchema,
    include_domains: propertySchema,
    include_raw_content: propertySchema.optional(),
  }),
  required: z.array(z.string()).optional(),
});
const toolsSchema = z.object({
  tools: z.array(z.object({ name: z.string(), inputSchema: z.unknown() })).max(100),
});
const contentSchema = z.object({
  isError: z.boolean().optional(),
  structuredContent: z.unknown().optional(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })).max(20),
});
const resultSchema = z.object({
  title: z.string().trim().min(1).max(500),
  url: z.string().trim().min(1).max(2048),
  content: z.string().trim().min(1),
});
const searchResultsSchema = z.object({ results: z.array(z.unknown()).max(100) });

export type SearchResult = z.infer<typeof resultSchema>;

function matchingRpc(value: unknown, id: number) {
  const parsed = rpcSchema.safeParse(value);
  if (!parsed.success || parsed.data.id !== id) return;
  if (parsed.data.error !== undefined || parsed.data.result === undefined) throw new Error("MCP request failed");
  return parsed.data;
}

function readRpc(response: Response, id: number) {
  if (!response.headers.get("content-type")?.toLowerCase().startsWith("text/event-stream")) {
    return readResponse(response, 256_000, (text, done) => done ? matchingRpc(JSON.parse(text), id) : undefined);
  }

  let readUntil = 0;
  return readResponse(response, 256_000, (text) => {
    const boundary = /(?:\r?\n){2}/g;
    boundary.lastIndex = readUntil;
    for (let match = boundary.exec(text); match; match = boundary.exec(text)) {
      const data = text.slice(readUntil, match.index).split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, "")).join("\n");
      readUntil = boundary.lastIndex;
      if (!data) continue;
      const rpc = matchingRpc(JSON.parse(data), id);
      if (rpc) return rpc;
    }
  });
}

function decodeSearchResults(result: unknown): SearchResult[] {
  const { isError, structuredContent, content } = contentSchema.parse(result);
  if (isError) throw new Error("Tavily search failed");
  const text = content.find((part) => part.type === "text")?.text?.trim();
  let entries: unknown[];
  if (structuredContent !== undefined || text?.startsWith("{")) {
    entries = searchResultsSchema.parse(structuredContent ?? JSON.parse(text!)).results;
  } else if (text?.match(/(?:^|\n)Detailed Results:(?:\r?\n|$)/)) {
    // Tavily also returns formatted text with a title, URL and verbatim content per result.
    const detailed = text.split(/(?:^|\n)Detailed Results:\r?\n?/)[1];
    const blocks = detailed.split(/\r?\n\r?\n(?=Title: )/).slice(0, 6);
    entries = blocks.filter((block) => block.trim()).map((block) => {
      const fields = /^Title: ([^\r\n]+)\r?\n(?:ID: [^\r\n]+\r?\n)?URL: ([^\r\n]+)\r?\nContent: ([\s\S]+)$/.exec(block.trim());
      if (!fields) throw new Error("Unexpected Tavily result");
      const [, title, url, excerpt] = fields;
      return { title, url, content: excerpt.split(/\r?\n(?:Raw Content:|Favicon:|\r?\nImages:)/, 1)[0] };
    });
  } else {
    throw new Error("Unexpected Tavily content");
  }
  return entries.slice(0, 5).flatMap((entry) => {
    const parsed = resultSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

type SearchOutcome =
  | { status: "ok"; results: SearchResult[] }
  | { status: "before-send" }
  | { status: "ambiguous" };

export async function searchTavily(query: string, apiKey: string, request: typeof fetch): Promise<SearchOutcome> {
  const signal = AbortSignal.timeout(14_000);
  const headers = new Headers({
    authorization: `Bearer ${apiKey}`,
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
  });
  let sentSearch = false;

  async function post(method: string, id?: number, params: object = {}) {
    const response = await request(endpoint, {
      method: "POST", headers: new Headers(headers), redirect: "error", signal,
      body: JSON.stringify({ jsonrpc: "2.0", method, id, params }),
    });
    if (!response.ok) throw new Error("MCP HTTP request failed");
    return response;
  }

  try {
    const initialized = await post("initialize", 1, {
      protocolVersion, capabilities: {}, clientInfo: { name: "TrialBridge", version: "1.0.0" },
    });
    const init = initSchema.parse((await readRpc(initialized, 1)).result);
    const sessionId = initialized.headers.get("mcp-session-id");
    if (sessionId !== null) {
      if (!/^[\x21-\x7E]{1,512}$/.test(sessionId)) throw new Error("Invalid MCP session");
      headers.set("mcp-session-id", sessionId);
    }
    headers.set("mcp-protocol-version", init.protocolVersion);
    const notified = await post("notifications/initialized");
    void notified.body?.cancel().catch(() => {});

    const { tools } = toolsSchema.parse((await readRpc(await post("tools/list", 2), 2)).result);
    const candidates = tools.filter((tool) => tool.name === searchTool);
    if (candidates.length !== 1) throw new Error("Missing or ambiguous Tavily search tool");
    const schema = searchSchema.parse(candidates[0].inputSchema);
    const { properties } = schema;
    const args = {
      query, search_depth: "basic", max_results: 5, include_domains: [],
      ...(properties.include_raw_content ? { include_raw_content: false } : {}),
    };
    if (
      properties.query.type !== "string" || query.length > Math.min(properties.query.maxLength ?? 400, 400) ||
      query.length < (properties.query.minLength ?? 0) ||
      (properties.query.enum && !properties.query.enum.includes(query)) ||
      properties.search_depth.type !== "string" ||
      args.search_depth.length < (properties.search_depth.minLength ?? 0) ||
      args.search_depth.length > (properties.search_depth.maxLength ?? Infinity) ||
      (properties.search_depth.enum && !properties.search_depth.enum.includes(args.search_depth)) ||
      !["integer", "number"].includes(properties.max_results.type) ||
      args.max_results < (properties.max_results.minimum ?? 1) ||
      args.max_results > (properties.max_results.maximum ?? 5) ||
      (properties.max_results.enum && !properties.max_results.enum.includes(args.max_results)) ||
      properties.include_domains.type !== "array" || properties.include_domains.items?.type !== "string" ||
      (properties.include_domains.minItems ?? 0) > 0 ||
      (properties.include_domains.enum && !properties.include_domains.enum.some((value) => Array.isArray(value) && value.length === 0)) ||
      (properties.include_raw_content && (properties.include_raw_content.type !== "boolean" ||
        (properties.include_raw_content.enum && !properties.include_raw_content.enum.includes(false)))) ||
      schema.required?.some((key) => !Object.hasOwn(args, key))
    ) throw new Error("Unsupported Tavily search schema");

    signal.throwIfAborted();
    sentSearch = true;
    const reply = await post("tools/call", 3, { name: searchTool, arguments: args });
    return { status: "ok", results: decodeSearchResults((await readRpc(reply, 3)).result) };
  } catch {
    return { status: sentSearch ? "ambiguous" : "before-send" };
  }
}
