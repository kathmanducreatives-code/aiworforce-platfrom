// NATIVE ATLAS VERIFICATION (verify_plan / verify_run) — offline acceptance for existing leads.
// The REAL service, record normaliser, identity gate, website grounding, shared engine, signer,
// ledger and persistence run; only Apify and the model are fakes at their boundary (verifyWorld.ts).

import { providerProblem } from "../../../../supabase/functions/_shared/leadPipeline/runErrors.ts";
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleVerifyRequest, pickPendingBatch, parseVerifyRequest } from "../../../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { mergeLeadUpdate } from "../../../../supabase/functions/_shared/leadPipeline/persistRows.ts";
import type { CompanyVerification } from "../../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import { CRITERIA, NOW, OTHER, PLAN, QUERY, WS, planReq, runReq, world, type PlanCompany, type Res, type RunCompany } from "../../../fixtures/verifyWorld.ts";

/** What persistRows stores at raw.agentory_pipeline: the fields these tests read. */
type StoredPipeline = {
  company_verification: CompanyVerification & { stale?: boolean };
  statuses: { qualification: string };
  company_facts: { industry: { status: string } };
};
const stored = (raw: Record<string, unknown>) => raw.agentory_pipeline as StoredPipeline;

Deno.test("verify_plan: the previous discovery's companies, their gaps, reusable evidence, providers and a worst-case estimate — no LeadOcean, no Firecrawl", async () => {
  const w = world();
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  assertEquals(p.status, 200, JSON.stringify(p.body));
  assertEquals(p.body.status, "ready");
  const v = p.body.verification;
  assertEquals(v.companies.length, 5, "the other workspace's lead is never selected");
  assertEquals(v.discovery.request, QUERY);
  const by = Object.fromEntries(v.companies.map((c: PlanCompany) => [String(c.name), c]));
  assertEquals(by["Kettle Valve Works"].record, "buy");
  assertEquals(by["Kettle Valve Works"].website, "if_identity_matches");
  assertEquals(by["No Link Co"].record, "impossible");
  assertStringIncludes(by["No Link Co"].blockers.join(" "), "no LinkedIn company URL");
  // The stored engine passed exclusions on a generic "Manufacturing" label: it does not here.
  assert(by["No Link Co"].gaps.some((g) => g.criterion_id === "brain:exclusion:industry:consumer_retail"));
  assert(by["No Link Co"].gaps.some((g) => g.criterion_id === "memory:exclusion:industry:crypto"));
  assertEquals(v.estimate.records, 4);
  assertEquals(v.estimate.websites, 4);
  assertEquals(v.estimate.leadoceanRecords, 0);
  assertEquals(v.estimate.firecrawlCalls, 0);
  assert(v.estimate.apifyUsd <= 0.25 && v.estimate.modelUsd <= 0.10, JSON.stringify(v.estimate));
  assertEquals(v.caps, { apifyUsd: Math.ceil(v.estimate.apifyUsd * 100 - 1e-6) / 100, modelUsd: v.estimate.modelUsd }, "the offered limits are this plan's own worst case, to the cent");
  assert(typeof p.body.approval_token === "string" && p.body.approval_token.length > 40);
  assertFalse(w.secretAsks.includes("leadocean"), "verification never asks for a LeadOcean key");
  assertEquals(w.ap.calls.length, 0, "planning buys nothing");
  assertEquals(w.modelCalls.length, 0);
});

Deno.test("verify_run: identity → HQ/size/industry → website (identity-matched only) → exclusions → verdict, status and evidence written together; ids unchanged", async () => {
  const w = world();
  const before = w.rows.map((r) => [r.leadId, r.accountId, r.contactId]);
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  const r = await handleVerifyRequest(runReq(p), w.d) as Res;
  assertEquals(r.status, 200, JSON.stringify(r.body));
  const all = [...r.body.results.qualified, ...r.body.results.pending, ...r.body.results.rejected];
  const by = Object.fromEntries(all.map((x: RunCompany) => [String(x.name), x]));
  assertEquals(by["Kettle Valve Works"].verdict, "qualified", JSON.stringify(by["Kettle Valve Works"].checks));
  assertEquals(by["Kettle Valve Works"].facts.headquarters.status, "verified");
  assertEquals(by["Kettle Valve Works"].facts.industry.status, "corroborated", by["Kettle Valve Works"].facts.industry.reason);
  assertEquals(by["Harbor Kids"].verdict, "rejected", "primarily consumer: excluded from the company's own words");
  assertStringIncludes(JSON.stringify(by["Harbor Kids"].checks), "consumer business");
  assertEquals(by["Maple Goods"].verdict, "pending", "mixed: review whether it is primarily consumer");
  assertEquals(by["Quartz Data"].verdict, "pending", "identity conflict stays for review");
  assertStringIncludes(JSON.stringify(by["Quartz Data"].steps), "identity conflict");
  assertEquals(by["No Link Co"].verdict, "pending");
  assertEquals(by["No Link Co"].facts.headquarters.status, "unknown", "the contact's location is never the HQ");
  assertEquals(by["No Link Co"].facts.industry.status, "provider_reported");
  // The website was read only for identity-matched companies.
  const pageRun = w.ap.calls.find((c) => c.actor === "apify_website_content")!;
  assertFalse(pageRun.urls.some((u) => u.includes("quartz") || u.includes("nolink")));
  assertEquals(w.modelCalls.sort(), ["harborkids.example", "kettle.example", "maple.example"]);
  // Spend: inside the caps, never LeadOcean, never Firecrawl; estimate vs reserved vs actual distinguished.
  const s = r.body.spend;
  assert(s.estimated.apifyUsd <= 0.25 && s.estimated.modelUsd <= 0.10, JSON.stringify(s));
  assertEquals([s.leadoceanRecords, s.firecrawlCalls], [0, 0]);
  assert("reserved" in s && "actual" in s);
  assertFalse(w.secretAsks.includes("leadocean"));
  // Status follows the verdict; ids unchanged; nothing inserted.
  const st = Object.fromEntries(w.rows.filter((x) => x.workspaceId === WS).map((x) => [x.name, x.status]));
  assertEquals(st, { "Kettle Valve Works": "qualified", "Harbor Kids": "rejected", "Maple Goods": "new", "Quartz Data": "new", "No Link Co": "new" });
  assertEquals(w.rows.map((x) => [x.leadId, x.accountId, x.contactId]), before);
  assertEquals(r.body.persistence.updated, 5);
  const kettle = w.rows.find((x) => x.name === "Kettle Valve Works")!;
  const cv = stored(kettle.leadRaw).company_verification;
  assertEquals(cv.verdict, "qualified");
  assertEquals(stored(kettle.leadRaw).statuses.qualification, "eligible");
  assertEquals(stored(kettle.accountRaw).company_facts.industry.status, "corroborated");
  // The other workspace's row was never written.
  assertFalse(w.writes.some((x) => x.id.endsWith("99")));
});

Deno.test("approval replay buys nothing again; a second plan costs $0 when every needed fact is valid, and explains what remains", async () => {
  const w = world();
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  await handleVerifyRequest(runReq(p), w.d);
  const calls = w.ap.calls.length;
  const again = await handleVerifyRequest(runReq(p), w.d) as Res;
  assertEquals(again.status, 200);
  assertEquals(w.ap.calls.length, calls, "the same approval never calls Apify again");
  assertEquals(again.body.counts, { qualified: 1, pending: 3, rejected: 1 });
  const p2 = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  assertEquals(p2.body.status, "nothing_to_buy", JSON.stringify(p2.body.verification.companies.map((c: PlanCompany) => [c.name, c.record, c.website])));
  assertEquals([p2.body.verification.estimate.apifyUsd, p2.body.verification.estimate.modelUsd], [0, 0]);
  const by = Object.fromEntries(p2.body.verification.companies.map((c: PlanCompany) => [String(c.name), c]));
  assert(by["Kettle Valve Works"].reused.length >= 2);
  assert(by["Quartz Data"].blockers.join(" ").includes("identity conflict"), "the remaining gap says why it cannot be bought away");
  assert(by["Maple Goods"].gaps.length > 0, "a mixed business keeps its review gap");
});

Deno.test("a failed website read never erases valid evidence; the record evidence and its facts are kept, the model gap is stated", async () => {
  const w = world({ failPages: true });
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  const r = await handleVerifyRequest(runReq(p), w.d) as Res;
  assertEquals(r.status, 200);
  assertEquals(r.body.status, "partial");
  const kettle = [...r.body.results.pending].find((x) => x.name === "Kettle Valve Works");
  assert(kettle, "without the website a consumer exclusion cannot pass");
  assertEquals(kettle.facts.headquarters.status, "verified");
  assertEquals(kettle.facts.industry.status, "source_backed");
  assertStringIncludes(JSON.stringify(kettle.steps), "failed");
  // A later discovery does not erase the stored verification either (persistRows merge).
  const row = w.rows.find((x) => x.name === "Kettle Valve Works")!;
  const merged = mergeLeadUpdate({ raw: row.leadRaw, status: row.status }, { version: "lead-pipeline-v1", statuses: { qualification: "pending" } }, NOW());
  assert(stored(merged.raw).company_verification, "verification survives a discovery update");
});

Deno.test("persistRows: a fresh verified verdict outranks a later discovery row; a person's own status is never overwritten", () => {
  const verified = { agentory_pipeline: { company_verification: { version: "lead-verify-v1", verified_at: "2026-12-01T00:00:00Z", verdict: "qualified", eligibility: "eligible",
    record: { observed_at: "2026-12-01T00:00:00Z" } }, statuses: { qualification: "eligible" }, qualification: { eligibility: "eligible" } } };
  const m = mergeLeadUpdate({ raw: verified, status: "qualified" }, { version: "lead-pipeline-v1", statuses: { qualification: "pending" }, qualification: { eligibility: "pending" } }, NOW());
  assertEquals(stored(m.raw).statuses.qualification, "eligible");
  assertEquals(m.status, undefined, "status unchanged: still qualified");
  const stale = mergeLeadUpdate({ raw: { agentory_pipeline: { ...verified.agentory_pipeline, company_verification: { ...verified.agentory_pipeline.company_verification, record: { observed_at: "2026-01-01T00:00:00Z" } } } }, status: "qualified" },
    { version: "lead-pipeline-v1", statuses: { qualification: "pending" } }, NOW());
  assertEquals(stale.status, "new", "a stale verification yields to the new reading, and the status follows it");
  assert(stored(stale.raw).company_verification.stale);
  const watch = mergeLeadUpdate({ raw: {}, status: "watch" }, { statuses: { qualification: "eligible" } }, NOW());
  assertEquals(watch.status, undefined, "a human status stays");
  const upgrade = mergeLeadUpdate({ raw: {}, status: "new" }, { statuses: { qualification: "eligible" } }, NOW());
  assertEquals(upgrade.status, "qualified", "status consistent with the verdict");
});

Deno.test("approval binding: another workspace, a changed Company Brain, changed criteria, a member, a tampered hash — all refused before any call", async () => {
  const w = world();
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  // Cross-workspace: the owner of OTHER cannot use WS's approval, nor select WS's leads.
  const other = { ...w.d, userId: "u-other" };
  assertEquals((await handleVerifyRequest(runReq(p, OTHER), other)).status, 409);
  const cross = await handleVerifyRequest(parseVerifyRequest({ action: "verify_plan", workspace_id: OTHER, selection: { lead_ids: [w.rows[1].leadId] } })!, other);
  assertEquals(cross.status, 404, "another workspace's lead ids are not found");
  assertEquals((await handleVerifyRequest(runReq(p), { ...w.d, userId: "u-member" })).status, 403);
  const tampered = parseVerifyRequest({ action: "verify_run", workspace_id: WS, approval: { plan_hash: "0".repeat(64), approval_token: p.body.approval_token } })!;
  assertEquals((await handleVerifyRequest(tampered, w.d)).status, 409);
  const brain = world({ fingerprint: () => "fp-2" });
  const pb = await handleVerifyRequest(planReq({ plan_id: PLAN }), { ...brain.d, brainFingerprint: () => Promise.resolve("fp-1") }) as Res;
  const rb = await handleVerifyRequest(runReq(pb), brain.d) as Res;
  assertEquals([rb.status, rb.body.code], [409, "brain_changed"]);
  const changed = world();
  const pc = await handleVerifyRequest(planReq({ plan_id: PLAN }), changed.d) as Res;
  const rc = await handleVerifyRequest(runReq(pc), { ...changed.d, recompile: () => Promise.resolve({ mission: { criteria: CRITERIA.slice(0, 3), requested_count: 10 } }) }) as Res;
  assertEquals([rc.status, rc.body.code], [409, "criteria_changed"]);
  assertEquals(w.ap.calls.length + brain.ap.calls.length + changed.ap.calls.length, 0, "nothing was bought by any refused run");
});

Deno.test("no workspace Apify connection: the plan says so and a run is refused — never the platform token", async () => {
  const w = world({ apifyConnected: false });
  const p = await handleVerifyRequest(planReq({ lead_ids: [w.rows[0].leadId] }), w.d) as Res;
  assertEquals(p.body.status, "blocked");
  assertStringIncludes(p.body.blocked_reason, "Integrations");
  assertEquals(p.body.approval_token, null);
});

Deno.test("the model cap bounds website readings by count; the rest are reported, not silently dropped", async () => {
  const w = world();
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }, { max_model_usd: 0.05 }), w.d) as Res;
  assertEquals(p.body.status, "ready");
  const tight = await handleVerifyRequest(planReq({ plan_id: PLAN }, { max_model_usd: 0.02 }), w.d) as Res;
  assertEquals(tight.body.status, "blocked", "an estimate over the cap is never approvable");
  assertStringIncludes(tight.body.blocked_reason, "model estimate");
});

Deno.test("parse: bounded selections only; verification off → 404", async () => {
  assertEquals(parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: { lead_ids: Array.from({ length: 26 }, (_, i) => `00000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`) } }), null);
  assertEquals(parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: { pending_batch: { limit: 50 } } }), null);
  assertEquals(parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: {} }), null);
  assertEquals(parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: { plan_id: PLAN }, max_apify_usd: 5 }), null, "above the hard ceiling");
  const w = world();
  assertEquals((await handleVerifyRequest(planReq({ plan_id: PLAN }), { ...w.d, flags: { ...w.d.flags, verify: false } })).status, 404);
});

Deno.test("providerProblem: each refusal names its cause and next step; secrets never pass; an uncertain charge is never called free", () => {
  const p = (detail: string, stopped = "refused") => providerProblem({ step: "company records", stopped, detail });
  for (const [detail, code] of [
    ["ApifyRefusal: apify refused the start (403): platform-feature-disabled — Too many outstanding invoices; refused before it ran; nothing was charged, not retried", "billing"],
    ["ApifyRefusal: apify refused the start (402): not-enough-usage-to-run-paid-actor — x", "billing"],
    ["ApifyRefusal: apify refused the start (401): user-or-token-not-found — User was not found or authentication token is not valid", "key_rejected"],
    ["ApifyRefusal: apify refused the start (429): rate-limit-exceeded — slow down", "rate_limited"],
    ["ApifyRefusal: apify refused the start (403): actor-is-not-rented — You must rent it", "actor_unavailable"],
    ["ApifyRefusal: apify refused the start (400): invalid-input — bad field", "refused"],
    ["ApifyRefusal: ledger refused apify_x: mission_cap", "budget"],
  ] as const) { const r = p(detail); assertEquals([r.code, r.charged], [code, "no"], detail); assert(r.action.length > 10); }
  assertEquals(p(p("ApifyRefusal: apify refused the start (403): platform-feature-disabled — Too many outstanding invoices; refused before it ran; nothing was charged, not retried").detail).detail, "platform-feature-disabled — Too many outstanding invoices");
  const unsure = p("ApifyRefusal: ledger refused apify_x: charge_uncertain; an earlier start's charge is still unknown", "charge_uncertain");
  assertEquals([unsure.code, unsure.charged], ["charge_uncertain", "unknown"]);
  assertEquals(p("Error: apify 502", "website pages failed").charged, "unknown");
  assertEquals(p("ApifyRefusal: apify refused the start (401): bad token=apify_api_SECRETSECRET123").detail.includes("SECRET"), false);
});

// ── Companies the team rejected (owner's decision, 2026-12-27) ──────────────

/** Rejects the first `n` companies of the world, by the account the decision was stored on. */
function rejecting(w: ReturnType<typeof world>, n: number, readable = true) {
  const out = w.rows.slice(0, n).map((r) => r.accountId);
  let asked = 0;
  w.d.teamRejections = () => { asked++; return Promise.resolve({ readable, of: (c) => readable && (c.account_ids ?? []).some((a) => out.includes(a!)) ? { at: "2026-12-20T00:00:00.000Z" } : null }); };
  return { out, asked: () => asked };
}
const accountsOf = (r: { body: unknown }) => ((r.body as { verification: { companies: { account_id: string }[] } }).verification.companies).map((c) => c.account_id);
const leftOutOf = (r: { body: unknown }) => (r.body as { verification: { rejected_by_team?: { lead_id: string }[] } }).verification.rejected_by_team;

Deno.test("team rejection: a discovery and the pending ones leave rejected companies out, say so, and buy nothing for them", async () => {
  const w = world(), t = rejecting(w, 1);
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  assertEquals([p.status, accountsOf(p).length, leftOutOf(p)!.map((x) => x.lead_id)], [200, 4, [w.rows[0].leadId]]);
  const r = await handleVerifyRequest(runReq(p), w.d) as Res;
  assertEquals(r.status, 200);
  assert(!w.writes.some((x) => x.id === w.rows[0].leadId || x.id === t.out[0]), "the rejected company is untouched");
  // The batch is filled AFTER leaving them out, so rejected companies never use up its places.
  const w2 = world(); rejecting(w2, 2);
  const b = await handleVerifyRequest(planReq({ pending_batch: { limit: 2 } }), w2.d) as Res;
  assertEquals(accountsOf(b), [w2.rows[2].accountId, w2.rows[3].accountId]);
  const c = await handleVerifyRequest(planReq({ plan_id: PLAN, batch: 10 }), w2.d) as Res;
  assertEquals([accountsOf(c).length, (c.body as unknown as { verification: { batch: unknown } }).verification.batch], [3, { size: 3, remaining: 3, after_this: 0 }]);
});

Deno.test("team rejection: a company a person selects is still checked", async () => {
  for (const sel of ["lead_ids", "account_ids"] as const) {
    const w = world(), t = rejecting(w, 1);
    const p = await handleVerifyRequest(planReq({ [sel]: [sel === "lead_ids" ? w.rows[0].leadId : w.rows[0].accountId] }), w.d) as Res;
    assertEquals([p.status, accountsOf(p), leftOutOf(p), t.asked()], [200, [w.rows[0].accountId], undefined, 0], sel);
  }
});

Deno.test("team rejection: nothing left to check, or decisions that cannot be read, plan nothing", async () => {
  const w = world(); rejecting(w, 5);
  const all = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  assertEquals([all.status, all.body.code], [409, "all_rejected_by_team"]);
  assertEquals(((await handleVerifyRequest(planReq({ plan_id: PLAN, batch: 5 }), w.d)) as Res).body.code, "nothing_left");
  const u = world(); rejecting(u, 0, false);
  const r = await handleVerifyRequest(planReq({ pending_batch: { limit: 5 } }), u.d) as Res;
  assertEquals([r.status, r.body.code, u.ap.calls.length], [503, "rejections_unavailable", 0]);
});

Deno.test("rejected AFTER the plan was approved: the run reads the decisions again and buys, reads and writes nothing for that company", async () => {
  for (const sel of [{ plan_id: PLAN }, { pending_batch: { limit: 5 } }, { plan_id: PLAN, batch: 5 }]) {
    const w = world(); rejecting(w, 0);
    const p = await handleVerifyRequest(planReq(sel), w.d) as Res;
    assertEquals([accountsOf(p).length, leftOutOf(p)], [5, undefined]);
    const t = rejecting(w, 1);
    const r = await handleVerifyRequest(runReq(p), w.d) as Res;
    assertEquals([r.status, r.body.status, t.asked()], [200, "completed", 1], JSON.stringify(r.body));
    assertEquals((r.body as unknown as { rejected_by_team: { lead_id: string }[] }).rejected_by_team.map((x) => x.lead_id), [w.rows[0].leadId]);
    assertEquals(r.body.counts, { qualified: 0, pending: 3, rejected: 1 });
    assert(w.ap.calls.length === 2 && w.ap.calls.every((c) => c.urls.length > 0 && !c.urls.some((u) => /kettle/.test(u))), JSON.stringify(w.ap.calls));
    assertFalse(w.modelCalls.includes("kettle.example"), "the model never reads it");
    assertFalse(w.writes.some((x) => x.id === w.rows[0].leadId || x.id === t.out[0]), "nothing is written for it");
  }
});

Deno.test("rejected after the plan: every company, or decisions that cannot be read, run nothing", async () => {
  for (const [n, readable, status, code] of [[5, true, 409, "all_rejected_by_team"], [0, false, 503, "rejections_unavailable"]] as const) {
    const w = world(); rejecting(w, 0);
    const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
    rejecting(w, n, readable);
    const r = await handleVerifyRequest(runReq(p), w.d) as Res;
    assertEquals([r.status, r.body.code, w.ap.calls.length, w.modelCalls.length, w.writes.length], [status, code, 0, 0, 0]);
    // The approval is not used up: once the decisions allow it, the same one runs.
    rejecting(w, 0);
    assertEquals((await handleVerifyRequest(runReq(p), w.d)).status, 200);
  }
});

Deno.test("rejected after the plan: a person's own selection still runs; an approval from before this rule is read again", async () => {
  const w = world(); rejecting(w, 0);
  const p = await handleVerifyRequest(planReq({ lead_ids: [w.rows[0].leadId] }), w.d) as Res;
  const t = rejecting(w, 1);
  const r = await handleVerifyRequest(runReq(p), w.d) as Res;
  assertEquals([r.status, r.body.counts.qualified, t.asked()], [200, 1, 0]);
  const o = world(); rejecting(o, 0);
  const signer = o.d.signer!;
  o.d.signer = { ...signer, sign: (x, now) => { const { chosenBy: _, ...old } = x.verify!; return signer.sign({ ...x, verify: old }, now); } };
  const q = await handleVerifyRequest(planReq({ lead_ids: [o.rows[0].leadId] }), o.d) as Res;
  rejecting(o, 1);
  assertEquals([(await handleVerifyRequest(runReq(q), o.d) as Res).body.code, o.ap.calls.length], ["all_rejected_by_team", 0]);
});

Deno.test("rejected while a paid batch was already bought: the retry replays it, never buys a smaller batch again", async () => {
  const w = world(); rejecting(w, 0); w.d.evidenceCache = null;
  const p = await handleVerifyRequest(planReq({ plan_id: PLAN }), w.d) as Res;
  const write = w.d.writeVerification;
  w.d.writeVerification = () => Promise.reject(new Error("the request was cut off"));
  await handleVerifyRequest(runReq(p), w.d).catch(() => null);
  const bought = w.ap.calls.length, read = w.modelCalls.length;
  assertEquals(bought, 2);
  w.d.writeVerification = write; rejecting(w, 1);
  const r = await handleVerifyRequest(runReq(p), w.d) as Res;
  assertEquals([r.status, r.body.counts, w.ap.calls.length], [200, { qualified: 0, pending: 3, rejected: 1 }, bought], "same purchases");
  assertFalse(w.modelCalls.slice(read).includes("kettle.example"));
  assertFalse(w.writes.some((x) => x.id === w.rows[0].leadId));
});

Deno.test("pending batch: one discovery at a time, the newest that still has a company to check", () => {
  const l = (leadId: string, planId: string) => ({ leadId, planId, leadRaw: {} }) as never;
  assertEquals(pickPendingBatch([l("a", "new"), l("b", "old"), l("c", "new"), l("d", "new")], 2).map((x) => x.leadId), ["a", "c"]);
  assertEquals(pickPendingBatch([], 2), []);
});
