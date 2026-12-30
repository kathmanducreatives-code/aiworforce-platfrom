// Compares today's path with the Alexandria-assisted path on invented cases, offline and free.
//   deno run scripts/alexandria-bench/run.ts            readable table
//   deno run scripts/alexandria-bench/run.ts --json     machine-readable
//
// Reading provider answers, evidence levels, copy detection, record merging and the ledger are the PRODUCT's own modules.
// Two things are approximations and are marked so in QUALITY_BENCHMARK_PLAN.md: reading an event
// out of a headline (the case states it), and the final fit decision (country and size only).

import { POSTING_WINDOW_DAYS } from "../../supabase/functions/_shared/lisa/extract.ts";
import { mergeRecords } from "../../supabase/functions/_shared/discoveryProviders/normalize.ts";
import type { ProviderCompany } from "../../supabase/functions/_shared/discoveryProviders/types.ts";
import { chooseWebsite, filingDifference, type Mapped, mapFormD, mapNewsEvents, mapOpenings, observeOpenings } from "../../supabase/functions/_shared/lisa/alexandriaMap.ts";
import { markSyndication } from "../../supabase/functions/_shared/lisa/sourceQuality.ts";
import type { Observation } from "../../supabase/functions/_shared/lisa/types.ts";
import { isStale, RETRACTION_RE, verify } from "../../supabase/functions/_shared/lisa/verify.ts";
import { CATALOGUE, providerOf, USD_PER_CREDIT } from "../../supabase/functions/_shared/discoveryProviders/alexandria/catalogue.ts";
import { type AlexandriaConfig } from "../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import { memoryPurchases } from "../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import { admit, type Approval, type CallRequest, readResponse, settle } from "../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import { type Scenario, SCENARIOS } from "./scenarios.ts";

export const NOW = new Date("2026-12-30T00:00:00Z");
const ICP = { country: "US", min: 10, max: 200 };
const APIFY_RECORD_USD = 0.004;
const WS = "00000000-0000-4000-8000-000000000001", MISSION = "bench", PLAN = "bench-plan";
const pilots = CATALOGUE.filter((c) => c.decision === "pilot");
export const APPROVAL: Approval = { workspaceId: WS, missionId: MISSION, planHash: PLAN, capabilities: pilots.map((c) => c.id), maxCredits: 200, contactAuthorization: false, approvedBy: "bench", approvedAt: NOW.toISOString() };
const providers = new Set(pilots.map((c) => providerOf(c.id)));
/** Switched on for the offline comparison only. The product's default is everything off. */
export const CONFIG: AlexandriaConfig = { enabled: true, workspaces: new Set([WS]), testingWorkspaces: new Set([WS]), monthlyCredits: 200, termsAccepted: providers, customerUseConfirmed: new Set(), apiKey: null };
export const ledgerFor = () => memoryPurchases({ [WS]: 200 }, () => NOW);

export interface Row {
  id: string; arm: "today" | "with_alexandria"; domain: string | null; fit: "fits" | "does_not_fit" | "unknown"; level: string; status: "act" | "check" | "drop";
  sources: number; dated: boolean; usd: number; credits: number; heldCredits: number; ms: number; notes: string[];
}

const obs = (s: Scenario, o: Partial<Observation> & Pick<Observation, "source_domain" | "source_type" | "title" | "description" | "event_date">): Observation => ({
  category: s.category, company_name: s.name, company_domain: null, attributes: { ...s.attributes }, source_url: `https://${o.source_domain}`, excerpt: o.description,
  negation: RETRACTION_RE.exec(o.description)?.[0] ?? null, ...o,
});

export async function runCase(s: Scenario, arm: Row["arm"], ledger = ledgerFor()): Promise<Row> {
  const notes: string[] = [];
  let usd = 0, credits = 0, held = 0, ms = 0;
  const own = s.hits.find((h) => h.kind === "company_site");
  let domain = own?.domain ?? null;
  const seen = s.hits.map((h) => obs(s, { source_domain: h.domain, source_type: h.kind, title: h.title, description: h.text, event_date: h.date }));

  const ask = async (capability: string, options: Record<string, unknown>) => {
    const answer = s.alexandria[capability];
    if (arm === "today" || !answer) return null;
    const req: CallRequest = { workspaceId: WS, missionId: MISSION, planHash: PLAN, agent: "lisa", capability, options };
    const a = await admit(req, APPROVAL, CONFIG, ledger);
    if (!a.ok) { notes.push(`${capability}: ${a.reason}`); return null; }
    if (a.replay) { notes.push(`${capability}: reused`); return a.result as ReturnType<typeof readResponse>; }
    const o = readResponse(answer.status, answer.body);
    await settle(ledger, WS, a.key, o);
    ms += answer.ms;
    if (o.kind === "charge_unknown") held += a.credits; else credits += o.credits;
    if (o.kind !== "found") notes.push(`${capability}: ${o.kind}`);
    return o;
  };

  if (!domain) {
    const o = await ask("companyenrich/companies/autocomplete", { query: s.name });
    if (o?.kind === "found") { const w = chooseWebsite(s.name, o.data); domain = w.website; if (!domain) notes.push(w.why); }
  }
  const take = (m: Mapped<Observation>) => { seen.push(...m.rows); for (const [why, n] of Object.entries(m.left_out)) notes.push(`left out ${n}: ${why}`); };
  let boardEmpty = false;
  if (domain) {
    const about = { name: s.name, domain, board_confirmed: true }, signal = seen[0];
    const news = await ask("predictleads/companies/news-events", { company_id_or_domain: domain });
    if (news?.kind === "found") take(mapNewsEvents(news.data, about, s.category, signal));
    for (const [cap, source] of [["greenhouse-io/jobs/jobs", "greenhouse"], ["lever-co/jobs/postings", "lever"]] as const) {
      const jobs = await ask(cap, { board: domain });
      if (jobs?.kind === "found") take(observeOpenings(mapOpenings(source, jobs.data, about).rows, { watchTitles: s.roles ?? [], now: NOW, windowDays: POSTING_WINDOW_DAYS }));
      if (jobs?.kind === "nothing_found") boardEmpty = true;
    }
    const filing = await ask("sec-gov/filings/form_d_search", { query: s.name });
    if (filing?.kind === "found") {
      const notice = await ask("sec-gov/filings/form_d", { query: s.name });
      const filed = mapFormD(filing.data, about, signal, notice?.kind === "found" ? notice.data : undefined);
      take(filed);
      for (const f of filed.rows) { const d = filingDifference(signal, f); if (d) notes.push(d); }
    }
  }

  let fit: Row["fit"] = "unknown";
  if (domain && s.record && s.record.domain === domain) {
    usd += APIFY_RECORD_USD; ms += 4000;
    const at = NOW.toISOString();
    const rows: ProviderCompany[] = [
      { provider: "alexandria", recordId: `s:${s.id}`, retrievedAt: at, name: s.name, domain },
      { provider: "apify", recordId: `r:${s.id}`, retrievedAt: at, name: s.name, domain: s.record.domain, hqCountry: s.record.country, employeeRange: { min: s.record.min, max: s.record.max } },
    ];
    const m = mergeRecords(rows, []);
    // Only the company record may prove country and size, exactly as the authority rules say today.
    const c = m.companies[0], size = c.employeeRange.find((x) => x.provider === "apify")?.value, country = c.hqCountry.find((x) => x.provider === "apify")?.value;
    if (m.companies.length === 1 && size && country) fit = country === ICP.country && (size.min ?? 0) >= ICP.min && (size.max ?? Infinity) <= ICP.max ? "fits" : "does_not_fit";
  }

  const marked = markSyndication(seen);
  const v = verify(marked);
  const dates = marked.map((o) => o.event_date).filter((d): d is string => !!d).sort();
  const latest = dates.at(-1) ?? null;
  const stale = isStale(s.category, latest, NOW);
  if (stale) notes.push("event is old");
  if (boardEmpty) notes.push("employer's board shows no opening");
  const dead = v.retracted || (stale && boardEmpty) || fit === "does_not_fit";
  const proven = (v.level === "corroborated" || v.level === "self_reported") && !stale && dates.length > 0;
  const status: Row["status"] = dead ? "drop" : fit === "fits" && proven ? "act" : "check";
  usd += (credits + held) * USD_PER_CREDIT.free_topup;
  return { id: s.id, arm, domain, fit, level: v.level, status, sources: v.independent_sources, dated: dates.length > 0, usd, credits, heldCredits: held, ms, notes };
}

export function score(rows: Row[], cases: readonly Scenario[] = SCENARIOS) {
  const t = (id: string) => cases.find((s) => s.id === id)!.truth;
  const n = rows.length, known = rows.filter((r) => r.domain), decided = rows.filter((r) => r.fit !== "unknown"), act = rows.filter((r) => r.status === "act");
  const useful = act.filter((r) => t(r.id).relevant).length;
  return {
    cases: n,
    website_known: known.length, website_correct: known.filter((r) => r.domain === t(r.id).domain).length,
    fit_decided: decided.length, fit_correct: decided.filter((r) => (r.fit === "fits") === t(r.id).fits).length,
    two_independent_sources: rows.filter((r) => r.level === "corroborated").length,
    contradictions_shown: rows.filter((r) => r.level === "contradicted").length,
    dated: rows.filter((r) => r.dated).length,
    act: act.length, act_correct: useful, act_wrong: act.length - useful,
    dropped_correctly: rows.filter((r) => r.status === "drop" && !t(r.id).relevant).length, dropped_wrongly: rows.filter((r) => r.status === "drop" && t(r.id).relevant).length,
    usd: +rows.reduce((a, r) => a + r.usd, 0).toFixed(4), usd_per_useful: useful ? +(rows.reduce((a, r) => a + r.usd, 0) / useful).toFixed(4) : null,
    held_credits: rows.reduce((a, r) => a + r.heldCredits, 0), slowest_ms: Math.max(...rows.map((r) => r.ms)),
  };
}

export async function runAll() {
  const ledger = ledgerFor();
  const today: Row[] = [], enhanced: Row[] = [], repeat: Row[] = [];
  for (const s of SCENARIOS) today.push(await runCase(s, "today"));
  for (const s of SCENARIOS) enhanced.push(await runCase(s, "with_alexandria", ledger));
  // The same questions again, as when ATLAS follows LISA: nothing may be bought twice.
  for (const s of SCENARIOS) repeat.push(await runCase(s, "with_alexandria", ledger));
  return { today, enhanced, repeat };
}

if (import.meta.main) {
  const r = await runAll();
  const a = score(r.today), b = score(r.enhanced);
  const again = r.repeat.reduce((n, x) => n + x.credits + x.heldCredits, 0);
  if (Deno.args.includes("--json")) console.log(JSON.stringify({ today: a, with_alexandria: b, credits_bought_again: again, rows: [...r.today, ...r.enhanced] }, null, 2));
  else {
    console.log("INVENTED CASES. This checks behaviour, not provider quality.\n");
    for (const k of Object.keys(a) as (keyof typeof a)[]) console.log(k.padEnd(26), String(a[k]).padStart(8), String(b[k]).padStart(8));
    console.log("credits bought again".padEnd(26), "-".padStart(8), String(again).padStart(8), "\n");
    for (const x of r.enhanced) console.log(x.id.padEnd(14), x.status.padEnd(6), x.level.padEnd(20), x.fit.padEnd(13), x.notes.join("; "));
  }
}
