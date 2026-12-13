// ATLAS LOCAL INTEGRATED BACKEND — for manual UI acceptance of Company Brain V2 + ATLAS V5 at
// localhost:8080 while ATLAS is NOT installed on Brain TEST (2026-11-28).
//
// What is REAL: the lead-pipeline strategy handler (service.ts) with the production Mission
// Contract wiring (contractModeDeps.ts), planner, budgets, signed approvals, G1–G4, ledger,
// LeadOcean adapter, shared engine and persistRows; and YOUR Company Brain, read from Brain TEST
// AS YOU (your session token, the publishable key, row-level security — read only).
// What is SIMULATED: LeadOcean's answers (a fixed synthetic market, every company "(simulated)",
// .example domains), the model's reading of each walkthrough prompt (recorded: no model call),
// and where results are saved (this process's memory — NOT the hosted Lead Library).
//
// Network: only Brain TEST's REST/auth endpoints, through an allow-listing fetch; anything else
// throws. Nothing is written to Brain TEST. No paid call is possible.
//
//   deno run --allow-read --allow-env --allow-net=127.0.0.1,jekgwafobrzamoupehnn.supabase.co,esm.sh \
//     --no-check scripts/dev/atlas-local/server.ts
//   (env: BRAIN_TEST_PUBLISHABLE_KEY — scripts/test-env/brain-test ui --atlas-local sets it)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { installerEnv as installerProfile } from "../../test-project/brain-test/installerProfile.ts";
import { handleStrategyRequest, parseStrategyRequest, readPipelineFlags, type StrategyDeps } from "../../../supabase/functions/_shared/leadPipeline/service.ts";
import { contractModeDeps } from "../../../supabase/functions/_shared/leadPipeline/contractModeDeps.ts";
import { readFlags } from "../../../supabase/functions/_shared/discoveryProviders/flags.ts";
import { memoryLedger } from "../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import { memoryCheckpointStore } from "../../../supabase/functions/_shared/leadPipeline/checkpoint.ts";
import { leadOceanAdapter } from "../../../supabase/functions/_shared/discoveryProviders/adapters/leadocean.ts";
import { planSigner } from "../../../supabase/functions/_shared/leadPipeline/planToken.ts";
import { persistRows, type LeadStore } from "../../../supabase/functions/_shared/leadPipeline/persistRows.ts";
import { gptContractGenerate, type ContractGenerate } from "../../../supabase/functions/_shared/missionContract/gptInterpreter.ts";
import { loPage, loPerson, mockFetch, noSleep, type Synthetic } from "../../../tests/edge-functions/_shared/discoveryProviders/fixtures.ts";

export const REF = "jekgwafobrzamoupehnn";
export const BRAIN_TEST_URL = `https://${REF}.supabase.co`;
const PORT = Number(Deno.env.get("ATLAS_LOCAL_PORT") ?? 8787);

// ── Only Brain TEST is reachable; providers and models are not ──────────────
const realFetch = globalThis.fetch.bind(globalThis);
export const brainTestFetch: typeof fetch = (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.origin !== BRAIN_TEST_URL) return Promise.reject(new Error(`atlas-local: refused network call to ${url.origin}`));
  return realFetch(input, init);
};
globalThis.fetch = (() => { throw new Error("atlas-local: no provider or model call is possible here"); }) as typeof fetch;

// ── The installer's flag profile (the same file the hosted install uses) ────
const INSTALLER = await Deno.readTextFile(new URL("../../test-project/brain-test/install-atlas-v5.sh", import.meta.url));
export function installerEnv(ws: string): Record<string, string> {
  // SIMULATED LeadOcean only: `terms` lets the simulated connection be used. It is NOT a
  // confirmation of LeadOcean's commercial terms, and is never set on Brain TEST by this tool.
  return installerProfile(INSTALLER, { discovery: ws, terms: true });
}

// ── Recorded readings of the walkthrough prompts (no model call) ────────────
const reading = (u: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  understanding: { roles: [], role_match: "any", places: [], industries: [], signals: [], signal_logic: "all", ambiguities: [], unsupported: [], ...u },
  signal_windows: [], deliverable: { entity: "company", count: 5, count_span: "5", person_roles: [] }, company_size: null, funding_stages: [], forbid_broadening: [], ...over,
});
export interface Prompt { name: string; description: string; query: string; requestedCount: number; answer: unknown }
export const PROMPTS: Prompt[] = [
  { name: "brain-icp", description: "No targeting in the request: everything comes from your Company Brain.", query: "Find 5 companies we should sell to.", requestedCount: 5, answer: reading() },
  // The first real LeadOcean pilot's wording (ATLAS final acceptance, 2026-12-03), read the way the live
  // model reads it: industries joined by "or", B2B, US HQ and the size REQUIRED; the signals preferred.
  { name: "northwind-pilot", description: "The real-pilot request: US B2B manufacturing or distribution, 10–200 employees, preferably expanding, funded or hiring.",
    query: "Find 5 US B2B manufacturing or distribution companies with 10–200 employees, preferably showing expansion, funding or hiring activity.", requestedCount: 5,
    answer: reading({ places: [{ span: "US", place: "united states", other_place: null, scope: "headquarters", necessity: "required" }],
      industries: [{ span: "B2B", industry: "B2B", necessity: "required" }, { span: "manufacturing", industry: "manufacturing", necessity: "required" }, { span: "distribution", industry: "distribution", necessity: "required" }],
      signals: [{ span: "expansion", kind: "expansion", necessity: "preferred" }, { span: "funding", kind: "funding", necessity: "preferred" }, { span: "hiring activity", kind: "hiring", necessity: "preferred" }], signal_logic: "any" },
      { company_size: { min: 10, max: 200, necessity: "required", span: "10–200 employees" } }) },
  // The owner's ATLAS acceptance wording (2026-12-03), read as the live model reads it: "matching our Company
  // Brain" filed as an unsupported item (finding B), the signals preferred, LeadOcean named by the user.
  { name: "owner-atlas-plan", description: "The owner's acceptance request: @ATLAS, matching our Company Brain, LeadOcean only, do not execute.",
    query: "@ATLAS Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare a discovery plan using LeadOcean only. Do not execute it yet.", requestedCount: 5,
    answer: reading({ places: [{ span: "US", place: "united states", other_place: null, scope: "headquarters", necessity: "required" }],
      industries: [{ span: "manufacturing", industry: "manufacturing", necessity: "required" }],
      signals: [{ span: "expansion", kind: "expansion", necessity: "preferred" }, { span: "hiring activity", kind: "hiring", necessity: "preferred" }], signal_logic: "any",
      unsupported: [{ span: "matching our Company Brain", why: "no field for the company's own targeting profile" }] },
      { company_size: { min: 10, max: 200, necessity: "required", span: "10–200 employees" } }) },
  { name: "explicit", description: "The request names industry, country and size: those win; the Brain's are listed as not applied.",
    query: "Find 5 logistics companies in Canada with 50-100 employees.", requestedCount: 5,
    answer: reading({ places: [{ span: "in Canada", place: "canada", other_place: null, scope: "headquarters", necessity: "required" }],
      industries: [{ span: "logistics", industry: "Logistics", necessity: "required" }] }, { company_size: { min: 50, max: 100, necessity: "required", span: "50-100 employees" } }) },
  { name: "hiring", description: "A hiring signal LeadOcean cannot check: planned, labelled as unverified.",
    query: "Find 5 US companies hiring Account Executives.", requestedCount: 5,
    answer: reading({ roles: [{ span: "Account Executives", title: "account_executive", family: null, relation: "required" }],
      places: [{ span: "US", place: "united states", other_place: null, scope: "headquarters", necessity: "required" }],
      signals: [{ span: "hiring Account Executives", kind: "hiring", necessity: "required" }] }) },
  { name: "crypto-conflict", description: "Asks for an industry your Brain excludes (if a Crypto exclusion exists): a question, never a silent winner.",
    query: "Find 5 crypto companies.", requestedCount: 5,
    answer: reading({ industries: [{ span: "crypto", industry: "Crypto", necessity: "required" }] }) },
];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export function promptFor(query: string, scenario: string | null): Prompt | null {
  return PROMPTS.find((p) => p.name === scenario && norm(p.query) === norm(query)) ?? PROMPTS.find((p) => norm(p.query) === norm(query)) ?? null;
}
const recorded = (p: Prompt | null): ContractGenerate => () => p
  ? Promise.resolve({ ok: true as const, value: p.answer, model: "recorded (no model call)" })
  : LIVE ? liveGenerate() : Promise.resolve({ ok: false as const, code: `simulated backend: this prompt has no recorded reading (no model call is made). Use one of: ${PROMPTS.map((x) => `"${x.query}"`).join(" · ")}` });

// ── OPT-IN LIVE INTERPRETATION (any natural-language request) ───────────────
// OFF unless BOTH are set at launch: ATLAS_LOCAL_INTERPRET=live and ATLAS_LOCAL_OPENAI_KEY (the
// owner's own key, never printed). Recorded prompts still use their recorded reading. Each live
// reading is ONE contract-interpretation call through the deployed interpreter (gptContractGenerate),
// counted against a hard cap per process (ATLAS_LOCAL_MODEL_CALL_CAP, default 10, max 25); at the cap
// it refuses. Only api.openai.com is added to the network allow-list; providers stay simulated.
const LIVE = Deno.env.get("ATLAS_LOCAL_INTERPRET") === "live" && !!Deno.env.get("ATLAS_LOCAL_OPENAI_KEY");
const CAP = Math.min(25, Math.max(1, Number(Deno.env.get("ATLAS_LOCAL_MODEL_CALL_CAP") ?? 10) || 10));
export const liveUsage = { calls: 0, cap: CAP };
function liveGenerate(): Promise<Awaited<ReturnType<ContractGenerate>>> {
  return (async () => {
    if (liveUsage.calls >= CAP) return { ok: false as const, code: `live interpretation cap reached (${CAP} model calls this session); restart to reset` };
    liveUsage.calls++;
    return await gptContractGenerate({
      readEnv: (k) => (k === "OPENAI_API_KEY" ? Deno.env.get("ATLAS_LOCAL_OPENAI_KEY") : k === "OPENAI_BASE_URL" ? undefined : Deno.env.get(k)),
      fetch: (url, init) => (new URL(url).origin === "https://api.openai.com" ? realFetch(url, init) : Promise.reject(new Error(`atlas-local: refused model call to ${url}`))) as never,
    })(lastQuery.value);
  })();
}
const lastQuery = { value: "" };

// ── Simulated LeadOcean market ──────────────────────────────────────────────
export const MARKET: Synthetic[] = [
  { id: "s1", name: "Ada Ops", title: "Director of Operations", company: "Lakeside Fabrication (simulated)", domain: "lakesidefab.example", industry: "Machinery Manufacturing", employees: 120 },
  { id: "s2", name: "Ben Ward", title: "VP Operations", company: "Prairie Freight Supply (simulated)", domain: "prairiefreight.example", industry: "Wholesale Distribution", employees: 80 },
  { id: "s3", name: "Cy Coin", title: "COO", company: "Coinvault (simulated)", domain: "coinvault.example", industry: "Cryptocurrency", employees: 60 },
  { id: "s4", name: "Di Key", title: "Head of Operations", company: "Keystone Cryptography (simulated)", domain: "keystonecrypto.example", industry: "Cryptography and Security", employees: 45 },
  { id: "s5", name: "Ed Blank", title: "Operations Director", company: "Unlabelled Works (simulated)", domain: "unlabelled.example", employees: 30 },
  { id: "s6", name: "Flo Line", title: "Operations Manager", company: "Lakeside Fabrication Inc. (simulated)", domain: "WWW.LakesideFab.example", industry: "Machinery Manufacturing", employees: 120 },
  { id: "s7", name: "Gus Mall", title: "Founder", company: "Brightway Stores (simulated)", domain: "brightway.example", industry: "Consumer Retail", employees: 150 },
];

// ── Per-workspace simulated stores (this process only) ──────────────────────
function leadTables() {
  type T = Record<string, unknown> & { id: string; workspace_id: string };
  const accounts: T[] = [], contacts: T[] = [], leads: T[] = [];
  const ins = (t: T[], r: Record<string, unknown>) => { const x = { id: crypto.randomUUID(), ...r } as T; t.push(x); return Promise.resolve({ id: x.id }); };
  const store: LeadStore = {
    findAccountByDomain: (ws, d) => Promise.resolve((accounts.find((a) => a.workspace_id === ws && a.domain === d) ?? null) as never),
    findAccountByName: (ws, n) => Promise.resolve((accounts.find((a) => a.workspace_id === ws && a.name === n) ?? null) as never),
    insertAccount: (r) => accounts.some((a) => a.workspace_id === r.workspace_id && a.name === r.name) ? Promise.resolve({ conflict: true as const }) : ins(accounts, r),
    updateAccount: (i, p) => { Object.assign(accounts.find((a) => a.id === i)!, p); return Promise.resolve(); },
    findContactByLinkedin: (ws, u) => Promise.resolve((contacts.find((c) => c.workspace_id === ws && c.linkedin_url === u) ?? null) as never),
    insertContact: (r) => ins(contacts, r),
    updateContact: (i, p) => { Object.assign(contacts.find((c) => c.id === i)!, p); return Promise.resolve(); },
    findLeadById: (ws, i) => Promise.resolve((leads.find((l) => l.workspace_id === ws && l.id === i) ?? null) as never),
    findPipelineLeadForAccount: (ws, a, t) => Promise.resolve((leads.find((l) => l.workspace_id === ws && l.account_id === a && l.lead_type === t) ?? null) as never),
    insertLead: (r) => ins(leads, r),
    updateLead: (i, p) => { Object.assign(leads.find((l) => l.id === i)!, p); return Promise.resolve(); },
  };
  return { store, accounts, contacts, leads };
}
const SIGNER = await planSigner(crypto.randomUUID() + crypto.randomUUID());
const state = new Map<string, { ledger: ReturnType<typeof memoryLedger>; checkpoints: ReturnType<typeof memoryCheckpointStore>; tables: ReturnType<typeof leadTables>; loCalls: number }>();
const stateFor = (ws: string) => { if (!state.has(ws)) state.set(ws, { ledger: memoryLedger(), checkpoints: memoryCheckpointStore(), tables: leadTables(), loCalls: 0 }); return state.get(ws)!; };

// ── Who is asking: your session, checked by Brain TEST itself ───────────────
export type DbFactory = (token: string) => { db: unknown; userId: () => Promise<string | null> };
export const brainTestDb = (key: string): DbFactory => (token) => {
  const db = createClient(BRAIN_TEST_URL, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` }, fetch: brainTestFetch } });
  return { db, userId: async () => (await db.auth.getUser(token)).data.user?.id ?? null };
};

export async function handle(req: Request, dbFor: DbFactory): Promise<{ status: number; body: Record<string, unknown> }> {
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname === "/scenarios") {
    return { status: 200, body: { default: PROMPTS[0].name, simulated: true, scenarios: PROMPTS.map(({ name, description, query, requestedCount }) => ({ name, description, query, requestedCount })) } };
  }
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (req.method === "GET" && url.pathname === "/results") {
    const ws = url.searchParams.get("workspace_id") ?? "";
    if (!token) return { status: 401, body: { error: "sign in required" } };
    const s = state.get(ws);
    return { status: 200, body: { simulated: true, note: "Saved in the local simulated backend only — not in the hosted Lead Library.", accounts: s?.tables.accounts ?? [], leads: s?.tables.leads ?? [], contacts: s?.tables.contacts ?? [] } };
  }
  if (req.method === "POST" && url.pathname === "/reset") { state.clear(); return { status: 200, body: { reset: true } }; }
  if (req.method !== "POST" || url.pathname !== "/lead-pipeline") return { status: 404, body: { error: "not found" } };
  if (!token) return { status: 401, body: { error: "sign in required: open the app signed in to Brain TEST" } };
  let raw: Record<string, unknown>;
  try { raw = await req.json(); } catch { return { status: 400, body: { error: "invalid body" } }; }
  // Overlay controls: "Another workspace" asks for a workspace you are not in (must be refused);
  // "Run 25 h later" moves only the RUN's clock, so the plan's approval has expired.
  if (req.headers.get("x-atlas-workspace") === "other") raw = { ...raw, workspace_id: "00000000-0000-4000-8000-0000000000ff" };
  const clockHours = Number(req.headers.get("x-atlas-clock-hours") ?? 0) || 0;
  const parsed = parseStrategyRequest(raw);
  if (!parsed) return { status: 400, body: { error: "invalid request" } };
  const { db, userId } = dbFor(token);
  const uid = await userId().catch(() => null);
  if (!uid) return { status: 401, body: { error: "your Brain TEST session is not valid; sign in again" } };
  const ws = parsed.workspaceId;
  const env = installerEnv(ws);
  const s = stateFor(ws);
  const prompt = promptFor(parsed.query, req.headers.get("x-atlas-scenario"));
  const lo = mockFetch({ "POST /v1/search": [{ body: loPage(MARKET.map(loPerson)) }] });
  const d = {
    userId: uid, flags: readPipelineFlags((k) => env[k]), discoveryFlags: readFlags((k) => env[k]),
    store: {
      // Membership as Brain TEST reports it to you (RLS).
      memberRole: async (u: string, w: string) => {
        const { data } = await (db as ReturnType<typeof createClient>).from("workspace_members").select("role").eq("workspace_id", w).eq("user_id", u).maybeSingle();
        return (data as { role?: string } | null)?.role ?? null;
      },
      list: () => Promise.resolve([{ provider: "leadocean", status: "connected", usage: { remaining: 955, restrictions: [] } }]),
      secret: (_w: string, p: string) => Promise.resolve(p === "leadocean" ? "simulated-leadocean-key" : null),
    } as never,
    ledger: s.ledger, checkpoints: s.checkpoints, loadExisting: () => Promise.resolve([]),
    leadoceanFor: () => ({ adapter: leadOceanAdapter({ apiKey: "simulated", fetch: lo.fetch, sleep: noSleep }), deps: null as never }),
    // No Apify connection in the local rehearsal: no Apify client is ever built.
    apifyFor: () => { throw new Error("no Apify connection in the local rehearsal"); },
    persist: (rows) => persistRows(s.tables.store, rows).then(() => undefined),
    ...contractModeDeps(db, recorded(prompt)),
    signer: SIGNER, advisor: null,
    ...(clockHours ? { now: () => new Date(Date.now() + clockHours * 3_600_000) } : {}),
  } as StrategyDeps;
  lastQuery.value = parsed.query;
  const before = liveUsage.calls;
  const r = await handleStrategyRequest(parsed, d);
  s.loCalls += lo.calls.length;
  const model = prompt ? "recorded reading (no model call)" : liveUsage.calls > before ? `live GPT reading (${liveUsage.calls} of ${CAP} model calls this session)` : LIVE ? "live mode (no model call for this request)" : "none";
  return { status: r.status, body: { ...r.body, simulated: { leadocean: "simulated answers (no real search, no credits)", model, saved: "local backend only (not the hosted Lead Library)", leadoceanCalls: s.loCalls } } };
}

const cors = (origin: string | null) => ({
  "access-control-allow-origin": origin && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin) ? origin : "http://localhost:8080",
  "access-control-allow-headers": "content-type, authorization, x-atlas-scenario, x-atlas-clock-hours, x-atlas-workspace",
  "access-control-allow-methods": "GET, POST, OPTIONS",
});

if (import.meta.main) {
  const key = Deno.env.get("BRAIN_TEST_PUBLISHABLE_KEY") ?? "";
  if (!/^(sb_publishable_|eyJ)/.test(key)) { console.error("atlas-local: BRAIN_TEST_PUBLISHABLE_KEY is missing (run through: scripts/test-env/brain-test ui --atlas-local)"); Deno.exit(2); }
  const dbFor = brainTestDb(key);
  console.log(`atlas-local: http://127.0.0.1:${PORT} — real ATLAS handler, your Brain TEST Brain (read only), SIMULATED LeadOcean, ${LIVE ? `LIVE interpretation for unrecorded requests (cap ${CAP} model calls)` : "recorded readings only (no model call)"}, local results`);
  Deno.serve({ hostname: "127.0.0.1", port: PORT }, async (req) => {
    const origin = req.headers.get("origin");
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    try {
      const r = await handle(req, dbFor);
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json", ...cors(origin) } });
    } catch (e) {
      console.error("atlas-local:", e);
      return new Response(JSON.stringify({ error: `local backend error: ${(e as Error).message}` }), { status: 500, headers: { "content-type": "application/json", ...cors(origin) } });
    }
  });
}
