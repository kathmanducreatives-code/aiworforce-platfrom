// The spending rules around onboarding research. No provider runs: the ledger
// and the run store are in memory, the readers are counters.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  canonicalResearchUrl, parseResearchAuthorization, parseResearchSources, researchRunId, runAuthorizedSource,
  type AuthorizedResearchDeps, type ResearchRunRow, type ResearchSource,
} from "../../../supabase/functions/_shared/companyBrainResearch/authorizedResearch.ts";
import { readCompanyActor } from "../../../supabase/functions/_shared/companyBrainResearch/apifyCompanyRead.ts";
import type { ApifyTransport } from "../../../supabase/functions/_shared/leadPipeline/apifyRuns.ts";

const WS = "11111111-1111-4111-8111-111111111111";
const A1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", A2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const auth = (id = A1, max = 10) => ({ id, accepted_at: "2026-12-29T10:00:00.000Z", max_credits: max });
const T0 = Date.parse("2026-12-29T10:00:00Z");

function world(o: { balance?: number; web?: () => Promise<unknown>; li?: (note: (n: { apify_run_id?: string }) => void) => Promise<unknown>; providerMode?: string; mode?: "enforce" | "observe" } = {}) {
  const rows = new Map<string, ResearchRunRow>();
  const w = { rows, balance: o.balance ?? 10, reserved: 0, web: 0, li: 0, now: T0, rpc: [] as string[] };
  const txns = new Map<string, { id: string; amount: number; status: string }>();
  const deps: AuthorizedResearchDeps = {
    providerMode: o.providerMode ?? "unset", creditMode: o.mode ?? "enforce", now: () => w.now,
    credits: { rpc: (fn, a) => {
      w.rpc.push(fn);
      if (fn === "credits_reserve") {
        const key = String(a.p_idempotency_key), amount = Number(a.p_amount), seen = txns.get(key);
        if (seen) return Promise.resolve({ data: { ok: true, replayed: true, transaction_id: seen.id }, error: null });
        if (w.balance < amount) return Promise.resolve({ data: { ok: false, error: "insufficient_credits", balance: w.balance, needed: amount }, error: null });
        w.balance -= amount; w.reserved += amount; txns.set(key, { id: key, amount, status: "reserved" });
        return Promise.resolve({ data: { ok: true, transaction_id: key, balance_after: w.balance }, error: null });
      }
      const t = txns.get(String(a.p_transaction_id))!; const actual = Number(a.p_actual);
      w.reserved -= t.amount; w.balance += t.amount - actual; t.status = String(a.p_status);
      return Promise.resolve({ data: { ok: true, actual_credits: actual }, error: null });
    } },
    store: {
      claim: (r) => { if (rows.has(r.id)) return Promise.resolve(false); rows.set(r.id, { id: r.id, source_type: r.source, status: "pending", source_url: r.url, input: r.input, output: null, error_message: null, created_at: new Date(w.now).toISOString() }); return Promise.resolve(true); },
      get: (id) => Promise.resolve(rows.get(id) ?? null),
      latestCompleted: (s, url, since, mode) => Promise.resolve([...rows.values()].find((r) => r.source_type === s && r.source_url === url && r.status === "completed" && r.created_at >= since && r.input?.provider_mode === mode) ?? null),
      finish: (id, r) => { Object.assign(rows.get(id)!, { status: r.status, output: r.output, input: r.input, error_message: r.error }); return Promise.resolve(); },
    },
    readWebsite: async () => { w.web++; return await (o.web?.() ?? Promise.resolve({ ok: true, research: { source_pages: [] }, pages_fetched: 6, pages_mapped: 20 })) as never; },
    readLinkedIn: async (_u, note) => { w.li++; note({ apify_run_id: "run1" }); return await (o.li?.(note) ?? Promise.resolve({ ok: true, research: { company_name: "Fieldnote" } })) as never; },
  };
  const run = (source: ResearchSource, url: string, a: ReturnType<typeof auth> | null = auth()) => runAuthorizedSource({ workspaceId: WS, source, url, authorization: a }, deps);
  return { w, deps, run };
}
const SITE = "https://fieldnote.example/", LI = "https://www.linkedin.com/company/fieldnote/";

Deno.test("nothing is read, reserved or recorded without authorization", async () => {
  const { w, run } = world();
  assertEquals((await run("website", SITE, null)).reason, "authorization_required");
  assertEquals([w.web, w.rpc.length, w.rows.size], [0, 0, 0]);
});

Deno.test("the authorized limit is a limit", async () => {
  const { w, run } = world();
  assertEquals((await run("website", SITE, auth(A1, 3))).reason, "over_authorized_limit");
  assertEquals([w.web, w.rows.size], [0, 0]);
});

Deno.test("no credits: refused before any read, and says so", async () => {
  const { w, run } = world({ balance: 0 });
  const r = await run("website", SITE);
  assertEquals([r.status, r.reason, r.retryable, w.web], ["refused", "insufficient_credits", true, 0]);
});

Deno.test("credits are charged for what was read, and the rest returned", async () => {
  const { w, run } = world();
  assertEquals((await run("website", SITE)).credits, 7); // six pages and the site map
  assertEquals((await run("linkedin", LI)).credits, 1);
  assertEquals([w.balance, w.reserved], [2, 0]);
});

Deno.test("a site that does not answer costs nothing", async () => {
  const { w, run } = world({ web: () => Promise.resolve({ ok: false, research: null, pages_fetched: 0, pages_mapped: 0, error: "no_pages_fetched" }) });
  const r = await run("website", SITE);
  assertEquals([r.status, r.reason, r.retryable, r.credits, w.balance, w.reserved], ["failed", "no_pages_fetched", true, 0, 10, 0]);
});

for (const mode of ["enforce", "observe"] as const) {
  Deno.test(`a double click buys one read (${mode})`, async () => {
    let done!: (v: unknown) => void;
    const { w, run } = world({ mode, web: () => new Promise((r) => { done = r; }) });
    const first = run("website", SITE);
    await new Promise((r) => setTimeout(r, 5));
    const second = await run("website", SITE);
    assertEquals([second.status, second.reason, w.web], ["in_progress", "already_running", 1]);
    done({ ok: true, research: {}, pages_fetched: 1, pages_mapped: 0 });
    assertEquals((await first).status, "completed");
    const third = await run("website", SITE);
    assertEquals([third.status, third.reused, w.web], ["completed", true, 1]);
  });
}

Deno.test("two requests in the same instant still buy one read", async () => {
  const { w, run } = world();
  const r = await Promise.all([run("linkedin", LI), run("linkedin", LI)]);
  assertEquals(w.li, 1);
  assertEquals(r.filter((x) => x.reused).length, 1);
});

Deno.test("the same address within 30 days is reused; later it is read again", async () => {
  const { w, run } = world();
  await run("website", SITE);
  w.now += 29 * 86_400_000;
  const again = await run("website", "https://FIELDNOTE.example", auth(A2));
  assertEquals([again.reused, again.credits, w.web], [true, 0, 1]);
  w.now += 2 * 86_400_000; w.balance = 10;
  await run("website", SITE, auth(A2));
  assertEquals(w.web, 2);
});

Deno.test("fixture reads never answer for real ones, and cost nothing", async () => {
  const { w, deps, run } = world({ providerMode: "mock", balance: 0 });
  assertEquals([(await run("website", SITE)).credits, w.rpc.length], [0, 0]);
  deps.providerMode = "unset";
  assertEquals((await run("website", SITE, auth(A2))).reason, "insufficient_credits");
});

Deno.test("a failed read is not retried by the same authorization; a new one may", async () => {
  const { w, run } = world({ li: () => Promise.resolve({ ok: false, research: null, error: "no_company_returned" }) });
  assertEquals((await run("linkedin", LI)).status, "failed");
  assertEquals([(await run("linkedin", LI)).status, w.li], ["failed", 1]);
  await run("linkedin", LI, auth(A2));
  assertEquals(w.li, 2);
});

Deno.test("an authorization covers the address it was given for", async () => {
  const { w, run } = world();
  await run("website", SITE);
  assertEquals((await run("website", "https://other.example")).reason, "authorization_used");
  assertEquals(w.web, 1);
});

Deno.test("a read that never finished is reported as interrupted, not as running for ever", async () => {
  const { w, run, deps } = world();
  await deps.store.claim({ id: await researchRunId(WS, "website", A1), source: "website", url: canonicalResearchUrl("website", SITE)!, input: {} });
  assertEquals((await run("website", SITE)).status, "in_progress");
  w.now += 6 * 60_000;
  const r = await run("website", SITE);
  assertEquals([r.status, r.reason, r.retryable, w.web], ["failed", "interrupted", true, 0]);
});

Deno.test("a read that cannot be recorded is not paid for", async () => {
  const { w, deps, run } = world();
  deps.store.claim = () => Promise.reject(new Error("no table"));
  assertEquals([(await run("website", SITE)).reason, w.web, w.rpc.length], ["research_not_recorded", 0, 0]);
});

Deno.test("an unanswered start is held, not refunded; a refused start is refunded", async () => {
  const held = world({ li: () => Promise.reject(new Error("apify_start_uncertain: start not answered")) });
  held.deps.readLinkedIn = () => Promise.reject(new Error("apify_start_uncertain: start not answered"));
  assertEquals((await held.run("linkedin", LI)).credits, null);
  assertEquals([held.w.balance, held.w.reserved], [9, 1]);
  const refused = world(); refused.deps.readLinkedIn = () => Promise.reject(new Error("apify_start_failed: 404"));
  assertEquals((await refused.run("linkedin", LI)).credits, 0);
  assertEquals([refused.w.balance, refused.w.reserved], [10, 0]);
});

Deno.test("only public company addresses are read", () => {
  for (const u of ["http://localhost", "http://127.0.0.1/", "http://10.0.0.4", "https://db.internal", "https://x.local", "https://site.com:8443", "ftp://a.com", "https://www.linkedin.com/company/x", "https://user:pw@site.com", "[::1]", ""]) {
    assertEquals(canonicalResearchUrl("website", u), null, u);
  }
  assertEquals(canonicalResearchUrl("website", "https://Fieldnote.example/?utm=1#x"), "https://fieldnote.example");
  assertEquals(canonicalResearchUrl("linkedin", "https://linkedin.com/in/jane"), null);
  assertEquals(canonicalResearchUrl("linkedin", "https://uk.linkedin.com/company/Fieldnote/about/"), "https://www.linkedin.com/company/fieldnote");
});

Deno.test("malformed authorizations and sources are refused", () => {
  for (const v of [null, {}, { ...auth(), id: "x" }, { ...auth(), max_credits: 0 }, { ...auth(), max_credits: 1.5 }, { ...auth(), accepted_at: "soon" }]) assertEquals(parseResearchAuthorization(v), null);
  assertEquals(parseResearchSources(["linkedin", "website"]), ["website", "linkedin"]);
  for (const v of [undefined, [], ["website", "twitter"], "website"]) assertEquals(parseResearchSources(v), null);
});

Deno.test("run ids differ by workspace, source and authorization, and are valid uuids", async () => {
  const ids = await Promise.all([researchRunId(WS, "website", A1), researchRunId(WS, "linkedin", A1), researchRunId(WS, "website", A2), researchRunId(A1, "website", A1)]);
  assertEquals(new Set(ids).size, 4);
  for (const id of ids) assert(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id));
});

const transport = (o: Partial<ApifyTransport>, log: unknown[]): ApifyTransport => ({
  start: (actor, input, p) => { log.push(["start", actor, input, p.maxItems, p.maxTotalChargeUsd, p.timeoutS]); return Promise.resolve({ ok: true, runId: "r1", datasetId: "d1", buildId: null, status: "READY" }); },
  run: () => Promise.resolve({ status: "SUCCEEDED", usageTotalUsd: 0.00405 }),
  items: (_d, limit) => { log.push(["items", limit]); return Promise.resolve([{ name: "Fieldnote" }]); },
  abort: () => { log.push(["abort"]); return Promise.resolve(true); }, ...o,
});
Deno.test("the LinkedIn run is capped at the provider and its id is kept", async () => {
  const log: unknown[] = [], notes: unknown[] = [];
  const rows = await readCompanyActor({ transport: transport({}, log), actor: "a/b", input: { companies: [LI] }, note: (n) => notes.push(n) });
  assertEquals(rows.length, 1);
  assertEquals(log, [["start", "a/b", { companies: [LI] }, 1, 0.02, 60], ["items", 1]]);
  assertEquals(notes, [{ apify_run_id: "r1" }, { usd: 0.00405 }]);
});
Deno.test("a run that never ends is stopped, once", async () => {
  const log: unknown[] = []; let t = 0;
  const err = await readCompanyActor({ transport: transport({ run: () => { t += 30_000; return Promise.resolve({ status: "RUNNING" }); } }, log), actor: "a/b", input: {}, now: () => t }).catch((e) => e.message);
  assertEquals(err, "apify_timeout");
  assertEquals(log.filter((l) => (l as string[])[0] === "abort").length, 1);
});
