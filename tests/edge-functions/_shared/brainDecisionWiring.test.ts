// W7 + W8 (2026-12-24): request parsing, server-side features, caps. Pure; no server.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isMemorySchemaMissing, parseMemoryRequest, permissionForMemoryAction } from "../../../supabase/functions/_shared/brainMemoryRequest.ts";
import {
  employeeCountOf, featuresFromRecords, normalizeDomain, resolveDecisionSubject, triggerOfSignal, type SubjectDb,
} from "../../../supabase/functions/_shared/brainStrategy/decisionSubject.ts";
import { capProposals, LEARNING_CAPS } from "../../../supabase/functions/_shared/brainStrategy/decisionEvents.ts";
import type { LearnedProposal } from "../../../supabase/functions/_shared/brainStrategy/decisionLearning.ts";

const WS = "aaaaaaaa-0000-4000-8000-000000000001";
const LEAD = "bbbbbbbb-0000-4000-8000-000000000002";
const base = { action: "record_decision", workspace_id: WS, subject_kind: "lead", subject_ref: LEAD, outcome: "rejected", source_surface: "orion_card", idempotency_key: "ui-12345678" };

Deno.test("W7 parse: a decision names a record and a verdict; the request can never supply features", () => {
  const ok = parseMemoryRequest(base);
  assert(ok.ok); assertEquals(ok.req.action, "record_decision");
  const rec = parseMemoryRequest({ ...base, subject_kind: "recommendation", subject_ref: "acme.com" });
  assert(rec.ok, "a recommendation is named by its company domain");
  const bad = (over: Record<string, unknown>) => { const r = parseMemoryRequest({ ...base, ...over }); return r.ok ? null : r.error; };
  assertEquals(bad({ features: { industry: "Logistics" } }), "features are read from the stored record, never from the request");
  assertEquals(bad({ subject_ref: "not-a-uuid" }), "subject_ref must be the record's uuid");
  assertEquals(bad({ subject_kind: "person" }), "unknown subject_kind");
  assertEquals(bad({ outcome: "maybe" }), "outcome must be accepted or rejected");
  assertEquals(bad({ source_surface: "email" }), "unknown source_surface");
  assertEquals(bad({ reason_code: "Bad Reason!" }), "reason_code malformed");
  assertEquals(bad({ idempotency_key: "x" }), "idempotency_key required (8-200 chars)");
  assertEquals(permissionForMemoryAction("record_decision"), "edit");
});

Deno.test("W8 parse: learning_run previews by default; preview needs read, submit is re-checked as edit by the handler", () => {
  const p = parseMemoryRequest({ action: "learning_run", workspace_id: WS });
  assert(p.ok && p.req.action === "learning_run" && p.req.mode === "preview");
  const s = parseMemoryRequest({ action: "learning_run", workspace_id: WS, mode: "submit" });
  assert(s.ok && s.req.action === "learning_run" && s.req.mode === "submit");
  assertEquals(parseMemoryRequest({ action: "learning_run", workspace_id: WS, mode: "apply" }).ok, false);
  assertEquals(permissionForMemoryAction("learning_run"), "read");
  const src = Deno.readTextFileSync(new URL("../../../supabase/functions/company-brain-memory/index.ts", import.meta.url));
  assert(src.includes(`if (r.mode === "submit" && !canBrain(role, "edit"))`), "submit is refused for viewers before anything runs");
});

Deno.test("W7: a project without the held migration answers 'unavailable', not an error", () => {
  assert(isMemorySchemaMissing("Could not find the function public.brain_decision_record(p_workspace_id, ...) in the schema cache"));
  assert(isMemorySchemaMissing(`decision events unavailable: relation "public.brain_decision_events" does not exist`));
  assert(!isMemorySchemaMissing("permission denied for table accounts"));
});

Deno.test("W7 features: only what is stored; unknown stays unknown (no guessed sizes, no invented triggers)", () => {
  assertEquals(employeeCountOf("120"), 120); assertEquals(employeeCountOf("1,200"), 1200); assertEquals(employeeCountOf(85), 85);
  assertEquals(employeeCountOf("51-200"), null); assertEquals(employeeCountOf("about fifty"), null); assertEquals(employeeCountOf(null), null);
  assertEquals(triggerOfSignal({ signal_category: "funding" }), "funding");
  assertEquals(triggerOfSignal({ signal_category: "news", signal_type: "opened a new warehouse" }), "expansion");
  assertEquals(triggerOfSignal({ signal_category: "news" }), null);
  assertEquals(featuresFromRecords({
    account: { industry: "Truck Transportation", location: "Fort Scott, Kan.", employee_count: "51-200" },
    contact: { title: "VP Operations", email: "x@example.com" }, signal: { signal_category: "expansion" },
  }), { industry: "Truck Transportation", location: "Fort Scott, Kan.", trigger: "expansion", persona: "VP Operations" });
  assertEquals(featuresFromRecords({}), {});
  assertEquals(normalizeDomain("https://www.Acme.com/about?x=1"), "acme.com");
  assertEquals(normalizeDomain("Acme Corp"), null);
});

type Q = { table: string; cols: string; eqs: Array<[string, unknown]>; ins?: [string, unknown[]] };
function fakeDb(rows: Record<string, Array<Record<string, unknown>>>, log: Q[]): SubjectDb {
  return {
    from(table: string) {
      const q: Q = { table, cols: "", eqs: [] }; log.push(q);
      // deno-lint-ignore no-explicit-any
      const b: any = { // eslint-disable-line @typescript-eslint/no-explicit-any -- a minimal query-builder fake
        select(c: string) { q.cols = c; return b; },
        eq(c: string, v: unknown) { q.eqs.push([c, v]); return b; },
        in(c: string, vs: unknown[]) { q.ins = [c, vs]; return b; },
        order() { return b; },
        limit() { return b; },
        then(res: (v: unknown) => unknown) {
          const data = (rows[table] ?? []).filter((r) => q.eqs.every(([c, v]) => r[c] === v) && (!q.ins || q.ins[1].includes(r[q.ins[0]])));
          return Promise.resolve({ data, error: null }).then(res);
        },
      };
      return b;
    },
  };
}

Deno.test("W7 resolve: features come from THIS workspace's rows; other workspaces' records are not found; no contact details are read", async () => {
  const OTHER = "cccccccc-0000-4000-8000-000000000003", ACC = "dddddddd-0000-4000-8000-000000000004", CON = "eeeeeeee-0000-4000-8000-000000000005";
  const rows = {
    lead_candidates: [{ id: LEAD, workspace_id: WS, account_id: ACC, contact_id: CON, signal_id: null }],
    accounts: [{ id: ACC, workspace_id: WS, industry: "Logistics", location: "Columbus, OH", employee_count: "120", domain: "www.buckeye.example" }],
    contacts: [{ id: CON, workspace_id: WS, title: "Head of Logistics" }],
  };
  const log: Q[] = [];
  const r = await resolveDecisionSubject(fakeDb(rows, log), WS, "lead", LEAD);
  assertEquals(r, { ok: true, subject_ref: LEAD, features: { industry: "Logistics", location: "Columbus, OH", employee_count: 120, persona: "Head of Logistics" } });
  assert(log.every((q) => q.eqs.some(([c, v]) => c === "workspace_id" && v === WS)), "every read is scoped to the workspace");
  assert(log.every((q) => !/email|phone|linkedin/.test(q.cols)), "contact details are never selected");
  assertEquals((await resolveDecisionSubject(fakeDb(rows, []), OTHER, "lead", LEAD)).ok, false);
  const rec = await resolveDecisionSubject(fakeDb(rows, []), WS, "recommendation", "https://buckeye.example/");
  assertEquals(rec.ok && rec.subject_ref, "buckeye.example", "a stored www. domain still matches");
  assertEquals((await resolveDecisionSubject(fakeDb(rows, []), WS, "recommendation", "unknown.example")).ok, false);
  assertEquals((await resolveDecisionSubject(fakeDb(rows, []), WS, "account", ACC)).ok, true);
});

const prop = (k: string, confidence: "high" | "medium", n: number): LearnedProposal => ({
  kind: "preference", category: "learned_ranking", fact_key: `learned.place.${k}`, scope: "workspace", value_type: "object",
  value: { feature: "place", key: k, direction: "prefer", label: k }, rationale: "r", source_type: "agent_suggestion", confidence,
  evidence: Array.from({ length: n }, (_, i) => ({ source_ref: `decision:${i}`, observed_at: "2026-12-01T00:00:00Z", excerpt: "x" })),
  dedupe_key: `learned.place.${k}:prefer`,
});

Deno.test("W8 caps: at most 3 per run and 5 per day; strongest evidence first; the rest waits", () => {
  const ready = [prop("ohio", "medium", 4), prop("texas", "high", 9), prop("iowa", "medium", 6), prop("utah", "medium", 5), prop("maine", "high", 8)];
  const a = capProposals(ready, 0);
  assertEquals(a.submit.map((p) => p.value.key), ["texas", "maine", "iowa"]);
  assertEquals(a.deferred.map((p) => p.value.key), ["utah", "ohio"]);
  assertEquals(capProposals(ready, 3).submit.length, 2);
  assertEquals(capProposals(ready, 5).submit.length, 0);
  assertEquals(capProposals(ready, 9).budget, 0);
  assertEquals(LEARNING_CAPS, { PER_RUN: 3, PER_DAY: 5 });
});

Deno.test("F1 parse: reasons are optional, closed, at most four, and must fit the verdict; a note is short and never contact data", () => {
  const ok = parseMemoryRequest({ ...base, reasons: ["too_small", "Wrong_Location"], note: "  under 20 people  " });
  assert(ok.ok && ok.req.action === "record_decision");
  if (ok.ok && ok.req.action === "record_decision") { assertEquals(ok.req.reasons, ["too_small", "wrong_location"]); assertEquals(ok.req.note, "under 20 people"); }
  const none = parseMemoryRequest(base);
  assert(none.ok && none.req.action === "record_decision" && none.req.reasons.length === 0 && none.req.note === null, "still optional");
  for (const [bad, why] of [
    [{ reasons: ["right_industry"] }, "cannot explain a decision that was rejected"],
    [{ reasons: ["because"] }, "unknown reason"],
    [{ reasons: ["too_small", "not_now", "wrong_location", "wrong_buyer", "no_trigger"] }, "at most 4"],
    [{ reasons: "too_small" }, "reasons must be a list"],
    [{ note: "x".repeat(281) }, "note too long"],
    [{ note: "write to sam@example.com" }, "contact details"],
    [{ note: "call 415-555-0100" }, "contact details"],
  ] as const) {
    const r = parseMemoryRequest({ ...base, ...bad });
    assert(!r.ok && r.error.includes(why), `${JSON.stringify(bad)} → ${JSON.stringify(r)}`);
  }
});

Deno.test("F1 parse: feedback on one decision, or an answer to a question — never decision ids for a question", () => {
  const fb = { action: "decision_feedback", workspace_id: WS, idempotency_key: "ui-12345678" };
  const one = parseMemoryRequest({ ...fb, decision_event_id: LEAD, reasons: ["not_now"] });
  assert(one.ok && one.req.action === "decision_feedback" && one.req.target.kind === "decision");
  assertEquals(permissionForMemoryAction("decision_feedback"), "edit");
  assert(!parseMemoryRequest({ ...fb, decision_event_id: LEAD }).ok, "a reason or a note");
  assert(!parseMemoryRequest({ ...fb, decision_event_id: "abc", reasons: ["not_now"] }).ok);
  const q = parseMemoryRequest({ ...fb, question_key: "q:deprioritize:industry_family.software+place.texas", choices: ["place:texas", "place:texas"] });
  assert(q.ok && q.req.action === "decision_feedback" && q.req.target.kind === "question");
  if (q.ok && q.req.action === "decision_feedback" && q.req.target.kind === "question") assertEquals(q.req.target.choices, ["place:texas"]);
  assert(!parseMemoryRequest({ ...fb, question_key: "q:deprioritize:x.y", choices: ["other", "place:texas"] }).ok, "'something else' stands alone");
  assert(!parseMemoryRequest({ ...fb, question_key: "drop table", choices: ["other"] }).ok);
  assert(!parseMemoryRequest({ ...fb, question_key: "q:prefer:place.ohio", choices: [] }).ok);
});

Deno.test("hosted fix · a LISA signal's trigger is its own stored category; its company is found by the stored domain", async () => {
  const { triggerOfSignal, signalCompanyDomain } = await import("../../../supabase/functions/_shared/brainStrategy/decisionSubject.ts");
  // As lisa_record_signal stores it: canonical "growth" category, a sub-type, LISA's evidence category.
  const funding = { signal_category: "growth", signal_type: "recent_funding", evidence_category: "funding_signal", lisa_category: "funding" };
  assertEquals(triggerOfSignal(funding), "funding");
  assertEquals(triggerOfSignal({ ...funding, lisa_category: null }), "funding", "evidence category when the lisa block is absent");
  assertEquals(triggerOfSignal({ signal_category: "growth", signal_type: "growth_hiring", evidence_category: "job_signal" }), "hiring");
  assertEquals(triggerOfSignal({ signal_category: "gtm", signal_type: "role_changed", evidence_category: "gtm_signal" }), null,
    "gtm_signal is leadership OR technology: no guess");
  assertEquals(triggerOfSignal({ signal_category: "gtm", evidence_category: "gtm_signal", lisa_category: "leadership_change" }), "leadership_change");
  assertEquals(triggerOfSignal({ signal_category: "expansion" }), "expansion", "older rows keep working");
  assertEquals(signalCompanyDomain({ company_domain: "https://www.Buckeye.example/about" }), "buckeye.example");
  assertEquals(signalCompanyDomain({ company_domain: null, lisa_company_domain: "buckeye.example" }), "buckeye.example");
  assertEquals(signalCompanyDomain({ company_domain: "Buckeye Logistics" }), null, "a name is not a domain");
});

Deno.test("hosted fix · a signal decision's identity says what could be learned; a name alone never matches an account", async () => {
  const { resolveDecisionSubject } = await import("../../../supabase/functions/_shared/brainStrategy/decisionSubject.ts");
  const WS_A = "aaaaaaaa-0000-4000-8000-00000000000a";
  const signals = [
    { id: "s1", workspace_id: WS_A, account_id: null, signal_category: "growth", evidence_category: "funding_signal", lisa_category: "funding", company_domain: "buckeye.example", company_name: "Buckeye" },
    { id: "s2", workspace_id: WS_A, account_id: null, signal_category: "growth", evidence_category: "funding_signal", lisa_category: "funding", company_domain: null, company_name: "Buckeye" },
    { id: "s3", workspace_id: WS_A, account_id: null, signal_category: "growth", evidence_category: "funding_signal", lisa_category: "funding", company_domain: "nobody.example", company_name: null },
  ];
  const accounts = [{ id: "a1", workspace_id: WS_A, name: "Buckeye", domain: "www.buckeye.example", industry: "Logistics", location: "Columbus, OH", employee_count: null }];
  const db = { from(t: string) { let rows: Array<Record<string, unknown>> = t === "signal_events" ? [...signals] : t === "accounts" ? [...accounts] : []; const q: Record<string, unknown> = {
    select: () => q, eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
    in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return q; }, limit: () => q,
    then: (res: (x: unknown) => unknown) => res({ data: rows, error: null }) }; return q; } };
  const r1 = await resolveDecisionSubject(db, WS_A, "signal", "s1");
  assert(r1.ok); assertEquals(r1.identity, "domain_matched"); assertEquals(r1.features, { industry: "Logistics", location: "Columbus, OH", trigger: "funding" });
  const r2 = await resolveDecisionSubject(db, WS_A, "signal", "s2");
  assert(r2.ok); assertEquals(r2.identity, "name_only"); assertEquals(r2.features, { trigger: "funding" });
  const r3 = await resolveDecisionSubject(db, WS_A, "signal", "s3");
  assert(r3.ok); assertEquals(r3.identity, "domain_unmatched"); assertEquals(r3.features, { trigger: "funding" });
});

