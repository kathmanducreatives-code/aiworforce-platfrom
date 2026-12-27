// NAMED-COMPANY QUALIFICATION (D1 acceptance 2026-12-19, stage 2b).
//
// "Qualify <company> against our ICP" / "Qualify <company> as a customer", with the company named
// only by NAME (no domain, no LinkedIn page), used to compile to REQUIRED `unsupported` items, so
// the plan was never approvable. These drive the REAL lead-pipeline strategy handler with the REAL
// contract-mode wiring (GPT reading → Company Brain → approval), the real planner, ledger, approval
// tokens and shared eligibility engine. Faked: the model's recorded answer, Apify (in memory), the
// Brain tables. Synthetic companies only (.example); nothing leaves the process.
//
//   N  named company → known_companies (identity to resolve), the task is the objective, ICP from the Brain
//   M  several named companies → one requirement, one result each
//   A  ambiguity: a hand-off about another company is asked; two companies of one name are never merged
//   U  an unsupported restriction still blocks; an identity-only "qualification" is asked, never run
//   H  structured LISA → ATLAS hand-off: the company comes from the signal, not the sentence
//   P  planning and spend: found by name, never by a search for other companies; bounded and approved
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleStrategyRequest, parseStrategyRequest, structuredCompanyOf, type StrategyDeps } from "../../../../supabase/functions/_shared/leadPipeline/service.ts";
import { contractModeDeps, identityOnly } from "../../../../supabase/functions/_shared/leadPipeline/contractModeDeps.ts";
import type { ContractGenerate } from "../../../../supabase/functions/_shared/missionContract/gptInterpreter.ts";
import { approvability, contractProblems, type MissionContract } from "../../../../supabase/functions/_shared/missionContract/contract.ts";
import { contractFromProposal } from "../../../../supabase/functions/_shared/missionContract/interpret.ts";
import { companyNameKey, identityStatusOf, qualificationObjectiveOnly } from "../../../../supabase/functions/_shared/missionContract/namedCompanies.ts";
import { buildSignalAtlasHandoff, type CanonicalSignalRow } from "../../../../supabase/functions/_shared/signalHandoff.ts";
import type { StrategyPlan } from "../../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import type { ActorInvoker } from "../../../../supabase/functions/_shared/discoveryProviders/adapters/apify.ts";
import { deps as baseDeps, ENV, WS } from "./mrleFixtures.ts";
import { readPipelineFlags } from "../../../../supabase/functions/_shared/leadPipeline/service.ts";
import { readFlags } from "../../../../supabase/functions/_shared/discoveryProviders/flags.ts";
import { leadOceanAdapter } from "../../../../supabase/functions/_shared/discoveryProviders/adapters/leadocean.ts";
import { mockFetch, noSleep } from "../discoveryProviders/fixtures.ts";

// ── Fixtures ─────────────────────────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;
const NOW = () => new Date("2026-12-19T12:00:00Z");
/** A Brain with REQUIRED ICP rules (size, headquarters) and ranking-only industries. */
const PROFILE = {
  schema_version: 2,
  company: { name: "Northwind Field Services", description: "Scheduling software for field-service teams" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10–200" } },
  buyer_personas: [], qualification_rules: { required_evidence: [], reject_if: [], manual_review_if: [] },
};
/** A Brain with nothing to qualify against. */
const EMPTY_PROFILE = { schema_version: 2, company: { name: "Northwind" }, target_customer: {}, buyer_personas: [] };

function brainDb(profile: unknown) {
  const t: Record<string, Row[]> = {
    company_brain: [{ workspace_id: WS, profile, updated_at: "2026-12-01T00:00:00Z", onboarding_completed: true }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
  };
  return {
    from(table: string) {
      let rows = [...(t[table] ?? [])];
      const q = {
        select: () => q, order: () => q,
        eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
        in: (c: string, vs: unknown[]) => { rows = rows.filter((r) => vs.includes(r[c])); return q; },
        limit: (n: number) => { rows = rows.slice(0, n); return q; },
        maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res, rej),
      };
      return q;
    },
  };
}

/** The model's v4 reading. `named` = named_companies; `unsupported` = what it could not express. */
const reading = (o: { named?: { span: string; name: string }[]; unsupported?: { span: string; why?: string }[]; count?: number | null; legacy?: boolean } = {}) => ({
  understanding: { roles: [], role_match: "any", places: [], industries: [], signals: [], signal_logic: "all", ambiguities: [],
    unsupported: (o.unsupported ?? []).map((u) => ({ span: u.span, why: u.why ?? "not expressible" })) },
  signal_windows: [], deliverable: { entity: "company", count: o.count ?? null, count_span: o.count ? String(o.count) : null, person_roles: [] },
  company_size: null, funding_stages: [], forbid_broadening: [],
  // `legacy`: a reading from before named_companies existed (the live D1 failure shape).
  ...(o.legacy ? {} : { named_companies: o.named ?? [] }),
});
const recorded = (answer: unknown): ContractGenerate => () => Promise.resolve({ ok: true as const, value: answer, model: "recorded-gpt" });

// Company records the lookup and the record read return (harvestapi/linkedin-company shape).
const rec = (slug: string, name: string, site: string, o: { band?: [number, number]; country?: string } = {}) => ({
  id: `li-${slug}`, name, linkedinUrl: `https://www.linkedin.com/company/${slug}`, website: `https://${site}`, description: `${name} makes molded parts.`,
  employeeCount: (o.band ?? [51, 200])[0] + 5, employeeCountRange: { start: (o.band ?? [51, 200])[0], end: (o.band ?? [51, 200])[1] },
  locations: [{ headquarter: true, city: "Columbus", country: o.country ?? "US", parsed: { text: `Columbus, ${o.country === "CA" ? "Canada" : "United States"}`, countryFull: o.country === "CA" ? "Canada" : "United States" } }],
  companyType: "Privately Held",
});
const HARBOR = rec("harbor-molding", "Harbor Molding", "harbormolding.example");
const HARBOR_TWIN = rec("harbor-molding-ca", "Harbor Molding Ltd", "harbormolding-ca.example", { country: "CA" });
const HARBOR_GROUP = rec("harbor-molding-group", "Harbor Molding Group", "harbormoldinggroup.example");

/** Apify in memory: `searches` → the candidates per name; `companies` → records by page. */
function apify(byName: Record<string, unknown[]>) {
  const calls: { actor: string; input: Record<string, unknown>; maxItems: number }[] = [];
  const all = Object.values(byName).flat() as { linkedinUrl: string }[];
  const invoke: ActorInvoker = (actor, input, o) => {
    calls.push({ actor, input, maxItems: o.maxItems });
    if (actor !== "apify_linkedin_company_details") return Promise.resolve({ items: [], runId: "other" });
    if (Array.isArray(input.searches)) {
      const items = (input.searches as string[]).flatMap((n) => byName[n] ?? []);
      return Promise.resolve({ items, runId: "run-lookup", chargedUsd: 0.00005 + 0.004 * items.length });
    }
    const items = (input.companies as string[]).map((u) => all.find((r) => r.linkedinUrl === u)).filter(Boolean);
    return Promise.resolve({ items, runId: "run-record", chargedUsd: 0.00005 + 0.004 * items.length });
  };
  return { invoke, calls };
}

function harness(answer: unknown, o: { profile?: unknown; byName?: Record<string, unknown[]>; signals?: CanonicalSignalRow[]; leadocean?: boolean } = {}) {
  const x = baseDeps({ ground: false });
  const ap = apify(o.byName ?? {});
  const modelCalls: string[] = [];
  const counted: ContractGenerate = (q) => { modelCalls.push(q); return recorded(answer)(q); };
  // `leadocean`: the workspace ALSO has LeadOcean connected and enabled (as Brain TEST does); every
  // HTTP call it would make is recorded, and none may happen for a by-name qualification.
  const env = o.leadocean ? { ...ENV, PROVIDER_LEADOCEAN_ENABLED: "true", LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED: "true" } : ENV;
  const lo = mockFetch({ "POST /v1/search": [{ status: 500, body: { error: { message: "must not be called" } } }] });
  const d: StrategyDeps = {
    ...x.d, now: NOW,
    ...(o.leadocean ? {
      flags: readPipelineFlags((k) => env[k]), discoveryFlags: readFlags((k) => env[k]),
      store: { ...(x.d.store as object),
        list: () => Promise.resolve([{ provider: "apify", status: "connected", usage: null }, { provider: "leadocean", status: "connected", usage: { remaining: 953, restrictions: [] } }]),
        secret: (w: string, p: string) => Promise.resolve(w === WS ? (p === "apify" ? "ws-apify-key" : "lo-key") : null) } as never,
      leadoceanFor: () => ({ adapter: leadOceanAdapter({ apiKey: "offline-test-key", fetch: lo.fetch, sleep: noSleep, now: NOW() }), deps: null as never }),
    } : {}),
    apifyFor: () => ({ apify: ap.invoke, apifyRuns: null }) as never,
    ...contractModeDeps(brainDb(o.profile ?? PROFILE), counted, { now: NOW }),
    loadSignal: (ws: string, id: string) => Promise.resolve((o.signals ?? []).find((r) => r.workspace_id === ws && r.id === id) ?? null) as never,
  } as StrategyDeps;
  return { d, ap, written: x.written, modelCalls, loCalls: lo.calls };
}
const request = (b: Record<string, unknown>) => parseStrategyRequest({ workspace_id: WS, walk_id: "nc-walk", strategy: "apify_only", ...b })!;
async function plan(h: ReturnType<typeof harness>, query: string, extra: Record<string, unknown> = {}) {
  const r = await handleStrategyRequest(request({ action: "strategy_plan", query, ...extra }), h.d);
  const body = r.body as Record<string, unknown>;
  const contract = (body.interpretation as { missionContract?: { contract: MissionContract } } | undefined)?.missionContract?.contract ?? null;
  return { r, body, plan: body.plan as StrategyPlan | undefined, contract };
}
async function run(h: ReturnType<typeof harness>, query: string, p: StrategyPlan, token: unknown, extra: Record<string, unknown> = {}) {
  return await handleStrategyRequest(request({ action: "strategy_run", query, approval: { plan_hash: p.planHash, apify_usd: p.estimate.apifyUsd, token }, ...extra }), h.d);
}
const known = (c: MissionContract | null) => c?.requirements.find((r) => r.dimension === "known_companies") as Extract<MissionContract["requirements"][number], { dimension: "known_companies" }> | undefined;
const unsupportedOf = (c: MissionContract | null) => (c?.requirements ?? []).filter((r) => r.dimension === "unsupported");

const Q_ICP = "Qualify Harbor Molding Inc. against our ICP";
const Q_CUSTOMER = "Qualify Harbor Molding Inc. as a customer";
const HARBOR_NAMED = [{ span: "Harbor Molding Inc.", name: "Harbor Molding Inc." }];

// ── N. One named company ─────────────────────────────────────────────────────────────────────────

Deno.test("N1 · 'Qualify X against our ICP': the company is a REQUIRED known_companies requirement to resolve, the task is the objective, and the plan is approvable", async () => {
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "against our ICP" }] }));
  const { r, contract } = await plan(h, Q_ICP);
  assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 500));
  const k = known(contract)!;
  assertEquals([k.necessity, k.companies], ["required", ["Harbor Molding Inc."]]);
  assertEquals(identityStatusOf(k.companies[0]), "to_resolve", "a name is a research requirement, never a verified identity");
  assertStringIncludes(k.display.label, "identity to be researched");
  assertEquals(unsupportedOf(contract), [], "neither the company nor the task is an unchecked requirement");
  assertEquals(contract!.mergedDuplicates?.map((m) => m.kind), ["qualification_objective"]);
  assertEquals(contract!.deliverable.count, 1, "qualifying one named company returns at most that company");
  assertEquals(approvability(contract!), { ok: true });
});

Deno.test("N2 · 'Qualify X as a customer': same reading; the Brain's REQUIRED ICP rules are applied unchanged beside the company", async () => {
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "as a customer" }] }));
  const { r, contract } = await plan(h, Q_CUSTOMER);
  assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 500));
  const required = contract!.requirements.filter((x) => x.necessity === "required").map((x) => x.id).sort();
  assert(required.includes("known_companies"));
  assert(required.includes("brain:company_size"), `the Brain's size rule stays REQUIRED: ${required.join(", ")}`);
  const industry = contract!.requirements.find((x) => x.id === "brain:industry:manufacturing");
  assertEquals(industry?.necessity, "preferred", "the Brain's industries rank, exactly as for any other mission");
});

Deno.test("N3 · the model quoting the whole sentence as unsupported is merged as the task, never kept as a requirement", async () => {
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "Qualify Harbor Molding Inc. against our ICP" }, { span: "Harbor Molding Inc." }] }));
  const { r, contract } = await plan(h, Q_ICP);
  assertEquals(r.status, 200, JSON.stringify(r.body).slice(0, 500));
  assertEquals(unsupportedOf(contract), []);
  assertEquals(contract!.mergedDuplicates?.map((m) => m.kind).sort(), ["qualification_objective", "same_words"]);
});

Deno.test("N4 · a name the request does not contain is refused (never invented), and the contract invariant rejects a 'task' that adds a restriction", () => {
  const { contract, rejected } = contractFromProposal(Q_ICP, reading({ named: [{ span: "Harbor Molding Inc.", name: "Harbour Moulding" }] }) as never);
  assertEquals(known(contract), undefined);
  assert(rejected.some((x) => x.item.includes("Harbour Moulding")));
  assertFalse(qualificationObjectiveOnly("as a customer in Ohio", ["Harbor Molding Inc."]), "a place is a restriction, not the task");
  assertFalse(qualificationObjectiveOnly("with over 50 staff", ["Harbor Molding Inc."]));
  assert(qualificationObjectiveOnly("is Harbor Molding Inc. a good fit for us", ["Harbor Molding Inc."]));
  const ok = contractFromProposal(Q_CUSTOMER, reading({ named: HARBOR_NAMED, unsupported: [{ span: "as a customer" }] }) as never).contract;
  const forged = { ...ok, mergedDuplicates: [{ kind: "qualification_objective" as const, span: "as a customer in Ohio", coveredBy: ["known_companies"], reason: "x" }] };
  assert(contractProblems(forged).some((p) => p.code === "merged_duplicate"), "a hidden restriction cannot pass as the task");
});

// ── M. Several named companies ───────────────────────────────────────────────────────────────────

Deno.test("M1 · two named companies: one REQUIRED requirement naming both, one result each; spellings of one company are one company, different names stay different", () => {
  const q = "Qualify Harbor Molding Inc. and Beta Tools LLC as customers";
  const { contract } = contractFromProposal(q, reading({ named: [...HARBOR_NAMED, { span: "Beta Tools LLC", name: "Beta Tools LLC" }], unsupported: [{ span: "as customers" }] }) as never);
  assertEquals(known(contract)!.companies, ["Harbor Molding Inc.", "Beta Tools LLC"]);
  assertEquals(contract.deliverable.count, 2);
  assertEquals(approvability(contract), { ok: true });
  // The same company twice (legal form, case) is one; RC08's distinct companies stay two.
  const dup = contractFromProposal("Qualify Harbor Molding Inc. (harbor molding) as a customer", reading({ named: [...HARBOR_NAMED, { span: "harbor molding", name: "harbor molding" }] }) as never).contract;
  assertEquals(known(dup)!.companies, ["Harbor Molding Inc."]);
  assertEquals(companyNameKey("Harbor Molding Inc."), companyNameKey("HARBOR MOLDING, INC"));
  assert(companyNameKey("Solana") !== companyNameKey("Solana Labs"), "no prefix matching");
  assert(companyNameKey("Ödeon") !== companyNameKey("Deon"), "no accent stripping");
});

// ── A. Ambiguity: asked, never guessed, never merged ─────────────────────────────────────────────

Deno.test("A1 · a hand-off about one company and a request naming another is a question; nothing is planned", async () => {
  const row = signalRow();
  const h = harness(reading({ named: [{ span: "Beta Tools LLC", name: "Beta Tools LLC" }], unsupported: [{ span: "as a customer" }] }), { signals: [row] });
  const { r, body } = await plan(h, "Qualify Beta Tools LLC as a customer", { signal_id: row.id });
  assertEquals([r.status, body.status], [422, "needs_clarification"], JSON.stringify(body).slice(0, 400));
  assertStringIncludes(String(body.error), "Which company should I qualify?");
  assertEquals(h.ap.calls.length, 0);
});

Deno.test("A2 · two different companies share the name: neither is chosen, nothing is verified or written, and the run says why", async () => {
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "as a customer" }] }), { byName: { "Harbor Molding Inc.": [HARBOR, HARBOR_TWIN] } });
  const { plan: p, body } = await plan(h, Q_CUSTOMER);
  const ran = await run(h, Q_CUSTOMER, p!, body.approval_token);
  assertEquals(ran.status, 200, JSON.stringify(ran.body).slice(0, 400));
  const steps = (ran.body as { steps: { capability: string; status: string; reason: string | null }[] }).steps;
  const lookup = steps.find((s) => s.capability === "apify.company_lookup")!;
  assertStringIncludes(lookup.reason ?? "", "ambiguous: 2 different companies");
  assertEquals(h.ap.calls.filter((c) => Array.isArray(c.input.companies)).length, 0, "no record is bought for an unresolved company");
  assertEquals(h.written.length, 0, "no lead is written for either company");
});

Deno.test("A3 · a similar but different name is not the company: not found, nothing guessed", async () => {
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "as a customer" }] }), { byName: { "Harbor Molding Inc.": [HARBOR_GROUP] } });
  const { plan: p, body } = await plan(h, Q_CUSTOMER);
  const ran = await run(h, Q_CUSTOMER, p!, body.approval_token);
  const lookup = (ran.body as { steps: { capability: string; reason: string | null }[] }).steps.find((s) => s.capability === "apify.company_lookup")!;
  assertStringIncludes(lookup.reason ?? "", "not found");
  assertEquals(h.written.length, 0);
});

// ── U. Mandatory checks are never weakened ───────────────────────────────────────────────────────

Deno.test("U1 · a restriction no tool checks still blocks approval beside a named company", async () => {
  const q = "Qualify Harbor Molding Inc. as a customer that uses HubSpot";
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "as a customer" }, { span: "uses HubSpot" }] }));
  const { r, body } = await plan(h, q);
  assertEquals([r.status, body.status], [422, "not_approvable"], JSON.stringify(body).slice(0, 400));
  assertStringIncludes(String(body.error), "uses HubSpot");
});

Deno.test("U2 · with no REQUIRED ICP rule anywhere, an identity-only 'qualification' is asked, never planned", async () => {
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "as a customer" }] }), { profile: EMPTY_PROFILE });
  const { r, body } = await plan(h, Q_CUSTOMER);
  assertEquals([r.status, body.status], [422, "needs_clarification"], JSON.stringify(body).slice(0, 400));
  assertStringIncludes(String(body.error), "no required ICP rule to qualify it against");
  assertEquals(h.ap.calls.length, 0);
  const only = contractFromProposal(Q_CUSTOMER, reading({ named: HARBOR_NAMED }) as never).contract;
  assert(identityOnly(only));
});

// ── H. Structured LISA → ATLAS hand-off ─────────────────────────────────────────────────────────

/** A LISA signal about a named company, read from a news site: its domain is NOT verified. */
function signalRow(o: { companyDomain?: string; sourceUrl?: string } = {}): CanonicalSignalRow {
  const src = o.sourceUrl ?? "https://regional-news.example/harbor-molding-expands";
  return {
    id: "5e000000-0000-4000-8000-0000000000a1", workspace_id: WS, signal_type: "market_expansion", signal_category: "growth",
    origin: "lisa_v2_on_demand", subject_type: "company", subject_key: "harbor molding inc.", account_id: null,
    lifecycle_status: "active", verification_status: "provider_verified", confidence: "high",
    occurred_at: "2026-12-10T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-12-12T09:00:00Z",
    provider: "firecrawl", source_url: src, dedupe_key: "harbor:expansion:2026-12",
    normalized_value: {
      company_name: "Harbor Molding Inc.", ...(o.companyDomain ? { company_domain: o.companyDomain } : {}),
      lisa: { schema: "lisa-signal-v2", category: "expansion", company: { name: "Harbor Molding Inc.", ...(o.companyDomain ? { domain: o.companyDomain } : {}) },
        event_date: "2026-12-10", source_url: src, verification: { level: "corroborated", independent_sources: 2, confidence: "high" },
        evidence: [{ url: src, excerpt: "Harbor Molding Inc. opens a second plant.", source_type: "news" }] },
    },
  } as unknown as CanonicalSignalRow;
}

Deno.test("H1 · the hand-off's company is read from the signal, not the sentence: even the live D1 reading (company and task filed as unsupported, no named_companies) is approvable", async () => {
  const row = signalRow();
  // The live 2026-12-19 failure shape: the model filed BOTH the company and the task as unsupported.
  const h = harness(reading({ legacy: true, unsupported: [{ span: "Harbor Molding Inc." }, { span: "as a customer" }] }), { signals: [row] });
  const { r, contract, body } = await plan(h, Q_CUSTOMER, { signal_id: row.id });
  assertEquals(r.status, 200, JSON.stringify(body).slice(0, 500));
  const k = known(contract)!;
  assertEquals(k.companies, ["Harbor Molding Inc."], "a news-site domain is not the company's: researched by name");
  assertEquals(k.origin.policy, "signal_handoff", "its source is disclosed");
  assert(contract!.assumptions.some((a) => a.requirementId === "known_companies"), "shown on the approval card");
  assertEquals(unsupportedOf(contract), []);
  assertEquals((body.plan as StrategyPlan).steps[0].capability, "apify.company_lookup");
});

Deno.test("H2 · a domain the signal PROVED (the company's own site) is used as the identifier; an unproven one never is", () => {
  const verified = buildSignalAtlasHandoff(signalRow({ companyDomain: "harbormolding.example", sourceUrl: "https://harbormolding.example/news/plant" }), WS, null);
  const unproven = buildSignalAtlasHandoff(signalRow({ companyDomain: "harbormolding.example" }), WS, null);
  assert(verified.ok && unproven.ok);
  assertEquals(structuredCompanyOf(verified.handoff), { name: "Harbor Molding Inc.", domain: "harbormolding.example", linkedinUrl: null, source: "signal_handoff", ref: verified.handoff.signal.id });
  assertEquals(structuredCompanyOf(unproven.handoff).domain, null);
  const c = contractFromProposal(Q_CUSTOMER, reading({ named: HARBOR_NAMED }) as never, { companies: [structuredCompanyOf(verified.handoff)] }).contract;
  assertEquals(known(c)!.companies, ["harbormolding.example"], "one company: the request's name and the signal's company are the same");
});

Deno.test("H3 · a hand-off is the company to check only when the request is about it: an open mission keeps it as context", () => {
  const handed = [{ name: "Harbor Molding Inc.", domain: null, linkedinUrl: null, source: "signal_handoff" as const, ref: "sig-1" }];
  const open = contractFromProposal("Find 5 companies we should sell to.", reading({ count: 5 }) as never, { companies: handed }).contract;
  assertEquals(known(open), undefined, "an open discovery is not turned into a check of the signal's company");
  const unnamed = contractFromProposal("Qualify this company against our ICP", reading({ unsupported: [{ span: "Qualify this company against our ICP" }] }) as never, { companies: handed }).contract;
  assertEquals(known(unnamed)?.companies, ["Harbor Molding Inc."], "\"this company\" + a hand-off = the hand-off's company");
  assertEquals(unsupportedOf(unnamed), [], "the task is the objective, not a requirement");
  assertEquals(contractProblems(unnamed), []);
});

Deno.test("H4 · a verified hand-off domain is the identifier and the contract stays valid when the task names the company", () => {
  const handed = [{ name: "Harbor Molding Inc.", domain: "harbormolding.example", linkedinUrl: null, source: "signal_handoff" as const, ref: "sig-1" }];
  const c = contractFromProposal(Q_ICP, reading({ legacy: true, unsupported: [{ span: Q_ICP }] }) as never, { companies: handed }).contract;
  assertEquals(known(c)?.companies, ["harbormolding.example"]);
  assertEquals(unsupportedOf(c), []);
  assertEquals(contractProblems(c), [], "the merged task names the company by its hand-off name, not its domain");
});

Deno.test("H5 · the hand-off's own query (\"Qualify <name> (<domain>) as a customer\") plans through the real handler; an unproven domain is a mention, never the identifier", async () => {
  for (const o of [
    { label: "unproven", row: signalRow({ companyDomain: "harbormolding.example" }), expect: ["Harbor Molding Inc."] },
    { label: "proven", row: signalRow({ companyDomain: "harbormolding.example", sourceUrl: "https://harbormolding.example/news/plant" }), expect: ["harbormolding.example"] },
  ]) {
    const built = buildSignalAtlasHandoff(o.row, WS, null);
    assert(built.ok);
    const query = built.handoff.recommended_discovery_action.query;
    assertEquals(query, "Qualify Harbor Molding Inc. (harbormolding.example) as a customer");
    // A reading that missed the company entirely and filed its words as unsupported.
    const h = harness(reading({ legacy: true, unsupported: [{ span: "Harbor Molding Inc. (harbormolding.example)" }, { span: "as a customer" }] }), { signals: [o.row] });
    const { r, contract, body } = await plan(h, query, { signal_id: o.row.id });
    // A proven domain takes the existing by-domain route (LeadOcean; disabled in this harness), so
    // only the unproven, by-name case must plan on Apify alone.
    if (o.label === "unproven") assertEquals([r.status, (body.plan as StrategyPlan).steps[0].capability], [200, "apify.company_lookup"], JSON.stringify(body).slice(0, 400));
    assertEquals(known(contract)?.companies, o.expect, o.label);
    assertEquals(unsupportedOf(contract), [], `${o.label}: the company's own words are not a requirement`);
    assertEquals(contractProblems(contract!), [], o.label);
    assertEquals(h.ap.calls.length, 0, "planning buys nothing");
  }
});

// ── P. Planning, execution and spend ────────────────────────────────────────────────────────────

Deno.test("P1 · planning: found by name (lookup → record), priced inside the ceiling; a chain that cannot find a company by name is refused, by name", async () => {
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "as a customer" }] }));
  const { plan: p } = await plan(h, Q_CUSTOMER);
  assertEquals(p!.status, "ready");
  assertEquals(p!.steps.map((s) => s.capability), ["apify.company_lookup", "apify.linkedin_company_record"]);
  assertEquals(p!.steps[0].input, { searches: ["Harbor Molding Inc."] });
  assert(p!.estimate.apifyUsd > 0 && p!.estimate.apifyUsd <= 0.05, `bounded: $${p!.estimate.apifyUsd}`);
  const refused = p!.candidates?.find((c) => c.strategy === "leadocean_plus_apify");
  assertStringIncludes(refused?.refusals.join(" ") ?? "", "named without a website or LinkedIn page");
  assertEquals(h.ap.calls.length, 0, "planning buys nothing");
});

Deno.test("P2 · execution: the one company with that name is identified, its record proves identity, HQ and size, and it is checked against the Brain's REQUIRED rules", async () => {
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "as a customer" }] }), { byName: { "Harbor Molding Inc.": [HARBOR] } });
  const { plan: p, body } = await plan(h, Q_CUSTOMER);
  const ran = await run(h, Q_CUSTOMER, p!, body.approval_token);
  assertEquals(ran.status, 200, JSON.stringify(ran.body).slice(0, 500));
  const runBody = (ran.body as { steps: { capability: string; status: string; reason: string | null }[]; spend: { apifyUsd: number }; queue: { company: { name: string }; statuses: { qualification: string }; qualification?: { checks?: { criterion_id: string; result: string }[] } }[] });
  assertStringIncludes(runBody.steps[0].reason ?? "", "identified as https://www.linkedin.com/company/harbor-molding");
  assertEquals(runBody.steps.find((s) => s.capability === "apify.linkedin_company_record")?.status, "completed");
  assert(runBody.spend.apifyUsd <= p!.estimate.apifyUsd + 1e-9, "spend within the approved ceiling");
  const lead = runBody.queue.find((l) => l.company.name === "Harbor Molding");
  assert(lead, `the named company is the result: ${JSON.stringify(runBody.queue.map((l) => l.company.name))}`);
  const checks = Object.fromEntries((lead!.qualification?.checks ?? []).map((c) => [c.criterion_id, c.result]));
  assertEquals(checks["known_companies"], "pass", "the record names the company asked for (legal form ignored)");
  assertEquals(checks["brain:company_size"], "pass", "the Brain's REQUIRED size rule was checked on the record");
  assertEquals(h.ap.calls.map((c) => Array.isArray(c.input.searches) ? "lookup" : "record"), ["lookup", "record"]);
});

Deno.test("P3 · a company outside a REQUIRED ICP rule is identified but never qualified", async () => {
  const BIG = rec("harbor-molding", "Harbor Molding", "harbormolding.example", { band: [1001, 5000] });
  const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "as a customer" }] }), { byName: { "Harbor Molding Inc.": [BIG] } });
  const { plan: p, body } = await plan(h, Q_CUSTOMER);
  const ran = await run(h, Q_CUSTOMER, p!, body.approval_token);
  const runBody = (ran.body as { queue: { company: { name: string }; statuses: { qualification: string } }[]; review: { company: { name: string }; statuses: { qualification: string } }[] });
  const all = [...runBody.queue, ...runBody.review];
  assertFalse(all.some((l) => l.company.name === "Harbor Molding" && l.statuses.qualification === "qualified"), JSON.stringify(all.map((l) => [l.company.name, l.statuses.qualification])));
});

Deno.test("P4 · a company supplied by domain keeps its existing route: no name lookup is planned", () => {
  const { contract } = contractFromProposal("Qualify harbormolding.example as a customer", reading({ named: [{ span: "harbormolding.example", name: "harbormolding.example" }], unsupported: [{ span: "as a customer" }] }) as never);
  assertEquals(identityStatusOf(known(contract)!.companies[0]), "supplied_identifier");
});

// ── D. D1 combined: Account 2's structured target (signalHandoff.ts `qualification_target`) ─────
// The hosted AmericanMaid row shape (signal fbe1521b, read 2026-12-19 07:33 UTC; the same shape as
// d1StructuredHandoffTarget.test.ts), in THIS harness's workspace. The Apify answers are synthetic
// (.example); nothing leaves the process. The plan's request is the hand-off's own query.

const AM_ID = "fbe1521b-0cad-496e-991d-b818f0a6b474";
const AM_URL = "https://plasticsnews.com/processors/injection-molding/pn-americanmaid-plastics-fort-scott-kansas-plant";
const amFact = (field: string, value: string | number) => ({ field, value, excerpt: `…${value}…`, source_url: AM_URL });
function americanMaidRow(): CanonicalSignalRow {
  return {
    id: AM_ID, workspace_id: WS, signal_type: "geographic_expansion", signal_category: "expansion",
    origin: "lisa", subject_type: "company", subject_key: "americanmaid-plastics-inc", account_id: null,
    occurred_at: "2026-11-10T00:00:00Z", occurred_at_basis: "source_reported", observed_at: "2026-12-19T07:33:39Z",
    verification_status: "unverified", confidence: "low", provider: "firecrawl", source_url: AM_URL, lifecycle_status: "active", dedupe_key: "k",
    normalized_value: { lisa: {
      company: { name: "AmericanMaid Plastics Inc.", domain: null }, category: "expansion",
      title: "AmericanMaid housewares expands production to the Midwest",
      description: "AmericanMaid Plastics is adding a Fort Scott, Kan., injection and blow molding plant expected to open in April 2027.",
      event_date: "2026-11-10", date_basis: "source_reported", verification: { level: "single_source" },
      assessment: { prospect_status: "unqualified", icp_fit: { status: "pending", mismatches: [], gaps: ["employee count unknown — cannot confirm the 10–200 employee target"] } },
      facts: { read_at: "2026-12-19T07:33:05.754Z", source_url: AM_URL, source_class: "independent_reporting",
        facts: [amFact("company_name", "AmericanMaid Plastics Inc."), amFact("industry", "plastic housewares processing"),
          amFact("event_type", "new_manufacturing_facility"), amFact("facility_region", "Kansas"), amFact("publication_date", "2026-11-10")] },
    } },
  } as unknown as CanonicalSignalRow;
}
const AM = rec("americanmaid-plastics", "AmericanMaid Plastics", "americanmaid.example");
const AM_TWIN = rec("americanmaid-plastics-ltd", "AmericanMaid Plastics Ltd", "americanmaid-ltd.example", { country: "CA" });
function amHandoff() {
  const row = americanMaidRow();
  const built = buildSignalAtlasHandoff(row, WS, null, NOW());
  assert(built.ok, JSON.stringify(built));
  return { row, handoff: built.handoff, query: built.handoff.recommended_discovery_action.query };
}
// The model would answer badly if asked (the live 2b shape); the point is that it is NOT asked.
const BAD_READING = reading({ legacy: true, unsupported: [{ span: "AmericanMaid Plastics Inc." }, { span: "as a customer" }] });

Deno.test("D1 · the real AmericanMaid hand-off plans from the structured target: no model call, name-only identity to research, the Brain's REQUIRED ICP intact", async () => {
  const { row, handoff, query } = amHandoff();
  assertEquals(query, "Qualify AmericanMaid Plastics Inc. as a customer");
  assertEquals(handoff.qualification_target?.identity.status, "name_only");
  assertEquals(structuredCompanyOf(handoff), { name: "AmericanMaid Plastics Inc.", domain: null, linkedinUrl: null, source: "signal_handoff", ref: AM_ID });
  const h = harness(BAD_READING, { signals: [row], leadocean: true });
  // The frontend sends no strategy: the planner chooses, with LeadOcean connected too.
  const { r, body, contract, plan: p } = await plan(h, query, { signal_id: AM_ID, strategy: undefined, requested_count: 1 });
  assertEquals(r.status, 200, JSON.stringify(body).slice(0, 600));
  assertEquals(h.modelCalls, [], "the hand-off's own task is not re-read by a model");
  assertEquals(contract!.provenance.model, "deterministic:signal_handoff", "the provenance says no model read it");
  // Unresolved identity: a research requirement, never verified.
  const k = known(contract)!;
  assertEquals([k.companies, k.necessity, k.origin.policy], [["AmericanMaid Plastics Inc."], "required", "signal_handoff"]);
  assertEquals(identityStatusOf(k.companies[0]), "to_resolve");
  assertStringIncludes(k.display.label, "identity to be researched and proven by name");
  // The mandatory ICP is the Brain's, unchanged; the article's industry/region add and satisfy nothing.
  const req = contract!.requirements.filter((x) => x.necessity === "required").map((x) => x.id).sort();
  assert(req.includes("brain:company_size"), `REQUIRED size rule kept: ${req}`);
  assertEquals(contract!.requirements.filter((x) => x.origin.policy === "signal_handoff").map((x) => x.id), ["known_companies"], "the target adds only the company");
  assertEquals(unsupportedOf(contract), []);
  assertEquals(approvability(contract!).ok, true);
  // Planning: the by-name lookup first, the record second; no LeadOcean, no other company search.
  assertEquals(p!.status, "ready");
  assertEquals(p!.steps.map((s) => s.capability), ["apify.company_lookup", "apify.linkedin_company_record"]);
  assertEquals(p!.estimate.leadoceanRecords, 0);
  assert(p!.estimate.apifyUsd > 0 && p!.estimate.apifyUsd <= 0.25, `inside the $0.25 Apify cap: ${p!.estimate.apifyUsd}`);
  assertEquals([h.ap.calls.length, h.loCalls.length], [0, 0], "planning buys nothing");
  assertEquals((body.handoff as { signal_id: string }).signal_id, AM_ID);
});

Deno.test("D2 · the $0.25 Apify cap and the approval are enforced: no approval, a smaller approval, a changed plan, or a lower cap buys nothing", async () => {
  const { row, query } = amHandoff();
  const h = harness(BAD_READING, { signals: [row], byName: { "AmericanMaid Plastics Inc.": [AM] }, leadocean: true });
  const { body, plan: p } = await plan(h, query, { signal_id: AM_ID, strategy: undefined, requested_count: 1 });
  const go = (approval: Record<string, unknown> | undefined, extra: Record<string, unknown> = {}) =>
    handleStrategyRequest(request({ action: "strategy_run", query, signal_id: AM_ID, strategy: undefined, requested_count: 1, ...(approval ? { approval } : {}), ...extra }), h.d);
  const none = await go(undefined);
  assertEquals([none.status, (none.body as { code: string }).code], [400, "approval_missing"]);
  const short = await go({ plan_hash: p!.planHash, apify_usd: p!.estimate.apifyUsd / 2, token: body.approval_token });
  assert(short.status >= 400, `an approval below the plan's Apify worst case is refused: ${short.status} ${JSON.stringify(short.body).slice(0, 200)}`);
  const forged = await go({ plan_hash: "0".repeat(64), apify_usd: p!.estimate.apifyUsd, token: body.approval_token });
  assert(forged.status >= 400, `a plan hash that is not the signed plan is refused: ${forged.status}`);
  assertEquals([h.ap.calls.length, h.loCalls.length, h.written.length], [0, 0, 0], "nothing bought, nothing written");
  // A cap below the plan's worst case: no plan to approve at all.
  const capped = await plan(h, query, { signal_id: AM_ID, strategy: undefined, requested_count: 1, max_apify_usd: p!.estimate.apifyUsd / 2 });
  assert(capped.plan?.status !== "ready", `over the cap is never ready: ${JSON.stringify(capped.body).slice(0, 300)}`);
  assertEquals(h.ap.calls.length, 0);
  // The approved run: spend inside the approval and the cap, one company, no LeadOcean.
  const ok = await go({ plan_hash: p!.planHash, apify_usd: p!.estimate.apifyUsd, token: body.approval_token });
  assertEquals(ok.status, 200, JSON.stringify(ok.body).slice(0, 400));
  const run = ok.body as { spend: { apifyUsd: number; leadoceanRecords: number }; queue: { company: { name: string }; statuses: { qualification: string } }[]; steps: { capability: string; reason: string | null }[] };
  assert(run.spend.apifyUsd <= p!.estimate.apifyUsd + 1e-9 && run.spend.apifyUsd <= 0.25);
  assertEquals([run.spend.leadoceanRecords, h.loCalls.length], [0, 0]);
  assertEquals(h.ap.calls.map((c) => Array.isArray(c.input.searches) ? `lookup:${(c.input.searches as string[]).join("|")}` : "record"), ["lookup:AmericanMaid Plastics Inc.", "record"]);
  assertEquals(run.queue.map((l) => [l.company.name, l.statuses.qualification]), [["AmericanMaid Plastics", "eligible"]]);
});

Deno.test("D3 · two companies share AmericanMaid's name: neither is chosen, nothing qualifies or is written, and the run says why", async () => {
  const { row, query } = amHandoff();
  const h = harness(BAD_READING, { signals: [row], byName: { "AmericanMaid Plastics Inc.": [AM, AM_TWIN] }, leadocean: true });
  const { body, plan: p } = await plan(h, query, { signal_id: AM_ID, strategy: undefined, requested_count: 1 });
  const ran = await run(h, query, p!, body.approval_token, { signal_id: AM_ID, strategy: undefined, requested_count: 1 });
  assertEquals(ran.status, 200, JSON.stringify(ran.body).slice(0, 300));
  const b = ran.body as { queue: unknown[]; review: unknown[]; steps: { capability: string; reason: string | null }[] };
  assertEquals([b.queue.length, b.review.length, h.written.length], [0, 0, 0]);
  assertStringIncludes(b.steps[0].reason ?? "", "is ambiguous: 2 different companies have that name");
  assertStringIncludes(b.steps[0].reason ?? "", "none was chosen");
  assertEquals(h.ap.calls.length, 1, "no record is bought for a company that was not identified");
});

Deno.test("D4 · outside the Brain's REQUIRED ICP: AmericanMaid is identified but never qualified", async () => {
  const { row, query } = amHandoff();
  const BIG = rec("americanmaid-plastics", "AmericanMaid Plastics", "americanmaid.example", { band: [1001, 5000] });
  const h = harness(BAD_READING, { signals: [row], byName: { "AmericanMaid Plastics Inc.": [BIG] }, leadocean: true });
  const { body, plan: p } = await plan(h, query, { signal_id: AM_ID, strategy: undefined, requested_count: 1 });
  const ran = await run(h, query, p!, body.approval_token, { signal_id: AM_ID, strategy: undefined, requested_count: 1 });
  const b = ran.body as { queue: { statuses: { qualification: string } }[]; review: { statuses: { qualification: string } }[] };
  assertEquals([...b.queue, ...b.review].filter((l) => l.statuses.qualification === "eligible").length, 0, "size 1001–5000 fails the REQUIRED 10–200 rule");
});

Deno.test("D5 · a request with anything beyond the hand-off's task is read by the model as usual (with the structured company), and unsupported words still block", async () => {
  const { row } = amHandoff();
  const q = "Qualify AmericanMaid Plastics Inc. as a customer if they sell to hospitals";
  const h = harness(reading({ named: [{ span: "AmericanMaid Plastics Inc.", name: "AmericanMaid Plastics Inc." }], unsupported: [{ span: "if they sell to hospitals" }] }), { signals: [row], leadocean: true });
  const { r, body } = await plan(h, q, { signal_id: AM_ID, strategy: undefined, requested_count: 1 });
  assertEquals(h.modelCalls.length, 1, "the extra words are read");
  assertEquals([r.status, body.status], [422, "not_approvable"], "an unsupported REQUIRED restriction still blocks approval");
  const reasons = (body.reasons as string[]).join(" ");
  assertStringIncludes(reasons, "if they sell to hospitals");
  assertFalse(reasons.includes("AmericanMaid"), `only the restriction blocks; the company and the task do not: ${reasons}`);
  // The same reading as a contract: the structured company is the target, the restriction unsupported.
  const c = contractFromProposal(q, reading({ named: [{ span: "AmericanMaid Plastics Inc.", name: "AmericanMaid Plastics Inc." }], unsupported: [{ span: "if they sell to hospitals" }] }) as never,
    { companies: [structuredCompanyOf(amHandoff().handoff)] }).contract;
  assertEquals([known(c)?.companies, unsupportedOf(c).length], [["AmericanMaid Plastics Inc."], 1]);
  assertEquals(h.ap.calls.length, 0);
});

Deno.test("team rejection: a company asked for by name that the team rejected gets no record purchase, is not saved, and the summary says why", async () => {
  const go = async (rejected: boolean) => {
    const h = harness(reading({ named: HARBOR_NAMED, unsupported: [{ span: "against our ICP" }] }), { byName: { "Harbor Molding Inc.": [HARBOR] } });
    h.d.teamRejections = () => Promise.resolve({ readable: true, of: (c) => rejected && c.domain === "harbormolding.example" ? { at: "2026-12-20T00:00:00.000Z" } : null });
    const p = await plan(h, Q_ICP);
    const r = await run(h, Q_ICP, p.plan!, p.body.approval_token);
    return { h, r, calls: h.ap.calls.filter((c) => c.actor === "apify_linkedin_company_details").length };
  };
  const kept = await go(false), out = await go(true);
  assertEquals([kept.r.status, out.r.status], [200, 200], JSON.stringify(out.r.body).slice(0, 400));
  assertEquals([kept.calls, kept.h.written.length], [2, 1], "control: lookup, record, saved");
  assertEquals([out.calls, out.h.written.length], [1, 0], "only the lookup that found out which company it is");
  assertStringIncludes((out.r.body.outcome as { summary: string }).summary, 'your team marked it "Not a fit"');
});
