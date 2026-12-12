import { randomUUID } from "node:crypto";
import { caseSchema, type DemoCase } from "../../../contracts/case.ts";
import type { Workflow } from "./workflow.ts";
import { austinProfile } from "../../../fixtures/austin.ts";

const cookieName = "trialbridge_session";
const ttlSeconds = 30 * 60;
const maxSessions = 256;
export const privateHeaders = { "Cache-Control": "no-store" };

interface Session {
  case: DemoCase;
  expiresAt: number;
  workflow?: Workflow;
  release?: () => void;
  fixtureReceipt?: { digest: string; version: number; id: string };
}

const globalStore = globalThis as typeof globalThis & { trialBridgeSessions?: Map<string, Session> };
globalStore.trialBridgeSessions ??= new Map<string, Session>();
const sessions = globalStore.trialBridgeSessions;

function releaseSession(token: string) {
  const session = sessions.get(token);
  sessions.delete(token);
  session?.release?.();
  return Boolean(session);
}

function tokenFrom(request: Request): string | undefined {
  return request.headers.get("cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
}

export function sessionCookie(request: Request, token: string, maxAge = ttlSeconds): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${cookieName}=${token}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Strict${secure}`;
}

export function createSession(request: Request) {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt <= now) releaseSession(token);
  }
  const oldToken = tokenFrom(request);
  if (oldToken) releaseSession(oldToken);
  if (sessions.size >= maxSessions) return undefined;

  const token = randomUUID();
  const demoCase = caseSchema.parse({
    caseId: randomUUID(), version: 1, synthetic: true, profileVersion: 1, profile: austinProfile,
    selectedSiteId: null, scenarioId: null, permissions: { localSimulation: true },
  });
  sessions.set(token, { case: demoCase, expiresAt: now + ttlSeconds * 1000 });
  return { demoCase, cookie: sessionCookie(request, token) };
}

export function getSession(request: Request, caseId?: string): Session | undefined {
  const token = tokenFrom(request);
  const session = token ? sessions.get(token) : undefined;
  if (!session) return undefined;
  if (session.expiresAt <= Date.now()) {
    if (token) releaseSession(token);
    return undefined;
  }
  return caseId === undefined || caseId === session.case.caseId ? session : undefined;
}

export function deleteSession(request: Request, caseId: string): boolean {
  const token = tokenFrom(request);
  return Boolean(token && getSession(request, caseId) && releaseSession(token));
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  return request.headers.get("sec-fetch-site") !== "cross-site" &&
    (origin === null || origin === `${url.protocol}//${host}`);
}
