import { caseVersionSchema, demoRequestSchema } from "../../../../contracts/case.ts";
import { createSession, privateHeaders, sameOrigin } from "../session.ts";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const input = demoRequestSchema.safeParse(await request.json().catch(() => undefined));
  if (!input.success) return Response.json({ error: "unknown_sample" }, { status: 422, headers: privateHeaders });
  const session = createSession(request);
  if (!session) return new Response(null, { status: 503, headers: privateHeaders });
  return Response.json(caseVersionSchema.parse(session.demoCase), {
    status: 201, headers: { ...privateHeaders, "Set-Cookie": session.cookie },
  });
}
