import { discussionQuestion } from "../navigator/skills/patient-onboarding/discussion.ts";
import { createHash, randomUUID } from "node:crypto";
import { stayNights, type Stay } from "../app/api/assistance/index.ts";
import {
  decisionRequestSchema, proposalRequestSchema,
  type ActionKind, type ActionState, type DecisionReceipt, type DecisionRequest,
  type Proposal, type ProposalRequest, type Timeline, type TimelineEvent,
} from "../contracts/actions.ts";
import type { SyntheticProfile } from "../contracts/case.ts";
import { centsSchema, idSchema, utcSchema } from "../contracts/common.ts";
import { studySchema, type Site } from "../contracts/research.ts";

export { benefitSummary } from "./benefits.ts";

export interface ActionContext {
  /** Authenticated session, obtained by the server controller. */
  session: string;
  /** Supply the owned case ID if the session can hold more than one case. */
  caseId?: string;
  caseVersion: number;
  scenarioVersion: number;
  now: string;
  profile: SyntheticProfile;
  /** Current public site and sourced stay, resolved by the server. */
  site?: Site;
  studyTitle?: string;
  stay?: Stay;
}

type OutboxEntry = {
  proposalId: string;
  kind: ActionKind;
  recipient: string;
  sink: "local";
  payload: Proposal["payload"];
  fields: string[];
  externalReference: string;
};

type ProposalRecord = {
  caseId: string | undefined;
  proposal: Proposal;
  boundSiteId?: string;
  boundStay?: StayBinding;
  replyQuestion?: string;
};

type DecisionRecord = {
  receipt: DecisionReceipt;
  reference: string | null;
};

type SessionActions = {
  proposals: Map<string, ProposalRecord>;
  decisions: Map<string, DecisionRecord>;
  events: TimelineEvent[];
};

export interface ActionStore {
  readonly outbox: readonly OutboxEntry[];
}

type StoreData = {
  sessions: Map<string, SessionActions>;
  effects: Map<string, OutboxEntry>;
  timeouts: number;
};

const stores = new WeakMap<ActionStore, StoreData>();
const reviewWindowMs = 15 * 60 * 1000;

const drafts = {
  coordinator: {
    subject: "Screening and visit questions",
    body: "Is your site screening for this study? What is the secure intake process, how often are visits, and which research costs does the sponsor pay?",
    reply: "The trial team asks you to confirm screening availability before sharing records.",
    followUp: "Confirm screening availability and the secure intake process.",
  },
  oncologist: {
    subject: "Trial discussion request",
    body: "Could we review this study together and discuss whether a referral or records are needed?",
    reply: "The care team suggests reviewing referral and record requirements together.",
    followUp: "Ask the care team which records or referrals it needs and how to share them securely.",
  },
  payer: {
    subject: "Benefit and authorization questions",
    body: "Is the facility in network? Which routine services need prior authorization, and can you provide a written reference?",
    reply: "The payer asks for the specific services before providing a written response.",
    followUp: "Request a service-specific response with a date and reference.",
  },
  reservation: {
    subject: "Simulated lodging request",
    body: "Can the local simulator record a lodging request so we can review dates, cost and cancellation terms?",
    reply: "The lodging simulator has a request pending review.",
    followUp: "Review dates, cost and cancellation terms before making travel plans.",
  },
} satisfies Record<ActionKind, { subject: string; body: string; reply: string; followUp: string }>;

export class ProposalError extends Error {
  readonly status: 409 | 422;

  constructor(status: 409 | 422, message: string) {
    super(message);
    this.name = "ProposalError";
    this.status = status;
  }
}

export function createActionStore({ faults = [] }: { faults?: readonly "timeout"[] } = {}): ActionStore {
  const data: StoreData = { sessions: new Map(), effects: new Map(), timeouts: faults.length };
  const store = Object.freeze({
    get outbox(): readonly OutboxEntry[] {
      return Array.from(data.effects.values(), (entry) => structuredClone(entry));
    },
  });
  stores.set(store, data);
  return store;
}

function recordEvent(session: SessionActions, ctx: ActionContext, id: string, kind: string, reason: string) {
  session.events.push({ id: randomUUID(), at: ctx.now, proposalId: id, kind, reason });
}

function setState(session: SessionActions, ctx: ActionContext, proposal: Proposal, state: ActionState, reason: string) {
  proposal.state = state;
  recordEvent(session, ctx, proposal.id, state, reason);
}

function ownedProposal(session: SessionActions | undefined, ctx: ActionContext, id: string) {
  const record = session?.proposals.get(id);
  return record?.caseId === ctx.caseId ? record : undefined;
}

function versionsMatch(ctx: ActionContext, request: ProposalRequest) {
  return request.caseVersion === ctx.caseVersion && request.scenarioVersion === ctx.scenarioVersion;
}

function expired(ctx: ActionContext, proposal: Proposal) {
  return Date.parse(ctx.now) >= Date.parse(proposal.expiresAt);
}

function validContext(ctx: ActionContext) {
  return ctx.profile?.synthetic === true && idSchema.safeParse(ctx.session).success &&
    (ctx.caseId === undefined || idSchema.safeParse(ctx.caseId).success) && utcSchema.safeParse(ctx.now).success;
}

type PreviewDetails = Pick<Proposal, "payload" | "disclosures" | "costCents" | "conditions">;

function draftPreview(kind: ActionKind, ctx: ActionContext): PreviewDetails | null {
  const draft = drafts[kind];
  const disclosure = "Fictional patient example.";
  const preview: PreviewDetails = {
    payload: { subject: draft.subject, body: `${disclosure} ${draft.body}` },
    disclosures: ["synthetic"],
    costCents: null,
    conditions: [kind === "oncologist" ? "Copy only. No message is sent." : "Local simulation only.", "No attachments."],
  };
  const { site, stay } = ctx;
  if (site && (kind === "coordinator" || kind === "oncologist")) {
    const nctId = studySchema.shape.nctId.safeParse(site.nctId);
    if (!nctId.success) return null;
    const question = kind === "coordinator"
      ? `Is ${site.facility} screening for ${nctId.data}? What is the secure intake process, how often are visits, and which research costs does the sponsor pay?`
      : `Could we review ${nctId.data} at ${site.facility} together?

${discussionQuestion(ctx.profile, ctx.studyTitle)} Would I need a referral?

Study: https://clinicaltrials.gov/study/${nctId.data}`;
    preview.payload.body = `${disclosure}\n\n${question}`;
    if (kind === "oncologist" && ctx.profile.stage) preview.disclosures.push("condition", "stage");
    preview.disclosures.push("public trial site", "public registry study ID");
  }
  if (kind !== "reservation" || !stay) return preview;

  const { option, checkIn, checkOut } = stay;
  const nights = stayNights(stay);
  if (!site || stay.caseId !== ctx.caseId || stay.caseVersion !== ctx.caseVersion ||
      stay.scenarioVersion !== ctx.scenarioVersion || stay.siteId !== site.id || option.siteId !== site.id ||
      option.id !== stay.optionId || option.category !== "lodging" || !option.evidenceIds.length || nights === null) {
    return null;
  }

  const price = option.priceCents === null ? null : centsSchema.safeParse(option.priceCents * nights);
  preview.costCents = price?.success ? price.data : null;
  preview.payload.body = [
    disclosure,
    `Simulate a lodging request for ${option.title} at the ${site.facility} destination.`,
    `Check-in: ${checkIn}. Checkout: ${checkOut}.`,
    `Nightly price: ${option.priceCents === null ? "unknown" : `USD ${(option.priceCents / 100).toFixed(2)}`}.`,
    `Estimated lodging total: ${preview.costCents === null ? "unknown" : `USD ${(preview.costCents / 100).toFixed(2)}`}.`,
    `Cancellation: ${option.cancellationTerms ?? "unknown"}`,
    `Availability for selected dates: unknown. Source availability note: ${option.availability ?? "unknown"}`,
    `Accessibility: ${option.accessibility ?? "unknown"}`,
    `Transit to site: ${option.travelMinutes === null ? "unknown" : `${option.travelMinutes} minutes`}.`,
    `Caregiver stay: ${option.caregiver === null ? "unknown" : option.caregiver ? "allowed" : "unavailable"}.`,
    `Source: ${option.source.url} (${option.source.mode}, retrieved ${option.source.retrievedAt}).`,
  ].join("\n");
  preview.disclosures.push("public trial site", "selected lodging and dates", "sourced lodging terms and evidence");
  preview.conditions.push("Price and terms come from the cited source. Confirm current terms and availability before travel.");
  return preview;
}

type StayBinding = { optionId: string; evidenceIds: string[] };

function stayBinding(kind: ActionKind, stay?: Stay): StayBinding | undefined {
  if (kind === "reservation" && stay) {
    return { optionId: stay.optionId, evidenceIds: [...stay.option.evidenceIds] };
  }
}

function reviewedContextMatches(record: ProposalRecord, ctx: ActionContext) {
  if (record.boundSiteId === undefined) return true;
  if (record.boundSiteId !== ctx.site?.id) return false;
  const { kind, payload, disclosures, costCents, conditions } = record.proposal;
  if (JSON.stringify(record.boundStay) !== JSON.stringify(stayBinding(kind, ctx.stay))) return false;
  return JSON.stringify(draftPreview(kind, ctx)) === JSON.stringify({ payload, disclosures, costCents, conditions });
}

export function createProposal(store: ActionStore, ctx: ActionContext, request: ProposalRequest): Proposal {
  const parsed = proposalRequestSchema.safeParse(request);
  if (!validContext(ctx) || !parsed.success || !parsed.data.recipient.trim()) {
    throw new ProposalError(422, "Invalid simulated proposal request.");
  }
  if (!versionsMatch(ctx, parsed.data)) {
    throw new ProposalError(409, "Review the current case and scenario versions.");
  }
  const { kind } = parsed.data;
  const details = draftPreview(kind, ctx);
  if (!details) throw new ProposalError(422, "Choose a sourced stay for the current destination and dates.");
  const boundSiteId = kind === "coordinator" || kind === "oncologist" || (kind === "reservation" && ctx.stay)
    ? ctx.site?.id : undefined;

  const sessions = stores.get(store)!.sessions;
  let session = sessions.get(ctx.session);
  if (!session) {
    session = { proposals: new Map(), decisions: new Map(), events: [] };
    sessions.set(ctx.session, session);
  }

  const preview = {
    ...parsed.data,
    id: randomUUID(),
    disclosures: details.disclosures,
    payload: details.payload,
    costCents: details.costCents,
    conditions: details.conditions,
    expiresAt: new Date(Date.parse(ctx.now) + reviewWindowMs).toISOString(),
    mode: "simulated",
  } as const satisfies Omit<Proposal, "digest" | "state">;

  const boundStay = stayBinding(kind, ctx.stay);
  const digest = createHash("sha256")
    .update(JSON.stringify([ctx.session, ctx.caseId ?? null, preview, ...(boundSiteId ? [boundSiteId] : []),
      ...(boundStay ? [boundStay] : [])]))
    .digest("hex");
  const proposal: Proposal = { ...preview, digest, state: "review" };
  session.proposals.set(proposal.id, { caseId: ctx.caseId, proposal, boundSiteId, boundStay });
  recordEvent(session, ctx, proposal.id, "review", kind === "oncologist" ?
    "Copyable doctor draft is ready." : "Simulated proposal ready for review.");
  return structuredClone(proposal);
}

type DecisionResult =
  | { status: 200; receipt: DecisionReceipt }
  | { status: 404 | 409 | 410 | 422; receipt?: never };

export function decide(store: ActionStore, ctx: ActionContext, id: string, request: DecisionRequest): DecisionResult {
  const data = stores.get(store)!;
  const session = data.sessions.get(ctx.session);
  const record = ownedProposal(session, ctx, id);
  if (!session || !record) return { status: 404 };

  const parsed = decisionRequestSchema.safeParse(request);
  if (!validContext(ctx) || !parsed.success) return { status: 422 };
  const decision = parsed.data;
  const { proposal } = record;
  const prior = session.decisions.get(decision.idempotencyKey);

  if (prior) {
    const receipt = prior.receipt;
    if (receipt.proposalId !== id || receipt.decision !== decision.decision ||
        receipt.expectedVersion !== decision.expectedVersion || receipt.digest !== decision.digest) {
      return { status: 409 };
    }
    if (receipt.state === "uncertain" && prior.reference && data.effects.has(prior.reference)) {
      prior.receipt = { ...receipt, state: "confirmed", externalReference: prior.reference };
      setState(session, ctx, proposal, "confirmed", "Simulated action reconciled by reference.");
    }
    return { status: 200, receipt: { ...prior.receipt } };
  }

  if (proposal.state !== "review") return { status: 409 };
  if (!versionsMatch(ctx, proposal)) {
    setState(session, ctx, proposal, "stale", "Case or scenario changed. Review a new proposal.");
    return { status: 409 };
  }
  if (!reviewedContextMatches(record, ctx)) {
    setState(session, ctx, proposal, "stale", "Destination or lodging details changed. Review a new proposal.");
    return { status: 409 };
  }
  if (expired(ctx, proposal)) {
    setState(session, ctx, proposal, "stale", "Review expired. Review a new proposal.");
    return { status: 410 };
  }
  if (decision.expectedVersion !== proposal.caseVersion || decision.digest !== proposal.digest) return { status: 409 };

  const approved = decision.decision === "approve";
  if (approved && proposal.kind === "oncologist") return { status: 409 };
  const receipt: DecisionReceipt = {
    ...decision, id: randomUUID(), proposalId: id, actor: "session", at: ctx.now,
    mode: "simulated", state: approved ? "approved" : "declined", externalReference: null,
  };
  const saved: DecisionRecord = { receipt, reference: approved ? `sim-${id}` : null };
  session.decisions.set(decision.idempotencyKey, saved);
  if (!saved.reference) {
    setState(session, ctx, proposal, "declined", "Session declined the simulated action.");
    return { status: 200, receipt: { ...receipt } };
  }

  setState(session, ctx, proposal, "approved", "Session approved the exact simulated preview.");
  setState(session, ctx, proposal, "executing", "Processing in the local simulator.");
  const { kind, recipient, payload, disclosures } = proposal;
  data.effects.set(saved.reference, {
    proposalId: id, kind, recipient, sink: "local", payload, fields: disclosures, externalReference: saved.reference,
  });

  // The fixture can drop the acknowledgment after the local effect has been recorded.
  if (data.timeouts > 0) {
    data.timeouts--;
    saved.receipt = { ...receipt, state: "uncertain" };
    setState(session, ctx, proposal, "uncertain", "Simulation acknowledgment missing. Reconcile before retry.");
  } else {
    saved.receipt = { ...receipt, state: "confirmed", externalReference: saved.reference };
    setState(session, ctx, proposal, "confirmed", "Local simulation recorded.");
  }
  return { status: 200, receipt: { ...saved.receipt } };
}

function visibleState(record: ProposalRecord, ctx: ActionContext): ActionState {
  const { proposal } = record;
  if (proposal.state === "review" &&
      (!versionsMatch(ctx, proposal) || expired(ctx, proposal) || !reviewedContextMatches(record, ctx))) return "stale";
  return proposal.state;
}

export function getProposal(store: ActionStore, ctx: ActionContext, id: string): Proposal | undefined {
  const session = stores.get(store)!.sessions.get(ctx.session);
  const record = ownedProposal(session, ctx, id);
  if (!record) return undefined;
  return structuredClone({ ...record.proposal, state: visibleState(record, ctx) });
}

export function getTimeline(store: ActionStore, ctx: ActionContext): Timeline {
  const session = stores.get(store)!.sessions.get(ctx.session);
  const events: TimelineEvent[] = [];
  const unresolved: string[] = [];
  if (!session) return { events, unresolved, nextCursor: null };

  for (const record of session.proposals.values()) {
    if (record.caseId !== ctx.caseId) continue;
    const { proposal, replyQuestion } = record;
    const state = visibleState(record, ctx);
    if (state === "review") unresolved.push(`${proposal.id}: Review the simulated proposal.`);
    if (state === "uncertain") unresolved.push(`${proposal.id}: Reconcile the existing receipt.`);
    if (replyQuestion) unresolved.push(`${proposal.id}: ${replyQuestion}`);
  }
  for (const event of session.events) {
    if (event.proposalId && ownedProposal(session, ctx, event.proposalId)) events.push({ ...event });
  }
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { events, unresolved, nextCursor: null };
}

export function appendEvent(
  store: ActionStore,
  ctx: ActionContext,
  event: { kind: "reply"; proposalId: string; body: string },
): Timeline {
  const session = stores.get(store)!.sessions.get(ctx.session);
  const record = ownedProposal(session, ctx, event.proposalId);
  if (session && record && !record.replyQuestion && record.proposal.kind !== "oncologist" && validContext(ctx) &&
      event.kind === "reply" && typeof event.body === "string" && event.body.trim()) {
    // Keep scripted content only. Reply text cannot select or execute a decision.
    const { reply, followUp } = drafts[record.proposal.kind];
    record.replyQuestion = followUp;
    recordEvent(session, ctx, event.proposalId, "reply", `Simulated reply: ${reply}`);
    recordEvent(session, ctx, event.proposalId, "task", followUp);
  }
  return getTimeline(store, ctx);
}

export function resetSession(store: ActionStore, session: string): void {
  const data = stores.get(store)!;
  const prior = data.sessions.get(session);
  if (!prior) return;
  for (const { reference } of prior.decisions.values()) {
    const effect = reference ? data.effects.get(reference) : undefined;
    if (!effect) continue;
    // Keep the simulator count while clearing the session's preview and destination.
    effect.recipient = "";
    effect.payload = { subject: "", body: "" };
    effect.fields = [];
  }
  data.sessions.delete(session);
}
