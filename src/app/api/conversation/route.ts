import { blocked, inputSchema, interpret } from "../../../navigator/skills/conversation/interpret.ts";
import { readInput, caseResponse } from "../cases/responses.ts";
import { privateHeaders, sameOrigin } from "../cases/session.ts";

let windowStart = 0;
let calls = 0;

export async function POST(request:Request) {
  if (!sameOrigin(request) || !request.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null,{status:403,headers:privateHeaders});
  }
  return caseResponse(async () => {
    const input = inputSchema.parse(await readInput(request));
    if (blocked(input.message)) return {mode:"blocked"};
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key || process.env.TRIALBRIDGE_LIVE !== "1") return {mode:"local"};
    const now = Date.now();
    if (now-windowStart >= 60000) {
      calls=0;
      windowStart=now;
    }
    if (calls >= 20) return {mode:"local"};
    calls++;
    return interpret(input,(url, options) => fetch(url,{
      ...options, signal:AbortSignal.any([request.signal,AbortSignal.timeout(9500)]),
    }),key);
  });
}
