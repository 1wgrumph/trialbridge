import { getSession, privateHeaders, sameOrigin } from "../../session.ts";
import { decideCaseProposal, mutateWorkflow, readWorkflow } from "../../workflow.ts";
import { caseResponse, readInput } from "../../responses.ts";

type Context = { params: Promise<{ id: string; operation: string }> };

export async function GET(request: Request, { params }: Context) {
  const { id, operation } = await params;
  const session = getSession(request, id);
  if (!session) return new Response(null, { status: 404, headers: privateHeaders });
  return caseResponse(() => readWorkflow(session, operation));
}

export async function POST(request: Request, { params }: Context) {
  if (!sameOrigin(request)) return new Response(null, { status: 403, headers: privateHeaders });
  const { id, operation } = await params;
  const session = getSession(request, id);
  if (!session) return new Response(null, { status: 404, headers: privateHeaders });
  return caseResponse(async () => {
    const input = await readInput(request);
    const stillOwned = () => getSession(request, id) === session;
    if (!stillOwned()) return new Response(null, { status: 404, headers: privateHeaders });
    if (operation !== "decision") {
      const result = await mutateWorkflow(session, operation, input, stillOwned);
      return stillOwned() ? result : new Response(null, { status: 404, headers: privateHeaders });
    }
    const decision = decideCaseProposal(session, input);
    return decision.status === 200 ? decision.receipt : new Response(null, { status: decision.status, headers: privateHeaders });
  });
}
