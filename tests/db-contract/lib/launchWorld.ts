// THE WORLD THE LAUNCH TESTS SHARE: every edge function's own entry point on real Postgres, with invented news, companies
// and model answers. A test sets `world` and then acts as a person would. A request to any host that is not invented here
// is refused and recorded; `paid()` fails on it. Used by customerJourney and launchScenarios.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { captured, restoreServe } from "./captureServe.ts";
import "../../../supabase/functions/generate-company-brain-draft/index.ts";
import "../../../supabase/functions/lisa-monitor/index.ts";
import "../../../supabase/functions/agent-collaboration/index.ts";
import "../../../supabase/functions/lead-pipeline/index.ts";
import "../../../supabase/functions/content-review/index.ts";
import { as, type Person, person } from "./brainMemory.ts";
import { mintJwt, REST_URL, sql } from "./harness.ts";
import { ACTOR_BUILDS } from "../../../supabase/functions/_shared/leadPipeline/actorBuilds.ts";
import { loadOrionEvidenceDigest } from "../../../supabase/functions/_shared/orionEvidenceContext.ts";
import { fakeApify } from "../../../scripts/dev/atlas-sim/fakeApifyAsync.ts";
import { type CompanyRecord, RECORD_PRICING } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";

export const [brainFn, lisaFn, collabFn, atlasFn, contentFn] = captured;
restoreServe();
export const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
export const US = (text: string) => ({ text, country: "United States of America" });

export interface NewsItem { url: string; title: string; description: string; date: string }
/** One invented company: its LinkedIn record, its own front page (null = no site answers), and how the model reads that page. */
export interface WorldCompany { record: CompanyRecord; site: string | null; reads: "b2b_service" | "b2b_software" | "consumer" | "unknown" }
export const world: { news: NewsItem[]; companies: WorldCompany[] } = { news: [], companies: [] };
const hostOf = (c: WorldCompany) => { const w = (c.record as { website?: string }).website; return w ? new URL(w).host : null; };

/** The language model is invented too: it reads the request, or the company's own page. It decides nothing that is checked here. */
function modelAnswer(body: { messages: { role: string; content: string }[] }): unknown {
  const ask = JSON.parse(body.messages.find((m) => m.role === "user")!.content);
  const page = (ask.evidence as { evidence_id: string; evidence_type: string; source_text: string | null }[] | undefined)?.find((e) => e.evidence_type === "web_page" && e.source_text);
  if (ask.evidence) {
    sent.push("model/read website");
    const value = (page && world.companies.find((c) => c.site === page.source_text)?.reads) || "unknown";
    const claims = page && value !== "unknown" ? [{ claim: "business model", claim_type: "business_model", evidence_ids: [page.evidence_id], evidence_excerpts: [{ evidence_id: page.evidence_id, excerpt: page.source_text!.split(". ")[0] }] }] : [];
    return { business_model: { value, confidence: value === "unknown" ? 0.2 : 0.9, claims }, company_fit: "pass", agentory_use_case: "plausible",
      mission_signal_assessment: { strongest_signal: null, signal_strength: "none", evidence_ids: [], reason: "" }, supporting_claims: [], conflicting_evidence_ids: [], missing_evidence: [], unknown_fields: [], confidence: 0.9, reason: "invented" };
  }
  sent.push("model/read request");
  return { understanding: { roles: [], role_match: "any", places: [], industries: [], signals: [], signal_logic: "all", ambiguities: [], unsupported: [] }, signal_windows: [],
    deliverable: { entity: "company", count: null, count_span: null, person_roles: [] }, company_size: null, funding_stages: [], forbid_broadening: [], operations: [], company_status: [],
    named_companies: [...new Set(world.companies.map((c) => c.record.name))].filter((n) => String(ask.user_query).includes(n)).map((n) => ({ span: n, name: n })) };
}

const GATE = "http://gateway.test", keys = { anon: await mintJwt("anon"), service: await mintJwt("service_role") };
const builds = Object.fromEntries(Object.values(ACTOR_BUILDS).map((b) => [b.actorId, b.build]));
const apifyApi = fakeApify({ builds, startMs: Date.now(), plan: (actor, input) => ({ durationS: 1, pricing: { ...RECORD_PRICING }, items: answer(actor, input) }) });
function answer(actor: string, input: Record<string, unknown>): unknown[] {
  if (actor === "harvestapi/linkedin-company") {
    const asked = [...(input.searches as string[] ?? []), ...(input.companies as string[] ?? [])].map((x) => x.toLowerCase().replace(/\/+$/, ""));
    return world.companies.map((c) => c.record).filter((r) => asked.some((x) => x === r.name.toLowerCase() || x === r.linkedinUrl.toLowerCase()));
  }
  if (actor === "apify/website-content-crawler") {
    return (input.startUrls as { url: string }[]).map(({ url }) => {
      const u = new URL(url), site = u.pathname === "/" ? world.companies.find((c) => hostOf(c) === u.host)?.site ?? null : null;
      return { url, text: site ?? "", crawl: { loadedUrl: url, httpStatusCode: site ? 200 : 404 } };
    });
  }
  return [];
}
const sent: string[] = [], refused: string[] = [], real = globalThis.fetch;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init), u = new URL(req.url);
  if (req.url.startsWith(`${GATE}/rest/v1/rpc/provider_connection_secret`)) {
    const q = await req.json() as { p_workspace: string; p_provider: string };
    return new Response(JSON.stringify(q.p_provider === "apify" && connected.has(q.p_workspace) ? "offline-key" : null), { headers: { "content-type": "application/json" } });
  }
  if (req.url.startsWith(`${GATE}/rest/v1`)) return await real(new Request(REST_URL + req.url.slice(`${GATE}/rest/v1`.length), req));
  if (req.url.startsWith(REST_URL) || u.hostname === "127.0.0.1") return await real(req);
  if (req.url.startsWith(`${GATE}/auth/v1/user`)) {
    // The sign-in service is not part of this lane. It answers with the person the signed token names.
    const t = (req.headers.get("authorization") ?? "").split(".")[1] ?? "", sub = JSON.parse(atob(t.replace(/-/g, "+").replace(/_/g, "/"))).sub;
    return new Response(JSON.stringify(sub ? { id: sub, aud: "authenticated" } : { message: "no user" }), { status: sub ? 200 : 401, headers: { "content-type": "application/json" } });
  }
  if (u.hostname === "api.firecrawl.dev" && u.pathname === "/v2/search") {
    sent.push("firecrawl/search"); const q = String((await req.json()).query ?? "").toLowerCase();
    const news = /expan|plant|facilit|open/.test(q) ? world.news.map((h) => ({ url: h.url, title: h.title, snippet: h.description, date: h.date })) : [];
    return new Response(JSON.stringify({ success: true, creditsUsed: 4, data: { news, web: [] } }));
  }
  if (u.hostname === "api.openai.com") {
    return new Response(JSON.stringify({ id: "x", model: "offline", choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(modelAnswer(await req.json())) } }],
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } }), { headers: { "content-type": "application/json" } });
  }
  if (u.hostname === "api.apify.com") {
    if (req.method === "POST" && u.pathname.endsWith("/runs")) sent.push("apify/start");
    return await apifyApi.fetch(req.url, { method: req.method, headers: { Authorization: req.headers.get("authorization") ?? "" }, ...(req.method === "POST" ? { body: await req.text() } : {}) });
  }
  refused.push(`${req.method} ${u.hostname}${u.pathname}`);
  throw new Error(`refused: ${u.hostname}`);
};

const jwtOf = async (p: Person) => {
  // The lane's own signing key, with the person's session in the token, as the sign-in service writes it.
  const secret = Deno.env.get("DB_CONTRACT_JWT_SECRET")!, b64 = (s: string | Uint8Array) => btoa(typeof s === "string" ? s : String.fromCharCode(...s)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const head = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ sub: p.id, role: "authenticated", aud: "authenticated", session_id: p.session, exp: Math.floor(Date.now() / 1000) + 3600 }))}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${head}.${b64(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(head))))}`;
};
type Json = Record<string, unknown>;
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function call(fn: typeof brainFn, p: Person, body: Json): Promise<{ status: number; body: any }> {
  const r = await fn(new Request("https://edge.test/", { method: "POST", headers: { Authorization: `Bearer ${await jwtOf(p)}`, "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: r.status, body: await r.json() };
}
/** The process is shared with the other test files of this lane, so its settings are put back at the end. */
const before = new Map<string, string | undefined>();
globalThis.addEventListener("unload", () => { for (const [k, v] of before) if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v); });
function setup(ws: string) {
  const env: Record<string, string> = {
    SUPABASE_URL: GATE, SUPABASE_ANON_KEY: keys.anon, SUPABASE_SERVICE_ROLE_KEY: keys.service, LEAD_CREDIT_ENFORCEMENT: "enforce",
    LISA_V2_ENABLED: "true", LISA_V2_WORKSPACES: ws, LISA_PROVIDER_WORKSPACES: ws, LISA_SEARCH_PROVIDER: "firecrawl", LISA_FIRECRAWL_API_KEY: "offline",
    AGENT_COLLAB_ENABLED: "true", LEAD_PIPELINE_ENABLED: "true", LEAD_PIPELINE_WORKSPACES: ws, AGENTORY_MISSION_CONTRACT_V4: "enabled",
    PROVIDER_DISCOVERY_ENABLED: "true", PROVIDER_DISCOVERY_WORKSPACES: ws, PROVIDER_APIFY_DISCOVERY_ENABLED: "true", LEAD_PIPELINE_RUN_WAIT_MS: "4000", OPENAI_API_KEY: "offline", LEAD_PIPELINE_VERIFY_ENABLED: "true",
  };
  for (const [k, v] of Object.entries(env)) { if (!before.has(k)) before.set(k, Deno.env.get(k)); Deno.env.set(k, v); }
}

/** What a new customer types into the Company Brain. */
export const ONBOARDING = {
  company: { name: "Harborline Scheduling", website_url: "https://harborline.example", one_liner: "Maintenance scheduling software for manufacturers", description: "Maintenance scheduling software for small manufacturers", business_model: "B2B SaaS" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"], business_models: ["B2B"], company_size: { min: 50, max: 500, label: "50-500" }, disqualifiers: { industries: ["Gambling"] } },
  buyer_personas: ["VP Operations"], pain_points: ["Unplanned downtime"], triggers: ["New plant or facility"], goals: { primary: "Find qualified leads" }, signal_preferences: { triggers: ["expansion"] }, brand_voice: { tone: "Plain" },
};
/** A new person with an activated Company Brain. No credits and no provider key yet. */
export async function newCustomer() {
  const p = await person(), mine = await as("authenticated", p.id);
  const made = await mine.rpc("provision_workspace_for_user", { _user_id: p.id });
  assertEquals(made.error, null);
  const ws = made.data as string; setup(ws);
  return { p, ws, mine };
}
export const activate = (p: Person, ws: string) => call(brainFn, p, { action: "activate", workspace_id: ws, patch: ONBOARDING, change_origin: "onboarding_seller_confirmation" });
export const grant = async (ws: string, n: number) => await (await as("service_role")).rpc("credits_grant", { p_workspace: ws, p_amount: n, p_idempotency_key: `beta:${ws}`, p_reason: "beta access" });
/** The customer's own provider key. This lane has no key store, so the request that reads the key is answered here (see `fetch`). */
const connected = new Set<string>();
export async function connectApify(ws: string) {
  await sql`insert into public.workspace_provider_connections (workspace_id, provider, vault_secret_id, key_fingerprint, status) values (${ws}, 'apify', ${crypto.randomUUID()}, '0123456789ab', 'connected')`;
  connected.add(ws);
}
export const scanNow = (p: Person, ws: string, id: string) => call(lisaFn, p, { action: "scan_now", workspace_id: ws, request_id: id });
export interface Sig { id: string; company: { name: string }; verification: string; category: string; relevance: { excluded_by: unknown } }
export const signalsOf = async (p: Person, ws: string): Promise<Sig[]> => (await call(lisaFn, p, { action: "signals", workspace_id: ws })).body.signals;
export const expansion = (all: Sig[], company: string) => all.find((x) => x.company.name === company && x.category === "expansion")!;
export const collab = (p: Person, ws: string, body: Json) => call(collabFn, p, { workspace_id: ws, ...body });
/** ORION proposes, the person approves, and ATLAS gets its question. */
export async function approvedResearch(p: Person, ws: string, signalId: string) {
  const prop = await collab(p, ws, { action: "propose", signal_id: signalId });
  assertEquals(prop.status, 200, JSON.stringify(prop.body));
  const id = (kind: string) => (prop.body.results as { kind: string; id: string }[]).find((x) => x.kind === kind)!.id;
  assertEquals((await collab(p, ws, { action: "atlas_launch", handoff_id: id("atlas_research") })).status === 200, false, "nothing starts before a person approves");
  assertEquals((await collab(p, ws, { action: "decide", handoff_id: id("atlas_research"), decision: "approve" })).body.status, "approved");
  const launch = await collab(p, ws, { action: "atlas_launch", handoff_id: id("atlas_research") });
  assertEquals(launch.status, 200);
  return { atlas: id("atlas_research"), lyra: id("lyra_content"), ask: { workspace_id: ws, walk_id: `journey-${signalId.slice(0, 8)}`, query: launch.body.launch.message as string, requested_count: 1, signal_id: signalId, max_apify_usd: 0.25, max_leadocean_records: 0 } };
}
/** The plan with its price, then the run a person approved. */
export async function check(p: Person, ask: Json) {
  const plan = await call(atlasFn, p, { action: "strategy_plan", ...ask });
  assertEquals([plan.status, plan.body.status], [200, "ready"], JSON.stringify(plan.body).slice(0, 400));
  const approval = { plan_hash: plan.body.plan.planHash, apify_usd: plan.body.plan.estimate.apifyUsd, leadocean_records: plan.body.plan.estimate.leadoceanRecords, token: plan.body.approval_token };
  return { approval, run: await call(atlasFn, p, { action: "strategy_run", ...ask, approval }) };
}
export async function verify(p: Person, ws: string, leadId: string) {
  const plan = await call(atlasFn, p, { action: "verify_plan", workspace_id: ws, selection: { lead_ids: [leadId] }, max_apify_usd: 0.5, max_model_usd: 0.1 });
  assertEquals([plan.status, plan.body.status], [200, "ready"]);
  const approval = { plan_hash: plan.body.plan_hash, approval_token: plan.body.approval_token };
  return { approval, run: await call(atlasFn, p, { action: "verify_run", workspace_id: ws, approval }) };
}
export const leadsOf = (ws: string) => sql`select l.id, l.status, a.name, a.domain from public.lead_candidates l join public.accounts a on a.id = l.account_id where l.workspace_id = ${ws} order by l.created_at`;
export const orion = async (p: Person, ws: string) => await loadOrionEvidenceDigest(await as("service_role") as never, { workspaceId: ws, userId: p.id, message: "Which company should I contact first, and why?" });
/**
 * Something a customer would expect that may not hold yet. It is reported, not enforced: one line says HOLDS or OPEN.
 * Once it holds everywhere this test runs, make it an ordinary assertion.
 */
export async function expected(what: string, check: () => unknown) {
  let holds = true;
  try { await check(); } catch { holds = false; }
  console.log(`[expected] ${holds ? "HOLDS" : "OPEN "} ${what}`);
}
/** How many paid requests `f` sent, by kind. Nothing may go to a host this world does not have. */
export async function paid<T>(f: () => Promise<T>): Promise<[T, Record<string, number>]> {
  const from = sent.length, out = await f(), n: Record<string, number> = {};
  for (const x of sent.slice(from)) n[x] = (n[x] ?? 0) + 1;
  assertEquals(refused, [], "a request went to a host outside the made-up world");
  return [out, n];
}
