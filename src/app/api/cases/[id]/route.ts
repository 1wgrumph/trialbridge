import { caseSchema } from "../../../../contracts/case.ts";
import { deleteSession, getSession, privateHeaders, sameOrigin, sessionCookie } from "../session.ts";

type CaseContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: CaseContext) {
  const session = getSession(request, (await params).id);
  if (!session) return new Response(null, { status: 404, headers: privateHeaders });
  return Response.json(caseSchema.parse(session.case), { headers: privateHeaders });
}

export async function DELETE(request: Request, { params }: CaseContext) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  if (!deleteSession(request, (await params).id)) return new Response(null, { status: 404, headers: privateHeaders });
  return new Response(null, { status: 204, headers: { ...privateHeaders, "Set-Cookie": sessionCookie(request, "", 0) } });
}
