import { createHash, randomUUID } from "node:crypto";
import { fixtureSite } from "../../fixtures/site.ts";
import { createSession, deleteSession, getSession, privateHeaders, sameOrigin, sessionCookie } from "../api/cases/session.ts";

function page(content: string): Response {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TrialBridge fixture</title><main><h1>TrialBridge fixture</h1>${content}</main></html>`, {
    headers: { ...privateHeaders, "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" },
  });
}

function digest(caseId: string, version: number) {
  return createHash("sha256").update(JSON.stringify([caseId, version, fixtureSite])).digest("hex");
}

export function GET(request: Request) {
  const session = getSession(request);
  if (!session) {
    return page('<form method="post"><button name="action" value="open">Open Austin sample</button></form>');
  }
  const review = new URL(request.url).searchParams.get("view") === "draft";
  const decision = session.fixtureReceipt
    ? `<p>Simulation receipt ${session.fixtureReceipt.id}</p>`
    : `<h2>Review simulated draft</h2><p>Draft to ${fixtureSite.recipient}</p>
       <p>Shares questions about screening, visits, secure intake and sponsor costs.</p>
       <p><strong>${fixtureSite.subject}</strong></p><p>${fixtureSite.body}</p>
       <form method="post">
         <input type="hidden" name="version" value="${session.case.version}">
         <input type="hidden" name="digest" value="${digest(session.case.caseId, session.case.version)}">
         <button name="action" value="approve">Approve simulated draft</button>
       </form>`;
  return page(`<p>Austin synthetic sample · Imaging date unknown</p>
    <h2>${fixtureSite.facility}</h2><p>${fixtureSite.locality} · Snapshot · Site status ${fixtureSite.status}</p>
    ${review || session.fixtureReceipt ? decision : '<a href="?view=draft">Review simulated draft</a>'}
    <form method="post"><button name="action" value="reset">Reset demo</button></form>`);
}

function redirect(cookie?: string): Response {
  const headers = new Headers({ ...privateHeaders, Location: "/fixture" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const form = await request.formData().catch(() => null);
  const action = form?.get("action");
  if (action === "open") {
    const session = createSession(request);
    return session ? redirect(session.cookie) : new Response(null, { status: 503 });
  }
  const session = getSession(request);
  if (!session) return new Response(null, { status: 404 });
  if (action === "reset") {
    deleteSession(request, session.case.caseId);
    return redirect(sessionCookie(request, "", 0));
  }
  if (action !== "approve" || !form) return new Response(null, { status: 422 });

  const version = Number(form.get("version"));
  const reviewedDigest = form.get("digest");
  if (session.fixtureReceipt?.digest === reviewedDigest && session.fixtureReceipt?.version === version) {
    return redirect();
  }
  if (version !== session.case.version || reviewedDigest !== digest(session.case.caseId, version) ||
      session.fixtureReceipt) {
    return new Response(null, { status: 409 });
  }
  session.fixtureReceipt = { digest: reviewedDigest, version, id: randomUUID() };
  session.case.version++;
  return redirect();
}
