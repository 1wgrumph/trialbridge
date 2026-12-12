import { ZodError } from "zod";
import { privateHeaders } from "./session.ts";

export async function readInput(request: Request) {
  const body = request.body?.getReader();
  if (!body) throw Object.assign(new Error("Missing JSON body"), { status: 422 });
  let bytes = 0;
  const decoder = new TextDecoder();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await body.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 32_768) {
        await body.cancel();
        throw Object.assign(new Error("Request exceeds limit"), { status: 413 });
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally {
    body.releaseLock();
  }
}

export async function caseResponse(operation: () => unknown) {
  try {
    const result = await operation();
    return result instanceof Response ? result : Response.json(result, { headers: privateHeaders });
  } catch (error) {
    const status = error instanceof SyntaxError || error instanceof ZodError ? 422 :
      error instanceof Error && "status" in error && typeof error.status === "number" ? error.status : 503;
    return Response.json({ error: "case_operation_failed" }, { status, headers: privateHeaders });
  }
}
