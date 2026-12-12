import { createHash } from "node:crypto";
import { z } from "zod";
import { digestSchema } from "../../../contracts/actions.ts";
import { idSchema, versionSchema } from "../../../contracts/common.ts";
import type { ClaudeContext } from "../../../reasoning/messages.ts";
import { getSession, privateHeaders, sameOrigin } from "../cases/session.ts";
import {
  type Criterion,
  criterionSchema,
  readBoundedJson,
  reviewEvidence,
  type ReviewResult,
  type ReviewWorker,
  sourceOnly,
  workerSchema,
} from "./provider.ts";

type Session = NonNullable<ReturnType<typeof getSession>>;
const bindingSchema = z.object({ proposalId: idSchema, digest: digestSchema, siteId: idSchema });
const requestSchema = bindingSchema.extend({ caseId: idSchema }).strict();
const versionsSchema = bindingSchema.extend({ profileVersion: versionSchema, evidenceVersion: versionSchema });
const criteriaSchema = z.array(criterionSchema).max(12);
const workersSchema = z.array(workerSchema).max(3);

export type { ReviewResult, ReviewWorker } from "./provider.ts";

export type ReviewContext = z.infer<typeof versionsSchema> & {
  criteria: readonly Readonly<Criterion>[];
  workers?: readonly ReviewWorker[];
};

type Source = ReviewContext | ((proposalId: string) => ReviewContext | undefined) | undefined;
type Active = z.infer<typeof versionsSchema> & {
  key: string;
  signature: string;
  criteria: Criterion[];
  workers: ReviewWorker[];
};

type Reviews = {
  source: Source;
  active: Map<string, Active>;
  cache: Map<string, { signature: string; result: Promise<ReviewResult> }>;
};

const processState = globalThis as typeof globalThis & { trialBridgeReviewBindings?: WeakMap<Session, Reviews> };
processState.trialBridgeReviewBindings ??= new WeakMap<Session, Reviews>();
const sessions = processState.trialBridgeReviewBindings;

export function bindReviewContext(session: Session, source: Source): void {
  const state = sessions.get(session);
  if (!state) {
    sessions.set(session, { source, active: new Map(), cache: new Map() });
    return;
  }
  state.source = source;
  for (const proposalId of state.active.keys()) current(session, state, proposalId);
}

function current(session: Session, state: Reviews, proposalId: string): Active | undefined {
  const source = state.source;
  let context: ReviewContext | undefined;
  try {
    context = typeof source === "function" ? source(proposalId) : source;
  } catch {
    state.active.delete(proposalId);
    return;
  }
  const binding = versionsSchema.safeParse(context);
  const demo = session.case;
  if (!context || !binding.success || !demo.synthetic || !demo.profile.synthetic ||
      binding.data.proposalId !== proposalId || binding.data.profileVersion !== demo.profileVersion ||
      ((typeof source === "function" || demo.selectedSiteId !== null) && binding.data.siteId !== demo.selectedSiteId)) {
    state.active.delete(proposalId);
    return;
  }

  const criteria = criteriaSchema.safeParse(context.criteria).data ?? [];
  const parsedWorkers = workersSchema.safeParse(context.workers).data ?? [];
  const workers = parsedWorkers.filter((worker) =>
    parsedWorkers.filter(({ role }) => role === worker.role).length === 1 &&
    (!worker.output || worker.evidenceIds.includes(worker.output.evidenceId)),
  );
  const key = JSON.stringify(binding.data);
  const signature = createHash("sha256").update(JSON.stringify([key, criteria, workers])).digest("hex");
  const previous = state.active.get(proposalId);
  if (previous?.signature === signature) return previous;
  const active = { ...binding.data, key, signature, criteria, workers };
  state.active.set(proposalId, active);
  return active;
}

function reject(status: number, error: string) {
  return Response.json({ error }, { status, headers: privateHeaders });
}

export function createReviewHandler(deps: ClaudeContext) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return reject(405, "Review requires POST");
    if (!sameOrigin(request)) return reject(403, "Request origin refused");
    const input = requestSchema.safeParse(await readBoundedJson(request.body, 4_096));
    if (!input.success) return reject(400, "Invalid review request");
    const { caseId, proposalId, digest, siteId } = input.data;
    const session = getSession(request, caseId);
    if (!session) return reject(404, "Case not found");
    const state = sessions.get(session);
    const active = state && current(session, state, proposalId);
    if (!state || !active || active.siteId !== siteId || active.digest !== digest) {
      return reject(409, "Review context is stale");
    }

    const fallback = sourceOnly(digest, active.criteria);
    const stillCurrent = () => getSession(request, caseId) === session && current(session, state, proposalId) === active;
    let entry = state.cache.get(active.key);
    if (!entry && state.cache.size < 256) {
      const result = Promise.resolve().then(async () => {
        if (!stillCurrent()) return fallback;
        const reviewed = await reviewEvidence(deps, session.case.profile, digest, active.criteria, active.workers);
        return stillCurrent() && reviewed ? reviewed : fallback;
      });
      entry = { signature: active.signature, result };
      state.cache.set(active.key, entry);
    }

    const review = entry?.signature === active.signature ? await entry.result : fallback;
    if (!stillCurrent()) return reject(409, "Review context is stale");
    return Response.json(review, { headers: privateHeaders });
  };
}

export function POST(request: Request): Promise<Response> {
  return createReviewHandler({
    fetch,
    apiKey: process.env.TRIALBRIDGE_LIVE === "1" ? process.env.ANTHROPIC_API_KEY : undefined,
    budget: { claudeCalls: 1 },
  })(request);
}
