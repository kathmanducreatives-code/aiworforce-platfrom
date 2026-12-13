// CC13 (architecture rev 3 §7.4) and the pure parts of the M0 writer and assessment primitives.
//
// The ratchet: a write chain to accounts / lead_candidates (`.from("accounts")…update|upsert|insert`)
// may only exist where it existed when M-1 was introduced. Those legacy writers are listed with their
// count and the reason they are tolerated; a NEW writer, or one more chain in a listed file, fails
// here — it must go through pipelineStore (pipeline_patch). The frontend must write neither table.
import { assert, assertEquals, assertRejects, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assertOwns, atomicWritesReady, DISCOVERY_LEAD_KEYS, patchWithRetry, PIPELINE_COLUMN_OWNERS, PIPELINE_KEY_OWNERS, PipelineOwnershipError, type PipelineRowState, type PipelineStore } from "../../../supabase/functions/_shared/pipelineStore.ts";
import { assessmentState, canonicalJson, ContextInputError, contextHash, contextSummary, type AssessmentStore, runAssessment } from "../../../supabase/functions/_shared/commercial/assessmentStore.ts";

const ROOT = new URL("../../../", import.meta.url).pathname;
const WRITE = /\.from\(\s*["'](accounts|lead_candidates)["']\s*\)((?:(?!\.from\()[\s\S]){0,400}?)\.(update|upsert|insert)\(/g;

/** Frozen 2026-12-13. Not deployed on Brain TEST; each must be converted (or retired) before production. */
const LEGACY_WRITERS: Readonly<Record<string, { count: number; why: string }>> = Object.freeze({
  "supabase/functions/provider-discovery/index.ts": { count: 3, why: "legacy discovery function (not on Brain TEST); read-then-update of accounts.raw" },
  "supabase/functions/_shared/memoryWriter.ts": { count: 10, why: "bundled into setup-company-brain / daily-brief / run-monitoring-scan via toolRegistry; reachable on Brain TEST only through setup's Firecrawl read (not configured); its (workspace_id, name) upsert rebuilds raw — the M-1 trigger keeps agentory_pipeline" },
  "supabase/functions/_shared/attachContactAccount.ts": { count: 1, why: "sets contact_id only (no raw)" },
  "supabase/functions/_shared/qualifiedLeadPersistence.ts": { count: 2, why: "run-agent inserts (no update of raw)" },
  "supabase/functions/_shared/leadActionExecutor.ts": { count: 1, why: "run-lead-action read-modify-write of lead raw (not on Brain TEST)" },
});

async function* walk(dir: string): AsyncGenerator<string> {
  for await (const e of Deno.readDir(dir)) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory) { if (e.name !== "node_modules") yield* walk(p); }
    else if (/\.(ts|tsx)$/.test(e.name)) yield p;
  }
}

Deno.test("CC13: no module writes accounts / lead_candidates outside the frozen legacy list; the frontend writes neither", async () => {
  const found: Record<string, number> = {};
  for (const base of ["supabase/functions", "src"]) {
    for await (const p of walk(ROOT + base)) {
      const n = [...(await Deno.readTextFile(p)).matchAll(WRITE)].length;
      if (n) found[p.slice(ROOT.length)] = n;
    }
  }
  for (const [file, n] of Object.entries(found)) {
    const allowed = LEGACY_WRITERS[file];
    assert(allowed, `${file} writes accounts/lead_candidates directly (${n}×): use pipelineStore.ts (pipeline_patch)`);
    assert(n <= allowed.count, `${file}: ${n} write chains, frozen at ${allowed.count}`);
  }
  for (const f of Object.keys(found)) assert(!f.startsWith("src/"), `the frontend writes ${f}`);
  // persistRows writes through a generic helper (`admin.from(table)`), which this pattern cannot see:
  // its raw updates are routed through the atomic writer when the store carries `pipeline`.
  const pr = await Deno.readTextFile(ROOT + "supabase/functions/_shared/leadPipeline/persistRows.ts");
  assert(pr.includes("if (store.pipeline)") && pr.includes("patchWithRetry(store.pipeline"), "persistRows routes discovery writes through pipelineStore");
  assert(pr.includes("writeVerificationAtomic"), "persistVerification has its atomic path");
});

Deno.test("ownership registry: every key has an owner; discovery keys are derived from it; the assessment ref and user decision are exclusive", () => {
  assertEquals(PIPELINE_KEY_OWNERS.commercial_assessment_ref, ["commercial_assessment"]);
  assertEquals(PIPELINE_KEY_OWNERS.user_decision, ["user_decision"]);
  assert(!DISCOVERY_LEAD_KEYS.includes("company_verification"), "discovery never deletes a verification");
  assert(!DISCOVERY_LEAD_KEYS.includes("commercial_assessment_ref") && !DISCOVERY_LEAD_KEYS.includes("user_decision"));
  for (const k of ["rank", "signals", "statuses", "qualification", "plan_id"]) assert(DISCOVERY_LEAD_KEYS.includes(k), k);
  assertThrows(() => assertOwns("atlas_discovery", ["user_decision"]), PipelineOwnershipError);
  assertThrows(() => assertOwns("atlas_verification", ["not_registered"]), PipelineOwnershipError);
  assertOwns("atlas_verification", ["company_facts", "company_verification", "statuses"]);
});

/** An in-memory store with the database's semantics: per-key versions, conflicts on a mismatch. */
function memStore(initial: Record<string, unknown>): PipelineStore & { state: PipelineRowState; patches: number } {
  const st = { state: { ap: { ...initial }, versions: {} as Record<string, number>, columns: { status: "new" } as Record<string, string | null> }, patches: 0 };
  return Object.assign(st, {
    read: () => Promise.resolve(structuredClone(st.state)),
    patch: (_t: string, _w: string, _i: string, p: { set: Record<string, unknown>; expected?: Record<string, number> }) => {
      st.patches++;
      for (const [k, v] of Object.entries(p.expected ?? {})) if ((st.state.versions[k] ?? 0) !== v) return Promise.resolve({ ok: false as const, reason: "version_conflict" as const, conflicts: { [k]: {} } });
      for (const [k, v] of Object.entries(p.set)) {
        if (v === null) delete st.state.ap[k]; else st.state.ap[k] = v;
        st.state.versions[k] = (st.state.versions[k] ?? 0) + 1;
      }
      return Promise.resolve({ ok: true as const, versions: st.state.versions });
    },
  }) as never;
}

Deno.test("patchWithRetry: gives up after maxAttempts under constant contention, and says so", async () => {
  const s = memStore({ company_facts: {} });
  const contended: PipelineStore = { read: s.read, patch: async (t, w, i, p) => { s.state.versions.company_facts = (s.state.versions.company_facts ?? 0) + 1; return await s.patch(t, w, i, p); } };
  const r = await patchWithRetry(contended, "accounts", "ws", "a", { owner: "atlas_verification", reads: ["company_facts"], maxAttempts: 3, compute: () => ({ set: { company_facts: { x: 1 } } }) });
  assertEquals(r, { ok: false, attempts: 3, reason: "conflict_retries_exhausted" });
});

Deno.test("patchWithRetry: a null compute writes nothing; an unowned key is refused before any patch", async () => {
  const s = memStore({});
  assertEquals((await patchWithRetry(s, "accounts", "ws", "a", { owner: "atlas_discovery", reads: [], compute: () => null })).ok, true);
  assertEquals(s.patches, 0);
  await assertRejects(() => patchWithRetry(s, "accounts", "ws", "a", { owner: "atlas_discovery", reads: [], compute: () => ({ set: { commercial_assessment_ref: {} } }) }), PipelineOwnershipError);
  assertEquals(s.patches, 0);
});

const ctx = { brain_slice_hash: "b", evidence_fingerprint: "e", signal_fingerprint: "s", eligibility: { status: "eligible", pending_on: ["size", "hq"], basis: "proven" },
  user_decision: "none", evaluator_version: "criteria-1", prompt_version: "p", schema_version: "v", model: "terra",
  model_params: { reasoning_effort: "low", max_output_tokens: 1200 } };

Deno.test("context hash: canonical (key order and pending_on order do not matter); any input change changes it", async () => {
  const h = await contextHash(ctx);
  assertEquals(h.length, 64);
  assertEquals(await contextHash({ ...ctx, eligibility: { basis: "proven", pending_on: ["hq", "size"], status: "eligible" } }), h);
  for (const over of [{ brain_slice_hash: "b2" }, { evidence_fingerprint: "e2" }, { signal_fingerprint: "s2" }, { user_decision: "rejected" }, { model: "luna" },
    { prompt_version: "p2" }, { schema_version: "v2" }, { evaluator_version: "criteria-2" },
    { eligibility: { status: "pending", pending_on: ["size", "hq"], basis: "proven" } }, { eligibility: { status: "eligible", pending_on: ["size"], basis: "proven" } },
    { eligibility: { status: "eligible", pending_on: ["size", "hq"], basis: "provider" } },
    { model_params: { reasoning_effort: "high", max_output_tokens: 1200 } }, { model_params: { reasoning_effort: "low", max_output_tokens: 4000 } }]) {
    assert(await contextHash({ ...ctx, ...over }) !== h, JSON.stringify(over));
  }
  assertEquals(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] }), `{"a":[2,{"c":2,"d":1}],"b":1}`);
});

Deno.test("context hash: an incomplete context is refused, never hashed (a missing part would match another context)", async () => {
  for (const k of ["brain_slice_hash", "evidence_fingerprint", "signal_fingerprint", "evaluator_version", "prompt_version", "schema_version", "model"] as const) {
    await assertRejects(() => contextHash({ ...ctx, [k]: "" }), ContextInputError, k);
    await assertRejects(() => contextHash({ ...ctx, [k]: undefined } as never), ContextInputError, k);
  }
  await assertRejects(() => contextHash({ ...ctx, model_params: undefined } as never), ContextInputError);
  await assertRejects(() => contextHash({ ...ctx, eligibility: { status: "", pending_on: [], basis: "" } }), ContextInputError);
  await assertRejects(() => contextHash({ ...ctx, user_decision: undefined } as never), ContextInputError);
  // "" is the explicit "no decision", and is a valid, distinct context.
  assert(await contextHash({ ...ctx, user_decision: "" }) !== await contextHash(ctx));
  // The stored summary is the components themselves, pending_on sorted.
  assertEquals((contextSummary(ctx).eligibility as { pending_on: string[] }).pending_on, ["hq", "size"]);
  assertThrows(() => contextSummary({ ...ctx, model: " " }), ContextInputError);
});

Deno.test("column ownership: verification sets location/industry/reason, discovery only domain_if_null and status", () => {
  assertOwns("atlas_verification", [], { table: "accounts", names: ["location", "industry"] });
  assertOwns("atlas_discovery", [], { table: "accounts", names: ["domain_if_null"] });
  assertOwns("atlas_discovery", [], { table: "lead_candidates", names: ["status"] });
  assertThrows(() => assertOwns("atlas_discovery", [], { table: "accounts", names: ["location"] }), PipelineOwnershipError);
  assertThrows(() => assertOwns("atlas_discovery", [], { table: "lead_candidates", names: ["reason"] }), PipelineOwnershipError);
  assertThrows(() => assertOwns("user_decision", [], { table: "lead_candidates", names: ["status"] }), PipelineOwnershipError);
  assertEquals(Object.keys(PIPELINE_COLUMN_OWNERS.accounts).sort(), ["domain_if_null", "industry", "location"]);
});

Deno.test("assessmentState: none / current / stale on a different context or after expiry", () => {
  assertEquals(assessmentState(null, "h"), "none");
  assertEquals(assessmentState({ id: "1", context_hash: "h" }, "h"), "current");
  assertEquals(assessmentState({ id: "1", context_hash: "h" }, "h2"), "stale");
  assertEquals(assessmentState({ id: "1", context_hash: "h", expires_at: "2020-01-01T00:00:00Z" }, "h"), "stale");
});

Deno.test("runAssessment: a lost lease after the answer is reported as failed, not current, and nothing is completed", async () => {
  let completed = false;
  const store: AssessmentStore = {
    claim: () => Promise.resolve({ outcome: "call", assessment_id: "a", call_id: "c", attempt: 1, attempt_key: "k" }),
    recordResponse: () => Promise.resolve({ ok: true, accepted: false, reason: "lease_lost" }),
    failCall: () => Promise.resolve({ ok: true }),
    complete: () => { completed = true; return Promise.resolve({ ok: true }); },
  };
  const r = await runAssessment({ store, worker: "w", reserveUsd: 0.02, budget: { line_id: "l", line_cap_usd: 1 }, call: { model: "terra", prompt_version: "p", schema_version: "v", input_summary: {} },
    callModel: () => Promise.resolve({ response: {}, usage: {} }), price: () => 0.01, validate: (x) => ({ ok: true, result: x }) }, { workspaceId: "w", accountId: "a", contextHash: "h" });
  assertEquals(r, { state: "failed", reason: "lease_lost", assessment_id: "a", model_calls: 1 });
  assertEquals(completed, false);
});

Deno.test("atomicWritesReady: fails closed when the registry is missing or empty", async () => {
  const fake = (r: { data: unknown; error: { message: string } | null }) => ({ from: () => ({ select: () => ({ limit: () => Promise.resolve(r) }) }) }) as never;
  assertEquals((await atomicWritesReady(fake({ data: null, error: { message: "relation does not exist" } }))).ok, false);
  assertEquals((await atomicWritesReady(fake({ data: [], error: null }))).ok, false);
  assertEquals(await atomicWritesReady(fake({ data: [{ field: "rank" }], error: null })), { ok: true });
});

Deno.test("lead-pipeline checks M-1 before any work when the atomic flag is on", async () => {
  const src = await Deno.readTextFile(`${ROOT}supabase/functions/lead-pipeline/index.ts`);
  const probe = src.indexOf("atomicWritesReady(admin)");
  assert(probe > 0, "the probe is wired");
  for (const later of ["handleVerifyRequest(", "handleStrategyRequest(", "pipelineApifyInvoker("]) {
    assert(src.indexOf(later) > probe, `${later} comes after the probe`);
  }
});
