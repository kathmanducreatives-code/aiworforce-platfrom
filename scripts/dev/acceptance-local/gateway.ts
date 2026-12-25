// A loopback stand-in for Supabase's gateway: /rest → PostgREST (row-level security applies), /auth →
// one local test user, /functions/lead-pipeline → function.ts; other functions answer 404, as a function
// that is not deployed does. /__sim injects faults and /__log lists what the browser asked for.
import { REST_URL, sql } from "../../../tests/db-contract/lib/harness.ts";

const PORT = Number(Deno.env.get("GATEWAY_PORT")), FN = `http://127.0.0.1:${Deno.env.get("FUNCTION_PORT")}`;
const WS = Deno.env.get("ACCEPTANCE_WORKSPACE")!, USER = "aaaaaaaa-0000-4000-8000-000000000001", EMAIL = "owner@acceptance.test";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "*" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const user = { id: USER, aud: "authenticated", role: "authenticated", email: EMAIL, app_metadata: {}, user_metadata: { full_name: "Test Owner" }, created_at: "2026-12-01T00:00:00Z" };

// ── Seed ────────────────────────────────────────────────────────────────────
await sql`insert into auth.users (id, email) values (${USER}, ${EMAIL}) on conflict do nothing`;
await sql`insert into public.workspaces (id, name) values (${WS}, 'Acceptance (fictional)') on conflict do nothing`;
await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${WS}, ${USER}, 'owner') on conflict do nothing`;
const profile = { schema_version: 2, company: { name: "Northwind Field Services", description: "Scheduling software for field-service teams" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10–200" } },
  buyer_personas: [], qualification_rules: { required_evidence: [], reject_if: [], manual_review_if: [] } };
await sql`insert into public.company_brain (workspace_id, profile, onboarding_completed) values (${WS}, ${sql.json(profile as never)}, true) on conflict do nothing`;
for (const p of ["apify", "leadocean"]) {
  await sql`select public.provider_connection_store(${WS}, ${p}, 'simulated-key', '0123456789ab', ${sql.json({ remaining: 900, restrictions: [] } as never)}, ${USER})`;
}
const SIGNALS = [["1", "Acme Industrial", "acme-industrial.com"], ["2", "Borealis Tooling", "borealis-tooling.com"], ["3", "Copperline Works", "copperline-works.com"], ["4", "Duneworks", "duneworks-mfg.com"]];
for (const [n, name, domain] of SIGNALS) {
  const url = `https://www.${domain}/news/new-plant`, day = new Date(Date.now() - Number(n) * 864e5).toISOString();
  const lisa = { company: { name, domain }, category: "expansion", title: `${name} opens a second plant`, description: `${name} opens a second plant in Ohio.`,
    event_date: day.slice(0, 10), date_basis: "source_reported", verification: { level: "verified" }, evidence: [{ url, domain, excerpt: `${name} opens a plant`, source_type: "company_site" }],
    assessment: { prospect_status: "unqualified", icp_fit: { status: "pending", mismatches: [], gaps: ["employee count unknown"] }, relevance: { total: 70, contributions: [], reasons: [] } },
    facts: { read_at: day, source_url: url, source_class: "company", facts: [{ field: "company_name", value: name, excerpt: name, source_url: url }] } };
  await sql`insert into public.signal_events ${sql({ id: `5c0ffee0-0000-4000-8000-00000000000${n}`, workspace_id: WS, signal_type: "geographic_expansion", signal_category: "growth", origin: "manual_scan",
    subject_type: "company", subject_key: domain.replace(/\./g, "-"), occurred_at: day, observed_at: day, occurred_at_basis: "source_reported", verification_status: "provider_verified", confidence: "high", provider: "lisa",
    source_url: url, lifecycle_status: "active", dedupe_key: `acceptance-${n}`, normalized_value: sql.json({ company_name: name, company_domain: domain, summary: lisa.title, lisa } as never) } as never)} on conflict do nothing`;
}

// ── Serve ───────────────────────────────────────────────────────────────────
const SECRET = Deno.env.get("DB_CONTRACT_JWT_SECRET")!, SESSION = crypto.randomUUID();
const b64 = (v: Uint8Array | string) => btoa(typeof v === "string" ? v : String.fromCharCode(...v)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
/** A Supabase-shaped user token: `session_id` is what the app scopes its Company Brain cache by. */
async function userToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const text = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ sub: USER, role: "authenticated", aud: "authenticated", email: EMAIL, session_id: SESSION, iat: now, exp: now + 3600 }))}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${text}.${b64(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text))))}`;
}
const session = async () => ({ access_token: await userToken(), refresh_token: "local-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });
/** Faults: a path fragment (optionally "POST …") answered `count` times with `status`; `delayMs` slows it instead. */
let faults: { match: string; status?: number; count: number; delayMs?: number; body?: unknown }[] = [];
const log: string[] = [];
Deno.serve({ hostname: "127.0.0.1", port: PORT, onListen: () => console.log("gateway ready") }, async (req) => {
  const u = new URL(req.url), line = `${req.method} ${u.pathname}${u.search}`;
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (u.pathname === "/__session") return json(await session());
  if (u.pathname === "/__sim") { faults = await req.json(); return json(faults); }
  if (u.pathname === "/__log") { const out = [...log]; if (u.searchParams.has("clear")) log.length = 0; return json(out); }
  if (u.pathname === "/__calls") return json(await (await fetch(`${FN}/__calls`)).json());
  if (u.pathname === "/__leads") return json(await sql`select l.id, l.status, l.plan_id, l.signal_id, l.raw->'agentory_pipeline'->'provenance'->>'source_signal_id' as source_signal, a.name, a.domain from public.lead_candidates l join public.accounts a on a.id = l.account_id where l.workspace_id = ${WS}`);
  if (u.pathname === "/__ledger") return json(await sql`select provider, state, credits_reserved, credits_actual from public.provider_usage_ledger where workspace_id = ${WS} order by created_at`);
  if (u.pathname.startsWith("/realtime/")) {
    const { socket, response } = Deno.upgradeWebSocket(req);
    socket.onmessage = (e) => { try { const m = JSON.parse(e.data); if (Array.isArray(m)) socket.send(JSON.stringify([m[0], m[1], m[2], "phx_reply", { status: "ok", response: {} }]));
      else socket.send(JSON.stringify({ topic: m.topic, event: "phx_reply", ref: m.ref, payload: { status: "ok", response: {} } })); } catch { /* not JSON */ } };
    return response;
  }
  const f = faults.find((x) => x.count > 0 && line.includes(x.match));
  if (f) { f.count--; if (f.delayMs) await new Promise((r) => setTimeout(r, f.delayMs)); if (f.status) { log.push(`${f.status}* ${line}`); return json(f.body ?? { message: "simulated failure" }, f.status); } }
  let res: Response;
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
  const h = new Headers(req.headers); h.delete("host"); h.delete("accept-encoding");
  // The browser's publishable key is not a JWT; PostgREST reads the bearer only.
  if (u.pathname.startsWith("/rest/v1")) {
    if (!(h.get("authorization") ?? "").includes(".")) h.delete("authorization");
    res = await fetch(`${REST_URL}${u.pathname.slice(8) || "/"}${u.search}`, { method: req.method, headers: h, body });
  } else if (u.pathname === "/auth/v1/user") {
    const claims = JSON.parse(atob((h.get("authorization") ?? "").split(".")[1]?.replace(/-/g, "+").replace(/_/g, "/") ?? "") || "{}");
    res = claims.sub === USER ? json(user) : json({ message: "invalid token" }, 401);
  } else if (u.pathname === "/auth/v1/token") res = json(await session());
  else if (u.pathname === "/auth/v1/logout") res = new Response(null, { status: 204 });
  else if (u.pathname === "/functions/v1/lead-pipeline") res = await fetch(`${FN}/`, { method: req.method, headers: h, body });
  else res = json({ code: "NOT_FOUND", message: "Requested function was not found" }, 404);
  log.push(`${res.status} ${line}`);
  const out = new Headers(res.headers); for (const [k, v] of Object.entries(cors)) out.set(k, v);
  out.delete("content-encoding"); out.delete("content-length");
  return new Response(res.status === 204 || req.method === "HEAD" ? null : await res.arrayBuffer(), { status: res.status, headers: out });
});
