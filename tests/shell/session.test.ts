// S1 shell: synthetic demo session create/get/ownership/reset at handler level (SEIT-C01, SEIT-C11).
// Contract: Next App Router handlers taking a standard Request; no next/headers, relative .ts imports.
import { test } from "node:test";
import assert from "node:assert/strict";

const DEMO_ROUTE = "../../src/app/api/cases/demo/route.ts";
const CASE_ROUTE = "../../src/app/api/cases/[id]/route.ts";
const BASE = "http://localhost/api/cases";

async function load(path: string): Promise<any> {
  try {
    return await import(path);
  } catch (err: any) {
    if (err?.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes(path.split("/").pop()!)) {
      assert.fail(`S1 not implemented: ${path} is missing`);
    }
    throw err;
  }
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

function sessionCookie(res: Response): string {
  const raw = res.headers.get("set-cookie");
  assert.ok(raw, "create must set a session cookie");
  return raw.split(";")[0];
}

async function createDemo(sampleId = "austin", cookie?: string) {
  const { POST } = await load(DEMO_ROUTE);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie) headers.cookie = cookie;
  return POST(new Request(`${BASE}/demo`, { method: "POST", headers, body: JSON.stringify({ sampleId }) })) as Promise<Response>;
}

async function openSession() {
  const res = await createDemo();
  assert.equal(res.status, 201);
  const body = await res.json();
  return { res, body, cookie: sessionCookie(res) };
}

async function getCase(id: string, cookie?: string): Promise<Response> {
  const { GET } = await load(CASE_ROUTE);
  return GET(new Request(`${BASE}/${id}`, { headers: cookie ? { cookie } : {} }), ctx(id));
}

async function resetCase(id: string, cookie?: string): Promise<Response> {
  const { DELETE } = await load(CASE_ROUTE);
  return DELETE(new Request(`${BASE}/${id}`, { method: "DELETE", headers: cookie ? { cookie } : {} }), ctx(id));
}

test("S1-SHELL-01 SEIT-C01 POST /api/cases/demo opens the Austin sample with no login", async () => {
  const { res, body, cookie } = await openSession();
  assert.equal(typeof body.caseId, "string");
  assert.ok(body.caseId.length >= 16, "caseId must be opaque, not sequential");
  assert.ok(Number.isInteger(body.version));
  const header = res.headers.get("set-cookie")!;
  assert.match(header, /HttpOnly/i);
  assert.ok(!cookie.includes(body.caseId), "session token must not be the caseId");
});

test("S1-SHELL-02 SEIT-C11 two sessions get distinct opaque case and session ids", async () => {
  const a = await openSession();
  const b = await openSession();
  assert.notEqual(a.body.caseId, b.body.caseId);
  assert.notEqual(a.cookie, b.cookie);
});

test("S1-SHELL-03 SEIT-C01 GET returns the owned case with imaging date stored as unknown", async () => {
  const { body, cookie } = await openSession();
  const res = await getCase(body.caseId, cookie);
  assert.equal(res.status, 200);
  const got = await res.json();
  assert.equal(got.caseId, body.caseId);
  assert.equal(got.version, body.version);
  const imaging = got.profile?.imagingDate;
  assert.notEqual(imaging, undefined, "imaging date must be present as an explicit unknown");
  assert.notEqual(imaging, null);
  assert.notEqual(imaging, "");
  assert.equal(imaging.status, "unknown");
  assert.equal(imaging.value, undefined, "unknown imaging date must not carry a default value");
});

test("S1-SHELL-04 SEIT-C11 another session reading or resetting A's case gets not-found", async () => {
  const a = await openSession();
  const b = await openSession();
  assert.equal((await getCase(a.body.caseId, b.cookie)).status, 404);
  assert.equal((await resetCase(a.body.caseId, b.cookie)).status, 404);
  assert.equal((await getCase(a.body.caseId, a.cookie)).status, 200, "B's reset attempt must not touch A");
});

test("S1-SHELL-05 SEIT-C11 a request with no or forged session cookie cannot read a case", async () => {
  const a = await openSession();
  assert.ok([401, 404].includes((await getCase(a.body.caseId)).status));
  assert.ok([401, 404].includes((await getCase(a.body.caseId, `${a.cookie.split("=")[0]}=forged-token`)).status));
});

test("S1-SHELL-06 SEIT-C01 reset makes the prior case not-found and is not replayable", async () => {
  const { body, cookie } = await openSession();
  const del = await resetCase(body.caseId, cookie);
  assert.ok([200, 204].includes(del.status), `reset status ${del.status}`);
  assert.equal((await getCase(body.caseId, cookie)).status, 404);
  assert.equal((await resetCase(body.caseId, cookie)).status, 404);
});

test("S1-SHELL-07 SEIT-C01 after reset a new sample opens a fresh case id", async () => {
  const first = await openSession();
  await resetCase(first.body.caseId, first.cookie);
  const res = await createDemo("austin", first.cookie);
  assert.equal(res.status, 201);
  const next = await res.json();
  assert.notEqual(next.caseId, first.body.caseId);
  assert.equal((await getCase(first.body.caseId, first.cookie)).status, 404);
});

test("S1-SHELL-08 unknown sample id is rejected with 422", async () => {
  const res = await createDemo("not-a-sample");
  assert.equal(res.status, 422);
});
