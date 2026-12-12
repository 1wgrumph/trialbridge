// S2 registry discovery (TB-02, DES-RESEARCH, SEIT-C02, SEIT-C11). Network is a fixture double at fetch.
// Contract: discover(input: DiscoveryRequest, { fetch, now: () => Date, origin: { city, state } }) -> DiscoveryResult.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AUSTIN, BOSTON, C02_NCT, HOUSTON, NOW, RESEARCH, c02Payload, load, origin, registryFetch, study,
} from "./doubles.ts";

const TNBC = "Triple Negative Breast Cancer";
const opts = (fetch: any) => ({ fetch, now: () => NOW, origin });

async function run(region: string, payload: unknown = c02Payload(), extra: Record<string, unknown> = {}) {
  const { discover } = await load(RESEARCH);
  const reg = registryFetch(() => payload);
  const result = await discover({ condition: TNBC, region, ...extra }, opts(reg.fetch));
  return { result, calls: reg.calls };
}

async function contracts() {
  return import("../../src/contracts/research.ts");
}

const cities = (r: any) => r.sites.map((s: any) => s.city).sort();

test("S2-DISC-01 SEIT-C02 texas returns Austin+Houston, us adds Boston, one study each", async () => {
  const tx = await run("texas");
  const us = await run("us");
  for (const { result } of [tx, us]) {
    assert.equal(result.status, "ok");
    assert.equal(result.mode, "live");
    assert.equal(result.studies.length, 1);
    assert.equal(result.studies[0].nctId, C02_NCT);
    assert.equal(typeof result.partial, "boolean");
    (await contracts()).discoveryResultSchema.parse(result);
  }
  assert.deepEqual(cities(tx.result), ["Austin", "Houston"]);
  assert.deepEqual(cities(us.result), ["Austin", "Boston", "Houston"]);
});

test("S2-DISC-02 SEIT-C02 local status is per site and never inherited from a recruiting study", async () => {
  const { result } = await run("us");
  const by = Object.fromEntries(result.sites.map((s: any) => [s.city, s]));
  assert.equal(by.Houston.localStatus, null, "missing local status must stay unknown, not RECRUITING");
  assert.equal(by.Austin.localStatus, "RECRUITING");
  assert.equal(by.Boston.localStatus, "NOT_YET_RECRUITING");
  // Central contacts stay on the study; a site without local contacts keeps none.
  assert.deepEqual(by.Houston.contacts, []);
  assert.equal(result.studies[0].centralContacts[0].name, "Central Desk");
  assert.equal(by.Austin.contacts[0].name, "Site Coordinator A");
  assert.deepEqual(by.Austin.coordinates, { latitude: 30.27, longitude: -97.74 });
  assert.equal(by.Houston.coordinates, null);
});

test("S2-DISC-03 SEIT-C02 every site and study cites dated registry evidence from this run", async () => {
  const { result } = await run("us");
  const ev = new Map(result.evidence.map((e: any) => [e.id, e]));
  for (const item of [...result.sites, ...result.studies]) {
    assert.ok(item.evidenceIds.length > 0, `${item.id ?? item.nctId} has no evidence`);
    for (const id of item.evidenceIds) {
      const e: any = ev.get(id);
      assert.ok(e, `evidence ${id} not in result.evidence`);
      assert.equal(e.sourceType, "registry");
      assert.equal(e.mode, "live");
      assert.equal(e.retrievedAt, NOW.toISOString());
      assert.equal(new URL(e.url).hostname, "clinicaltrials.gov");
      assert.ok(e.url.includes(C02_NCT));
    }
  }
  assert.equal(result.retrievedAt, NOW.toISOString());
});

test("S2-DISC-04 sites dedupe by NCT+facility+city+state with stable ids across regions and runs", async () => {
  const us1 = (await run("us")).result;
  const us2 = (await run("us")).result;
  const tx = (await run("texas")).result;
  assert.equal(us1.sites.length, 3, "duplicate Austin location must collapse to one site");
  assert.equal(new Set(us1.sites.map((s: any) => s.id)).size, 3);
  assert.deepEqual(us1, us2, "identical inputs and fixture must give identical results");
  const id = (r: any, city: string) => r.sites.find((s: any) => s.city === city).id;
  assert.equal(id(tx, "Austin"), id(us1, "Austin"));
  assert.equal(id(tx, "Houston"), id(us1, "Houston"));
});

test("S2-DISC-05 local and regional scopes nest inside texas and us", async () => {
  const local = (await run("local")).result;
  const regional = (await run("regional")).result;
  const us = (await run("us")).result;
  assert.deepEqual(cities(local), ["Austin"]);
  const usIds = new Set(us.sites.map((s: any) => s.id));
  for (const s of regional.sites) assert.ok(usIds.has(s.id));
  for (const c of ["Austin", "Houston"]) assert.ok(cities(regional).includes(c));
});

test("S2-DISC-06 nationwide request: allowlisted GET with public condition, US location, bounded page", async () => {
  const cond = "breast cancer&query.term=leak=1";
  const { calls } = await run("us", c02Payload(), { condition: cond });
  assert.ok(calls.length >= 1 && calls.length <= 5, `fetch count ${calls.length} not bounded`);
  for (const c of calls) {
    const u = new URL(c.url);
    assert.equal(c.method, "GET");
    assert.equal(u.origin, "https://clinicaltrials.gov");
    assert.equal(u.pathname, "/api/v2/studies");
    assert.equal(u.searchParams.get("query.cond"), cond, "condition must be encoded as one value");
    assert.equal(u.searchParams.has("query.term"), false, "condition must not inject parameters");
    assert.equal(u.searchParams.get("query.locn"), "United States");
    assert.equal(u.searchParams.get("filter.overallStatus"), "RECRUITING");
    const size = Number(u.searchParams.get("pageSize"));
    assert.ok(size >= 1 && size <= 100, `pageSize ${size} not bounded`);
  }
});

test("S2-DISC-07 opaque cursor round-trips the registry nextPageToken; last page has none", async () => {
  const { discover } = await load(RESEARCH);
  const token = "tok/abc+=&x";
  const first = registryFetch(() => c02Payload(token));
  const r1 = await discover({ condition: TNBC, region: "us" }, opts(first.fetch));
  assert.equal(r1.partial, true);
  assert.equal(typeof r1.nextCursor, "string");
  const second = registryFetch(() => c02Payload());
  const r2 = await discover({ condition: TNBC, region: "us", cursor: r1.nextCursor }, opts(second.fetch));
  assert.equal(new URL(second.calls[0].url).searchParams.get("pageToken"), token);
  assert.equal(r2.nextCursor, null);
});

test("S2-DISC-08 endless pages stop within a bounded window and report partial", async () => {
  const { discover } = await load(RESEARCH);
  const reg = registryFetch((_c, n) => c02Payload(`tok-${n}`));
  const r = await discover({ condition: TNBC, region: "us" }, opts(reg.fetch));
  assert.ok(reg.calls.length <= 5, `followed ${reg.calls.length} pages`);
  assert.equal(r.partial, true);
  assert.notEqual(r.nextCursor, null);
});

test("S2-DISC-09 negative: output tracks the fixture; no hardcoded NCT, facility or city", async () => {
  const other = { studies: [study("NCT09990077", [{ ...HOUSTON, facility: "Synthetic Dallas Clinic", city: "Dallas", status: "RECRUITING" }])] };
  const { result } = await run("us", other);
  assert.deepEqual(result.studies.map((s: any) => s.nctId), ["NCT09990077"]);
  assert.deepEqual(result.sites.map((s: any) => s.facility), ["Synthetic Dallas Clinic"]);
  const text = JSON.stringify(result);
  for (const leaked of [C02_NCT, AUSTIN.facility, BOSTON.facility]) assert.ok(!text.includes(leaked), `${leaked} leaked`);
});

test("S2-DISC-10 SEIT-C02 negative: registry down is never a live or complete nationwide claim; retry recovers", async () => {
  const { discover } = await load(RESEARCH);
  for (const fail of [() => { throw new TypeError("fetch failed"); }, () => new Response("busy", { status: 503 })]) {
    const reg = registryFetch(fail);
    const r = await discover({ condition: TNBC, region: "us" }, opts(reg.fetch));
    if (r.status === "unavailable") {
      assert.equal(r.retryable, true);
    } else {
      assert.equal(r.mode, "snapshot");
      assert.equal(r.partial, true);
      for (const e of r.evidence) assert.notEqual(e.mode, "live");
    }
  }
  const ok = await run("us");
  assert.equal(ok.result.mode, "live");
});

test("S2-DISC-11 SEIT-C11 negative: unknown keys and empty condition are refused before any fetch", async () => {
  const { discover } = await load(RESEARCH);
  for (const bad of [
    { condition: TNBC, region: "us", url: "https://evil.example/" },
    { condition: "", region: "us" },
    { condition: TNBC, region: "mars" },
  ]) {
    const reg = registryFetch(() => c02Payload());
    await assert.rejects(async () => discover(bad, opts(reg.fetch)));
    assert.equal(reg.calls.length, 0);
  }
});
