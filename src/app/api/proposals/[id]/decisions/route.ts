import { getSession, privateHeaders, sameOrigin } from "../../../cases/session.ts";
import { decideProposal } from "../../../cases/workflow.ts";
import { caseResponse, readInput } from "../../../cases/responses.ts";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return new Response(null, { status: 403, headers: privateHeaders });
  const { id } = await params;
  const session = getSession(request);
  if (!session) return new Response(null, { status: 404, headers: privateHeaders });
  return caseResponse(async () => {
    const input = await readInput(request);
    if (getSession(request) !== session) return new Response(null, { status: 404, headers: privateHeaders });
    const result = decideProposal(session, id, input);
    return result.status === 200 ? result.receipt : new Response(null, { status: result.status, headers: privateHeaders });
  });
}
