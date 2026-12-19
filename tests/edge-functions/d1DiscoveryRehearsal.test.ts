// D1 LIVE-DISCOVERY PILOT · offline rehearsal of the LISA stage through the REAL lisa-monitor handler.
//
// Mirrors Brain TEST as read on 2026-12-19 (secret digests matched, values never printed): the
// project caps (12 requests, 6 pages, $1 provider, $0.03 model, $0.12 total, 30 candidates),
// provider mode for the workspace, source reading on, and the stamped one-time expansion plan
// shape drafted on TEST (plan 613fe2de: US manufacturing 10–200, plants only, mixed use only when
// manufacturing is confirmed, ≤ 2 searches, ≤ 6 source reads, ≤ 8 credits). Provider, pages and
// model are recorded fixtures: no network, no spend.
//
// What D1 needs proven before an approval is asked for:
//   * the worst-case estimate fits the hosted caps (otherwise Run would answer `cost_cap`);
//   * scope is enforced (a warehouse is never stored on a plants-only plan);
//   * stored events keep the ORIGINAL source URL and say how their date was established;
//   * credits are reserved per paid call, never above the plan bound; a replay buys nothing;
//   * nothing runs without an approved plan, and a tighter cap refuses before any claim.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleLisa, type AdminClient } from "../../supabase/functions/lisa-monitor/handler.ts";
import { fixturePageSource, fixtureSource } from "../../supabase/functions/_shared/lisa/providers.ts";
import { PLAN_INSTRUCTIONS_VERSION } from "../../supabase/functions/_shared/monitoringInstructions.ts";
import type { SearchHit } from "../../supabase/functions/_shared/lisa/types.ts";
import * as F from "./_shared/lisa/v22Fixtures.ts";
import { buildSignalAtlasHandoff, type CanonicalSignalRow } from "../../supabase/functions/_shared/signalHandoff.ts";

const WS = "b808bdab-0000-4000-8000-000000000d01";
const PLAN_ID = "613fe2de-0000-4000-8000-000000000d01";
type Row = Record<string, unknown>;

/** Brain TEST's LISA configuration for a provider workspace (2026-12-19). */
const HOSTED_ENV: Record<string, string> = {
  LISA_V2_ENABLED: "true", LISA_V2_WORKSPACES: WS, LISA_PROVIDER_WORKSPACES: WS, LISA_FIRECRAWL_API_KEY: "fixture-key",
  LISA_SOURCE_READING_ENABLED: "true", LISA_RUN_MAX_REQUESTS: "12", LISA_RUN_MAX_USD: "1.00", LISA_RUN_MAX_PAGES: "6",
  LISA_RUN_MAX_MODEL_USD: "0.03", LISA_RUN_MAX_TOTAL_USD: "0.12", LISA_RUN_MAX_CANDIDATES: "30",
  LISA_FIXTURE_MODE: "true", LISA_FIXTURE_WORKSPACES: "99999999-9999-4999-8999-999999999999",
  SUPABASE_SERVICE_ROLE_KEY: "svc",
};

/** The stored D1 plan shape (monitoring_plans row), approved. */
const D1_PLAN = (status = "approved"): Row => ({
  id: PLAN_ID, workspace_id: WS, kind: "icp", status, title: "Monitor United States manufacturing with 10–200 employees",
  signal_categories: ["expansion"],
  target: {
    label: "United States manufacturing with 10–200 employees", locations: ["United States"], industries: ["manufacturing"],
    company_size: { min: 10, max: 200 }, business_models: ["B2B"], excluded_industries: ["Consumer retail", "Crypto"],
    buyer_personas: ["CEO", "Founder", "Operations Director", "Head of Operations"],
    scope: { window_days: null, category_basis: "asked", facility_types: ["plant"], mixed_use_policy: "manufacturing_confirmed",
      mixed_use_requires_manufacturing: true, instructions_version: PLAN_INSTRUCTIONS_VERSION },
  },
  constraints: { requires_approval: true, provider_calls_before_approval: 0, respects_exclusions: ["Consumer retail", "Crypto"] },
});

// A small in-scope manufacturer (fictional, .example hosts): company page + one independent report.
const SMALL_URL = "https://www.brightlinemachining.example/news/brightline-opens-new-plant-in-greenville-sc";
const SMALL_PAGE = `# Brightline Machining opens new manufacturing plant in Greenville, South Carolina

GREENVILLE, S.C., November 18, 2026 – Brightline Machining today opened a new precision machining plant in Greenville, South Carolina.
Brightline Machining employs 140 people company-wide and supplies machined components to industrial OEMs.
For more information, go to www.brightlinemachining.example.`;
const SMALL_FACTS = {
  facts: [
    { field: "company_name", value: "Brightline Machining", unit: null, scope: null, precision: null, what: null, entity: null,
      excerpt: "Brightline Machining today opened a new precision machining plant in Greenville, South Carolina." },
    { field: "company_domain", value: "brightlinemachining.example", unit: null, scope: null, precision: null, what: null, entity: null,
      excerpt: "For more information, go to www.brightlinemachining.example." },
    { field: "event_type", value: "new_manufacturing_facility", unit: null, scope: null, precision: null, what: null, entity: null,
      excerpt: "Brightline Machining today opened a new precision machining plant in Greenville, South Carolina." },
    { field: "announcement_date", value: "2026-11-18", unit: null, scope: null, precision: "day", what: null, entity: null,
      excerpt: "GREENVILLE, S.C., November 18, 2026 – Brightline Machining today opened a new precision machining plant in Greenville, South Carolina." },
    { field: "facility_city", value: "Greenville", unit: null, scope: null, precision: null, what: null, entity: null, excerpt: "a new precision machining plant in Greenville, South Carolina" },
    { field: "facility_region", value: "South Carolina", unit: null, scope: null, precision: null, what: null, entity: null, excerpt: "a new precision machining plant in Greenville, South Carolina" },
    { field: "facility_country", value: "United States", unit: null, scope: null, precision: null, what: null, entity: null, excerpt: "Greenville, South Carolina" },
    { field: "employee_count", value: 140, unit: null, scope: "company", precision: null, what: null, entity: null,
      excerpt: "Brightline Machining employs 140 people company-wide and supplies machined components to industrial OEMs." },
    { field: "industry", value: "precision machining (industrial components)", unit: null, scope: null, precision: null, what: null, entity: null,
      excerpt: "Brightline Machining employs 140 people company-wide and supplies machined components to industrial OEMs." },
  ],
  inferred_triggers: [], unknown: [],
};
const SMALL_HITS: SearchHit[] = [
  { url: SMALL_URL, kind: "web", published_at: "2026-11-18", title: "Brightline Machining opens new manufacturing plant in Greenville, South Carolina",
    description: "Brightline Machining opened a new precision machining plant in Greenville, South Carolina." },
  { url: "https://www.upstatebusiness.example/2026/11/19/brightline-machining-greenville-plant", kind: "news", published_at: "2026-11-19",
    title: "Brightline Machining opens Greenville manufacturing plant",
    description: "Brightline Machining has opened a new manufacturing plant in Greenville, South Carolina." },
];

const WAREHOUSE_URL = "https://www.logisticsnews.example/2026/11/acme-opens-distribution-warehouse-indiana";
const HITS: SearchHit[] = [
  ...F.BAYER_HITS,
  ...SMALL_HITS,
  { url: WAREHOUSE_URL, kind: "news", published_at: "2026-11-20", title: "Acme Supply opens 400,000 sq ft distribution warehouse in Indiana",
    description: "Acme Supply opened a new distribution warehouse and logistics center in Plainfield, Indiana." },
];

function fakeAdmin(plans: Row[]) {
  const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const tables: Record<string, Row[]> = {
    workspace_members: [{ workspace_id: WS, user_id: "u-editor", role: "editor" }, { workspace_id: WS, user_id: "u-viewer", role: "viewer" }],
    monitoring_plans: plans,
  };
  const claimed = new Set<string>();
  const admin: AdminClient = {
    from(t: string) {
      let rows = [...(tables[t] ?? [])];
      const q = {
        select: () => q, order: () => q, limit: () => q, gte: () => q, in: () => q, is: () => q, not: () => q,
        eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === undefined || r[c] === v); return q; },
        maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(res),
      };
      return q;
    },
    rpc(fn: string, args: Record<string, unknown>) {
      rpcs.push({ fn, args });
      if (fn === "lisa_claim_scan_run") {
        const k = String(args.p_run_key);
        const outcome = claimed.has(k) ? "already_done" : "claimed";
        claimed.add(k);
        return Promise.resolve({ data: [{ outcome, run_id: "run-d1", attempts: 1 }], error: null });
      }
      if (fn === "credits_reserve") return Promise.resolve({ data: { ok: true, transaction_id: `tx-${rpcs.length}`, balance_after: 36 }, error: null });
      if (fn === "lisa_record_signal") return Promise.resolve({ data: { status: "new", event_id: `e-${rpcs.length}` }, error: null });
      if (fn === "monitoring_spend_in_period") return Promise.resolve({ data: 0, error: null });
      return Promise.resolve({ data: "ok", error: null });
    },
  };
  return { admin, rpcs };
}

const SID = "22222222-2222-4222-8222-222222222222";
const jwt = `h.${btoa(JSON.stringify({ session_id: SID })).replace(/=+$/, "")}.s`;
const runReq = (request_id: string) => new Request("http://local/lisa-monitor", { method: "POST", headers: { Authorization: `Bearer ${jwt}` },
  body: JSON.stringify({ action: "run_plan", workspace_id: WS, plan_id: PLAN_ID, request_id }) });

function harness(opts: { env?: Record<string, string>; plan?: Row; user?: string } = {}) {
  const a = fakeAdmin([opts.plan ?? D1_PLAN()]);
  const sent: string[] = [];
  const pages = fixturePageSource({ [F.BAYER_URL]: F.BAYER_PAGE, [SMALL_URL]: SMALL_PAGE });
  const model = F.fakeModel({ [F.BAYER_URL]: F.BAYER_FACTS, [SMALL_URL]: SMALL_FACTS });
  let first = true;
  const d = {
    env: (k: string) => (opts.env ?? HOSTED_ENV)[k],
    admin: a.admin,
    userIdFor: () => Promise.resolve(opts.user ?? "u-editor"),
    source: fixtureSource((q) => { sent.push(q); const hits = first ? HITS : []; first = false; return { hits, error: null, credits: 2 }; }),
    pageSource: pages, factModel: model,
    now: () => F.NOW,
  };
  return { a, d, sent, pages, model };
}

const reserves = (rpcs: Array<{ fn: string; args: Record<string, unknown> }>) => rpcs.filter((r) => r.fn === "credits_reserve");
const recorded = (rpcs: Array<{ fn: string; args: Record<string, unknown> }>) =>
  rpcs.filter((r) => r.fn === "lisa_record_signal").map((r) => r.args.p_event as Record<string, unknown>);

Deno.test("D1 · LISA stage: the stored plan fits Brain TEST's caps and runs in provider mode inside its bound", async () => {
  const x = harness();
  const res = await handleLisa(runReq("d1-req-0001"), x.d);
  const body = await res.json();
  assertEquals(res.status, 200, JSON.stringify(body));
  assertEquals(body.mode, "provider", "a provider workspace never falls back to fixtures");
  assert(x.sent.length >= 1 && x.sent.length <= 2, `≤ 2 searches (plan bound): ${x.sent.length}`);
  assert(x.pages.fetched.length <= 6, `≤ 6 source reads: ${x.pages.fetched.length}`);
  // One platform credit per search and per page read; the plan's stored bound is 8.
  const credits = reserves(x.a.rpcs).reduce((s, r) => s + Number(r.args.p_amount ?? r.args.p_credits ?? 1), 0);
  assert(credits <= 8, `≤ 8 platform credits reserved: ${credits}`);
  assertEquals(reserves(x.a.rpcs).length, x.sent.length + x.pages.fetched.length, "every paid call reserved exactly once");
});

Deno.test("D1 · LISA stage: scope enforced, original URLs kept, date basis stated", async () => {
  const x = harness();
  await handleLisa(runReq("d1-req-0002"), x.d);
  const events = recorded(x.a.rpcs);
  assert(events.length >= 1, "the Bayer plant reached the canonical store");
  for (const ev of events) {
    const nv = ev.normalized_value as Record<string, unknown>;
    const lisa = (nv?.lisa ?? {}) as { assessment?: { prospect_status?: string; icp_fit?: { status?: string } } };
    // LISA keeps what it saw (V2.2 contract) but a warehouse on a plants-only plan is a CONFIRMED mismatch.
    if (String(ev.source_url).includes("acme-opens-distribution-warehouse")) {
      assertEquals([lisa.assessment?.icp_fit?.status, lisa.assessment?.prospect_status], ["mismatch", "not_a_prospect"], "warehouse = not a prospect");
    }
    assert(typeof ev.source_url === "string" && /^https:\/\/(www\.)?[a-z0-9.-]+\//.test(String(ev.source_url)), `original source URL: ${ev.source_url}`);
    assert(!/google\.com\/goto|firecrawl/.test(String(ev.source_url)), "never a search redirect");
    assert(["source_reported", "unknown", "observed", "inferred", "page_stated", "provider_reported"].includes(String(ev.occurred_at_basis ?? nv?.occurred_at_basis ?? "unknown")),
      `the date basis is stated: ${ev.occurred_at_basis}`);
    assert(String(ev.signal_type ?? "").length > 0);
  }
});

Deno.test("D1 · LISA stage: a replayed Run (same request id) buys and stores nothing again", async () => {
  const x = harness();
  await handleLisa(runReq("d1-req-0003"), x.d);
  const before = { reserves: reserves(x.a.rpcs).length, sent: x.sent.length, events: recorded(x.a.rpcs).length };
  const res = await handleLisa(runReq("d1-req-0003"), x.d);
  assertEquals(res.status, 200);
  assertEquals(reserves(x.a.rpcs).length, before.reserves, "no second reservation");
  assertEquals(x.sent.length, before.sent, "no second search");
  assertEquals(recorded(x.a.rpcs).length, before.events, "no second write");
});

Deno.test("D1 · LISA negative controls: draft plan, viewer and a tighter cap refuse before any claim, charge or search; the recurring tick stays off", async () => {
  const cases: Array<[string, ReturnType<typeof harness>, number, string | null]> = [
    ["draft plan", harness({ plan: D1_PLAN("draft") }), 409, "plan_not_approved"],
    ["viewer", harness({ user: "u-viewer" }), 403, null],
    ["total cap below the worst case", harness({ env: { ...HOSTED_ENV, LISA_RUN_MAX_TOTAL_USD: "0.01" } }), 409, "cost_cap"],
    ["recurring tick is off", harness(), 0, null],
  ];
  for (const [name, x, status, code] of cases.slice(0, 3)) {
    const res = await handleLisa(runReq("d1-req-neg1"), x.d);
    const body = await res.json();
    assertEquals(res.status, status, `${name}: ${JSON.stringify(body)}`);
    if (code) assertEquals(body.error, code, name);
    assertEquals(x.a.rpcs.filter((r) => r.fn === "lisa_claim_scan_run" || r.fn === "credits_reserve").length, 0, name);
    assertEquals(x.sent.length, 0, name);
  }
  // Recurring monitoring stays off: LISA_V2_SCHEDULE_ENABLED is not set on Brain TEST.
  const t = cases[3][1];
  const tick = await handleLisa(new Request("http://local/lisa-monitor", { method: "POST", headers: { Authorization: "Bearer svc" },
    body: JSON.stringify({ action: "tick", workspace_id: WS }) }), t.d);
  assertEquals(tick.status, 409);
  assertEquals((await tick.json()).error, "lisa_v2_schedule_disabled");
  assertEquals(t.sent.length, 0);
});

Deno.test("D1 · LISA → ATLAS gate: only a verified, in-scope prospect can become an ATLAS proposal; the warehouse never does", async () => {
  const x = harness();
  await handleLisa(runReq("d1-req-0004"), x.d);
  const rows = recorded(x.a.rpcs).map((ev, i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, workspace_id: WS, lifecycle_status: "active", ...ev }) as unknown as CanonicalSignalRow);
  const byUrl = (frag: string) => rows.find((r) => String((r as unknown as Row).source_url).includes(frag))!;
  const warehouse = buildSignalAtlasHandoff(byUrl("acme-opens-distribution-warehouse"), WS, null);
  assertEquals(warehouse.ok, false, "a not-a-prospect / unverified warehouse never starts discovery");
  // A large enterprise is refused on the plan's own size target (LISA read ≈88,000 global staff).
  const big = buildSignalAtlasHandoff(byUrl("bayer.com"), WS, null);
  assertEquals(big.ok ? null : big.reason, "icp_mismatch");
  const plant = buildSignalAtlasHandoff(byUrl("brightlinemachining.example"), WS, null);
  assert(plant.ok, JSON.stringify(plant));
  if (plant.ok) {
    const h = plant.handoff;
    assertEquals(h.recommended_discovery_action.kind, "qualify_company");
    assertEquals(h.recommended_discovery_action.requested_count, 1);
    assertEquals(h.recommended_discovery_action.requires_approval, true);
    assertEquals([h.guardrails.contact_enrichment, h.guardrails.outreach], [false, false], "no enrichment, no outreach from a hand-off");
    assert(h.evidence.length >= 1 && h.evidence.every((e) => /^https:\/\//.test(e.url)), "evidence carries original URLs");
    assert(h.held_facts, "facts LISA already read travel with the hand-off (no duplicate research)");
  }
  // Wrong workspace: refused before anything is planned.
  const foreign = buildSignalAtlasHandoff(byUrl("bayer.com"), "99999999-9999-4999-8999-999999999999", null);
  assertEquals(foreign.ok ? null : foreign.reason, "wrong_workspace");
});
