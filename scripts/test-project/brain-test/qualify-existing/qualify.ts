// ATLAS · qualify the EXISTING Northwind leads with real company evidence (no new discovery).
//
// Three steps, two SEPARATE spending scopes, one shared engine:
//   apify     company record (identity, HQ, declared size band)      scope 1, hard cap --max-usd (≤ 0.50)
//   research  Firecrawl first-party pages + grounding model call;    scope 2, hard cap --max-usd (≤ 2.00)
//             optional Firecrawl news search for buying triggers
//   qualify   shared engine (qualifyCompany → evaluateEligibility),  no spend
//             report + reviewed SQL apply file
//
// Reuses, never re-implements: canonical.readCompanyRecords + pipelineApifyInvoker (record),
// businessModelCheck.checkBusinessModels + modelGrounder (site reading and grounding),
// sharedQualification.qualifyCompany / evidenceIdentity (identity gate, eligibility).
// Website evidence is admitted only for a company whose identity the record PROVED.
// Keys come from the environment only; nothing is written to the database by this script.
//
// Usage: see docs/integration/ATLAS_QUALIFY_EXISTING_RUNBOOK_2026-12-04.md

import { readCompanyRecords, COMPANY_RECORD_ACTOR } from "../../../../supabase/functions/_shared/leadPipeline/canonical.ts";
import { pipelineApifyInvoker } from "../../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { businessModelPages, checkBusinessModels, modelGrounder, type PageFetcher, type WebPage } from "../../../../supabase/functions/_shared/leadPipeline/businessModelCheck.ts";
import { evidenceIdentity, qualifyCompany } from "../../../../supabase/functions/_shared/discoveryProviders/sharedQualification.ts";
import type { CanonicalCompany } from "../../../../supabase/functions/_shared/discoveryProviders/normalize.ts";
import type { EvidenceItem } from "../../../../supabase/functions/_shared/candidateObservation.ts";
import type { MissionCriterion } from "../../../../supabase/functions/_shared/missionCriteria.ts";
import { openAIChatBody } from "../../../../supabase/functions/_shared/aiProvider.ts";
import { priceModelCall, readModelUsage } from "../../../../supabase/functions/_shared/modelCostModel.ts";

export const SCOPE_CAPS = Object.freeze({ apify: 0.5, research: 2 });
export const GROUNDING_MODEL = "gpt-5.6-luna";
const LUNA = { inPerM: 0.2, outPerM: 1.2 };

export interface LeadRow {
  lead_id: string; account_id: string; contact_id: string | null; status: string;
  name: string | null; domain: string | null; linkedin_url: string | null;
  provider_location: string | null; provider_industry: unknown; provider_employees: number | null;
  contact_title: string | null;
  stored_checks: { criterion_id: string; dimension: string; result: string; reason: string }[];
}

const slugOf = (u: string | null) => /linkedin\.com\/company\/([^/?#\s]+)/i.exec(u ?? "")?.[1]?.toLowerCase().replace(/\/+$/, "") ?? null;
const bare = (d: string | null) => (d ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0] || null;
const keyOf = (l: LeadRow) => `lead:${l.lead_id}`;
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** A USD meter that refuses any spend whose worst case would cross the scope's cap. */
export class ScopeMeter {
  spent = 0;
  lines: { what: string; usd: number }[] = [];
  constructor(readonly scope: string, readonly cap: number) {}
  canAfford(worstUsd: number) { return this.spent + worstUsd <= this.cap + 1e-9; }
  add(what: string, usd: number) { this.spent = r6(this.spent + usd); this.lines.push({ what, usd: r6(usd) }); }
}

// ── scope 1: Apify company record ─────────────────────────────────────────────
export async function runApify(leads: LeadRow[], io: { token: string; fetch: typeof fetch; now: Date }, maxUsd: number) {
  if (maxUsd > SCOPE_CAPS.apify + 1e-9) throw new Error(`the Apify scope is authorized up to $${SCOPE_CAPS.apify}; refused $${maxUsd}`);
  const targets = leads.map((l) => ({ companyKey: keyOf(l), linkedinUrl: l.linkedin_url ?? "" }));
  const invoke = pipelineApifyInvoker({ token: io.token, fetch: io.fetch });
  const run = await readCompanyRecords(targets, invoke, { maxUsd, now: io.now, idPrefix: `operator-qualify-${io.now.toISOString().slice(0, 10)}` });
  return {
    scope: "apify", cap_usd: maxUsd, actor: COMPANY_RECORD_ACTOR.actorId,
    // run-sync reports no charge: this is the worst case for the items bought (what the cap bounds).
    spent_usd_worst_case: r6(run.spentUsd), stopped: run.stopped, statuses: run.statuses,
    facts: Object.fromEntries(run.facts), evidence: Object.fromEntries(run.evidence), runs: invoke.runs,
  };
}

// ── scope 2: Firecrawl pages + grounding model ────────────────────────────────
export function firecrawlPageFetcher(io: { key: string; fetch: typeof fetch; now: () => Date; usdPerCredit: number; meter: ScopeMeter; base?: string }): PageFetcher {
  return async (targets) => {
    const pages: WebPage[] = [];
    let stopped: string | null = null;
    for (const t of targets) {
      for (const p of businessModelPages(t.domain)) {
        if (!io.meter.canAfford(io.usdPerCredit)) { stopped = "research cap reached"; break; }
        let credits = 1;
        try {
          const res = await io.fetch(`${io.base ?? "https://api.firecrawl.dev"}/v2/scrape`, {
            method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${io.key}` },
            body: JSON.stringify({ url: p.url, formats: ["markdown"], onlyMainContent: true, proxy: "basic", timeout: 30000 }),
          });
          const body = await res.json().catch(() => ({})) as { data?: { markdown?: string; metadata?: { url?: string; sourceURL?: string; statusCode?: number; creditsUsed?: number } } };
          credits = Number(body.data?.metadata?.creditsUsed ?? 1) || 1;
          const m = body.data?.metadata ?? {};
          const finalHost = bare(m.url ?? m.sourceURL ?? p.url);
          // THE COMPANY'S OWN SITE ONLY: a page that redirected to another host is not its words.
          if (res.ok && (m.statusCode ?? 200) < 400 && body.data?.markdown && finalHost === bare(t.domain)) {
            pages.push({ companyKey: t.companyKey, url: m.url ?? p.url, intent: p.intent, text: body.data.markdown, fetchedAt: io.now().toISOString() });
          }
        } finally {
          io.meter.add(`firecrawl scrape ${p.url}`, credits * io.usdPerCredit);
        }
      }
      if (stopped) break;
    }
    return { pages, runId: null, spentUsd: 0 /* metered on io.meter */, stopped };
  };
}

/** A metered GenerateJsonFn: one OpenAI call, refused before sending if its worst case would cross the cap. */
export function meteredGenerate(io: { key: string; fetch: typeof fetch; meter: ScopeMeter; model?: string }) {
  const model = io.model ?? GROUNDING_MODEL;
  return async (opts: { systemPrompt: string; messages: { role: string; content: string }[] }) => {
    const messages = [{ role: "system", content: opts.systemPrompt }, ...opts.messages] as never;
    const body = openAIChatBody(model, messages, { jsonMode: true, maxTokens: 2048 }, "low");
    const chars = JSON.stringify(messages).length;
    const worst = (chars / 2) * LUNA.inPerM / 1e6 + Number(body.max_completion_tokens ?? body.max_tokens ?? 8192) * LUNA.outPerM / 1e6;
    if (!io.meter.canAfford(worst)) return { ok: false, content: "", provider: "openai", model, error: "research cap reached", latencyMs: 0 };
    const t0 = Date.now();
    const res = await io.fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${io.key}` }, body: JSON.stringify(body),
    });
    const raw = await res.json().catch(() => ({}));
    const priced = priceModelCall({ model, usage: readModelUsage(raw) });
    io.meter.add(`model ${model}`, priced.actual_usd ?? priced.estimated_usd ?? worst);
    const content = String((raw as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? "");
    let json: unknown = undefined;
    try { json = JSON.parse(content); } catch { /* not JSON: grounding treats it as unavailable */ }
    return { ok: res.ok && json !== undefined, content, json, provider: "openai", model, usage: (raw as { usage?: unknown }).usage, latencyMs: Date.now() - t0 };
  };
}

/** Buying-trigger candidates: one Firecrawl news search per company. Timing hints only, never proof. */
async function searchTriggers(name: string, io: { key: string; fetch: typeof fetch; usdPerCredit: number; meter: ScopeMeter }) {
  const credits = 2; // Firecrawl search: 2 credits per 10 results (limit 5 here)
  if (!io.meter.canAfford(credits * io.usdPerCredit)) return { hits: [], skipped: "research cap reached" };
  const q = `"${name}" (expansion OR "new facility" OR acquisition OR hiring OR investment OR "new plant")`;
  try {
    const res = await io.fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${io.key}` },
      body: JSON.stringify({ query: q, limit: 5, sources: ["news"], tbs: "qdr:y" }),
    });
    const body = await res.json().catch(() => ({})) as { data?: { news?: { title?: string; url?: string; date?: string; snippet?: string }[] }; creditsUsed?: number };
    io.meter.add(`firecrawl search ${name}`, (Number(body.creditsUsed ?? credits) || credits) * io.usdPerCredit);
    return { query: q, hits: (body.data?.news ?? []).map((h) => ({ title: h.title ?? null, url: h.url ?? null, date: h.date ?? null, snippet: h.snippet ?? null })), skipped: null };
  } catch (e) {
    io.meter.add(`firecrawl search ${name} (failed, counted)`, credits * io.usdPerCredit);
    return { query: q, hits: [], skipped: `search failed (${(e as Error).name})` };
  }
}

export async function runResearch(
  leads: LeadRow[], apify: Awaited<ReturnType<typeof runApify>> | null,
  io: { firecrawlKey: string; openaiKey: string; fetch: typeof fetch; now: () => Date; usdPerCredit: number },
  opts: { maxUsd: number; includeUnproven: boolean; triggers: boolean },
) {
  if (opts.maxUsd > SCOPE_CAPS.research + 1e-9) throw new Error(`the research scope is authorized up to $${SCOPE_CAPS.research}; refused $${opts.maxUsd}`);
  const meter = new ScopeMeter("research", opts.maxUsd);
  const identity = identityOf(leads, apify);
  const eligible = leads.filter((l) => bare(l.domain) && (opts.includeUnproven || identity[keyOf(l)] === "match"));
  const skipped = leads.filter((l) => !eligible.includes(l)).map((l) => ({ lead_id: l.lead_id, name: l.name,
    reason: !bare(l.domain) ? "no domain" : `identity ${identity[keyOf(l)] ?? "not checked"}: website not read (run apify first, or --include-unproven for a review-only read)` }));
  const fetchPages = firecrawlPageFetcher({ key: io.firecrawlKey, fetch: io.fetch, now: io.now, usdPerCredit: io.usdPerCredit, meter });
  const ground = modelGrounder(meteredGenerate({ key: io.openaiKey, fetch: io.fetch, meter }) as never);
  const findings: Record<string, unknown>[] = [];
  let stopped: string | null = null;
  // One company at a time: the cap is checked before every page and every model call.
  for (const l of eligible) {
    const facts = (apify?.facts as Record<string, { description: string | null }> | undefined)?.[keyOf(l)];
    const r = await checkBusinessModels([{ companyKey: keyOf(l), name: l.name, domain: bare(l.domain)!, linkedinUrl: l.linkedin_url, description: facts?.description ?? null }], "B2B",
      { fetchPages, ground }, { maxUsd: opts.maxUsd, idempotencyKey: `operator-research:${l.lead_id}`, missionId: null, now: io.now });
    const f = r.findings[0];
    const trig = opts.triggers && l.name && meter.canAfford(2 * io.usdPerCredit) ? await searchTriggers(l.name, { key: io.firecrawlKey, fetch: io.fetch, usdPerCredit: io.usdPerCredit, meter }) : null;
    findings.push({ lead_id: l.lead_id, company_key: keyOf(l), name: l.name, domain: l.domain, identity: identity[keyOf(l)] ?? "not_checked",
      business_model: f ? { status: f.status, quote: f.quote, url: f.url, reason: f.reason } : null, item: f?.item ?? null, triggers: trig });
    if (r.stopped) { stopped = r.stopped; break; }
  }
  return { scope: "research", cap_usd: opts.maxUsd, usd_per_credit: io.usdPerCredit, model: GROUNDING_MODEL, spent_usd: meter.spent, stopped, meter: meter.lines, skipped, findings };
}

// ── identity gate (shared rule) ───────────────────────────────────────────────
export function identityOf(leads: LeadRow[], apify: { evidence: Record<string, EvidenceItem[]> } | null): Record<string, "match" | "conflict" | "none" | "no_record"> {
  const out: Record<string, "match" | "conflict" | "none" | "no_record"> = {};
  for (const l of leads) {
    const items = apify?.evidence?.[keyOf(l)] ?? [];
    out[keyOf(l)] = !items.length ? "no_record"
      : evidenceIdentity(items, { domains: bare(l.domain) ? [bare(l.domain)!] : [], linkedinUrls: l.linkedin_url ? [l.linkedin_url] : [] });
  }
  return out;
}

// ── qualify: the shared engine, no spend ──────────────────────────────────────
const claim = <T>(value: T, field: string, l: LeadRow) => ({ value, provider: "leadocean" as const, recordId: `account:${l.account_id}`, sourceField: field, retrievedAt: new Date(0).toISOString() });

export function canonicalFromLead(l: LeadRow): CanonicalCompany {
  const industry = Array.isArray(l.provider_industry) ? l.provider_industry.map(String) : l.provider_industry ? [String(l.provider_industry)] : [];
  return {
    key: keyOf(l), name: l.name ? [claim(l.name, "name", l)] : [], domain: bare(l.domain) ? [claim(bare(l.domain)!, "domain", l)] : [],
    linkedinUrl: l.linkedin_url ? [claim(l.linkedin_url, "linkedin_url", l)] : [], industry: industry.length ? [claim(industry, "industry", l)] : [],
    naicsSector: [], naicsPrimary: [], keywords: [], hqCountry: [], hqRegion: [], hqCity: [],
    // The stored account location may be the CONTACT's (defect 2): never offered as the company's HQ.
    employeeCount: l.provider_employees != null ? [claim(l.provider_employees, "employee_count", l)] : [], employeeRange: [], foundedYear: [], funding: [],
    sources: [], conflicts: [], identityConflicts: [],
  } as unknown as CanonicalCompany;
}

export function qualifyAll(
  leads: LeadRow[], criteria: MissionCriterion[],
  apify: { evidence: Record<string, EvidenceItem[]>; facts: Record<string, unknown>; statuses: { companyKey: string; state: string; reason: string | null }[] } | null,
  research: { findings: { company_key: string; item: EvidenceItem | null; business_model: unknown; triggers: unknown }[] } | null,
  now: Date,
) {
  const storedIds = new Set(leads.flatMap((l) => l.stored_checks.map((c) => c.criterion_id)));
  const missing = [...storedIds].filter((id) => !criteria.some((c) => c.id === id));
  if (missing.length) {
    const template = missing.map((id) => {
      const c = leads.flatMap((l) => l.stored_checks).find((x) => x.criterion_id === id)!;
      return { id, kind: "hard", dimension: c.dimension, status: "ok", source: "company_brain_policy", value: "<fill from the ICP; stored reason: " + c.reason + ">", label: id, user_phrase: "", rationale: "" };
    });
    throw new Error(`criteria file lacks criteria the leads were checked against; add these (values from the Company Brain ICP):\n${JSON.stringify(template, null, 2)}`);
  }
  const identity = identityOf(leads, apify);
  return leads.map((l) => {
    const k = keyOf(l);
    const record = apify?.evidence?.[k] ?? [];
    const finding = research?.findings.find((f) => f.company_key === k) ?? null;
    // Site evidence rides on the record's proven identity; never admitted otherwise.
    const site = identity[k] === "match" && finding?.item ? [finding.item] : [];
    const q = qualifyCompany(canonicalFromLead(l), [], { criteria, missionId: null, now, canonicalEvidence: () => [...record, ...site] });
    const facts = (apify?.facts?.[k] ?? null) as { hq: { text: string; country: string | null } | null; sizeBand: { min: number; max: number | null } | null; industry: string | null } | null;
    return {
      lead_id: l.lead_id, account_id: l.account_id, name: l.name, domain: l.domain, contact_title: l.contact_title,
      identity: identity[k], record_status: apify?.statuses.find((s) => s.companyKey === k) ?? { state: "not_run", reason: "apify scope not run" },
      company_facts: {
        headquarters: facts?.hq ? { value: facts.hq.text, country: facts.hq.country, status: identity[k] === "match" ? "verified" : "unverified_identity", source: COMPANY_RECORD_ACTOR.key }
          : { value: null, status: "unknown", source: null, provider_location_note: l.provider_location ? `provider location "${l.provider_location}" may be the contact's, not the company's` : null },
        size_band: facts?.sizeBand ? { value: facts.sizeBand, status: identity[k] === "match" ? "verified" : "unverified_identity", source: COMPANY_RECORD_ACTOR.key }
          : { value: l.provider_employees, status: l.provider_employees != null ? "provider_reported" : "unknown", source: "leadocean" },
        industry: { record: facts?.industry ?? null, provider: l.provider_industry ?? null, status: facts?.industry && identity[k] === "match" ? "self_declared_on_record" : l.provider_industry ? "provider_reported" : "unknown" },
      },
      business_model: finding?.business_model ?? null, site_evidence_admitted: site.length > 0, triggers: finding?.triggers ?? null,
      eligibility: q.eligibility, checks: q.checks, gaps: q.gaps, disproven: q.disproven, canonical_refused: q.canonical_refused, shared: q,
    };
  });
}

const sq = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** The reviewed apply file: writes ONLY the shared engine's verdict onto the existing rows. */
export function applySql(results: ReturnType<typeof qualifyAll>, runAt: string): string {
  const out = [
    "-- Generated by qualify.ts. REVIEW BEFORE RUNNING. Updates existing Northwind lead_pipeline rows only:",
    "-- the shared engine's verdict and the evidence it rests on. No new rows, no contacts touched.",
    "\\set ON_ERROR_STOP on", "begin;",
  ];
  for (const r of results) {
    const verdict = { version: "operator-qualify-v1", run_at: runAt, eligibility: r.eligibility, identity: r.identity, record_status: r.record_status,
      company_facts: r.company_facts, business_model: r.business_model, site_evidence_admitted: r.site_evidence_admitted, triggers: r.triggers };
    const qual = { checks: r.shared.checks, gaps: r.shared.gaps, disproven: r.shared.disproven, evidence_sources: r.shared.evidence_sources };
    out.push(`update lead_candidates set
  raw = jsonb_set(jsonb_set(jsonb_set(raw, '{agentory_pipeline,operator_qualification}', ${sq(JSON.stringify(verdict))}::jsonb, true),
        '{agentory_pipeline,qualification}', ${sq(JSON.stringify(qual))}::jsonb, true),
        '{agentory_pipeline,statuses,qualification}', ${sq(JSON.stringify(r.eligibility))}::jsonb, true),
  status = ${r.eligibility === "eligible" ? "'qualified'" : "status"}, updated_at = now()
 where id = ${sq(r.lead_id)} and workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and lead_type = 'lead_pipeline';`);
    out.push(`update accounts set raw = jsonb_set(coalesce(raw, '{}'::jsonb), '{agentory_pipeline,company_facts}', ${sq(JSON.stringify(r.company_facts))}::jsonb, true)
 where id = ${sq(r.account_id)} and workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7';`);
  }
  out.push("commit;");
  return out.join("\n") + "\n";
}

export function reportMd(results: ReturnType<typeof qualifyAll>, spend: { apify: number | null; research: number | null }): string {
  const by = (e: string) => results.filter((r) => r.eligibility === e).length;
  const lines = [
    `# ATLAS · existing Northwind leads, qualified with company evidence`, "",
    `Eligible **${by("eligible")}** · ineligible **${by("ineligible")}** · pending **${by("pending")}** of ${results.length}.`,
    `Spend: Apify ${spend.apify == null ? "not run" : `$${spend.apify.toFixed(4)} (worst case)`} · Firecrawl + model ${spend.research == null ? "not run" : `$${spend.research.toFixed(4)}`}.`, "",
    "| Company | Identity | HQ | Size | Business model | Verdict | Open gaps / reason |", "|---|---|---|---|---|---|---|",
  ];
  for (const r of results) {
    const f = r.company_facts;
    const bm = r.business_model as { status?: string; quote?: string | null } | null;
    const why = r.eligibility === "eligible" ? "" : [...r.disproven.map(String), ...r.gaps.map(String)].join("; ") || r.checks.filter((c) => c.result !== "pass").map((c) => c.reason).join("; ");
    lines.push(`| ${r.name ?? "?"} (${r.domain ?? "no domain"}) | ${r.identity} | ${f.headquarters.value ?? "unknown"} (${f.headquarters.status}) | ${JSON.stringify(f.size_band.value)} (${f.size_band.status}) | ${bm?.status ?? "not read"}${bm?.quote ? `: "${bm.quote.slice(0, 120)}"` : ""}${r.site_evidence_admitted ? "" : bm ? " (not admitted: identity unproven)" : ""} | **${r.eligibility}** | ${why.replace(/\|/g, "/").slice(0, 300)} |`);
  }
  return lines.join("\n") + "\n";
}

// ── CLI ───────────────────────────────────────────────────────────────────────
function arg(name: string, fallback?: string) {
  const i = Deno.args.indexOf(`--${name}`);
  return i >= 0 ? Deno.args[i + 1] : fallback;
}
const readJson = async (p: string) => JSON.parse(await Deno.readTextFile(p));
const exists = async (p: string) => { try { await Deno.stat(p); return true; } catch { return false; } };
function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) { console.error(`missing ${name} in the environment (set it with: read -rs ${name}; export ${name})`); Deno.exit(2); }
  return v;
}

if (import.meta.main) {
  const cmd = Deno.args[0];
  const dir = arg("dir") ?? (() => { console.error("--dir <work dir holding leads.json> is required"); Deno.exit(2); })();
  const leads: LeadRow[] = await readJson(`${dir}/leads.json`);
  console.error(`${leads.length} leads loaded from ${dir}/leads.json`);
  if (cmd === "apify") {
    const maxUsd = Number(arg("max-usd", "0.50"));
    if (await exists(`${dir}/apify.json`) && !Deno.args.includes("--force")) { console.error("apify.json exists: the Apify scope already ran (pass --force to buy again)"); Deno.exit(3); }
    const out = await runApify(leads, { token: env("APIFY_API_TOKEN"), fetch, now: new Date() }, maxUsd);
    await Deno.writeTextFile(`${dir}/apify.json`, JSON.stringify(out, null, 2));
    console.log(JSON.stringify({ scope: out.scope, spent_usd_worst_case: out.spent_usd_worst_case, stopped: out.stopped, statuses: out.statuses }, null, 2));
  } else if (cmd === "research") {
    const maxUsd = Number(arg("max-usd", "2"));
    if (await exists(`${dir}/research.json`) && !Deno.args.includes("--force")) { console.error("research.json exists: the research scope already ran (pass --force to spend again)"); Deno.exit(3); }
    const usdPerCredit = Number(Deno.env.get("FIRECRAWL_USD_PER_CREDIT") ?? "0.01");
    const apify = await exists(`${dir}/apify.json`) ? await readJson(`${dir}/apify.json`) : null;
    const out = await runResearch(leads, apify, { firecrawlKey: env("FIRECRAWL_API_KEY"), openaiKey: env("OPENAI_API_KEY"), fetch, now: () => new Date(), usdPerCredit },
      { maxUsd, includeUnproven: Deno.args.includes("--include-unproven"), triggers: !Deno.args.includes("--no-triggers") });
    await Deno.writeTextFile(`${dir}/research.json`, JSON.stringify(out, null, 2));
    console.log(JSON.stringify({ scope: out.scope, spent_usd: out.spent_usd, stopped: out.stopped, skipped: out.skipped,
      findings: out.findings.map((f) => ({ name: f.name, identity: f.identity, business_model: f.business_model })) }, null, 2));
  } else if (cmd === "qualify") {
    const criteria: MissionCriterion[] = (await readJson(arg("criteria", new URL("./northwind-criteria.json", import.meta.url).pathname)!)).criteria;
    const apify = await exists(`${dir}/apify.json`) ? await readJson(`${dir}/apify.json`) : null;
    const research = await exists(`${dir}/research.json`) ? await readJson(`${dir}/research.json`) : null;
    const runAt = new Date().toISOString();
    const results = qualifyAll(leads, criteria, apify, research, new Date());
    await Deno.writeTextFile(`${dir}/qualified.json`, JSON.stringify(results.map(({ shared: _s, ...r }) => r), null, 2));
    await Deno.writeTextFile(`${dir}/apply.sql`, applySql(results, runAt));
    const md = reportMd(results, { apify: apify?.spent_usd_worst_case ?? null, research: research?.spent_usd ?? null });
    await Deno.writeTextFile(`${dir}/report.md`, md);
    console.log(md);
    console.error(`wrote ${dir}/qualified.json, ${dir}/report.md and ${dir}/apply.sql (review before applying)`);
  } else {
    console.error("usage: qualify.ts <apify|research|qualify> --dir <work dir> [--max-usd N] [--criteria file] [--include-unproven] [--no-triggers] [--force]");
    Deno.exit(2);
  }
}
