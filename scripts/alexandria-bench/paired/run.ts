// THE 30-COMPANY TEST, run by a person on their own computer. Each company goes through TODAY'S PATH (the product's
// own named-company lookup, LISA pass and qualification) and then through the same path WITH ALEXANDRIA added.
// Today's answers are bought once and used in both. No database, no hosted function, no model, no customer.
//
//   run.ts                        what it would ask and the most it can cost. Sends nothing, needs no key
//   run.ts --live=first           the first ten companies
//   run.ts --live=rest            the other twenty, the role searches and the topics. Only after the first ten are scored
//   run.ts --rebuild              FREE and offline: work the results out again from the stored answers
//   run.ts --collect=a.json,b.json    FREE: turn the two judges' answers into results.json for paired.ts --score
//   run.ts --recover=<id>         repeat ONE unclear Alexandria request under its own id
//   --truth=a.json,b.json,settled.json    needed for --live: the truth is written down first
//   --automated=reference.json            instead of --truth: the AUTOMATED mode, labelled as such everywhere (automated.ts)
//   --websites=out/websites.json          for --live=rest: which differing addresses are the same company (websites.ts)
//   --terms-accepted=a,b          providers whose terms YOU have read and accepted
//
// Every purchase is written to out/test.json BEFORE it is sent. A stored answer is never bought again, and an unclear
// one is held at its highest price and never sent again by itself. out/ holds licensed answers: it is git-ignored.

import { observationFromCompany } from "../../../supabase/functions/_shared/candidateObservation.ts";
import { mapRelatedSearches, mapSearchInterest, says } from "../../../supabase/functions/_shared/contentIntel/searchInterest.ts";
import type { ActorInvoker } from "../../../supabase/functions/_shared/discoveryProviders/adapters/apify.ts";
import { type Agent, providerOf, USD_PER_CREDIT } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/catalogue.ts";
import { pilots } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/contract.ts";
import type { AlexandriaConfig } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import { type MemoryPurchase, RECOVERY_ATTEMPTS, RECOVERY_WINDOW_HOURS } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import { type Need, planLookups } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/plan.ts";
import { type Outcome, sha256 } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import { type Context, type LookupResult, recoverPurchase, runLookups, translate } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/service.ts";
import type { FetchLike } from "../../../supabase/functions/_shared/discoveryProviders/http.ts";
import { requirementsFromMission } from "../../../supabase/functions/_shared/discoveryProviders/requirements.ts";
import { evidenceIdentity } from "../../../supabase/functions/_shared/discoveryProviders/sharedQualification.ts";
import { documentCredits } from "../../../supabase/functions/_shared/firecrawlCostModel.ts";
import { normalizeLinkedInCompanyEnriched } from "../../../supabase/functions/_shared/hiringActorNormalizers.ts";
import { compileLeadMission } from "../../../supabase/functions/_shared/leadMissionCompiler.ts";
import { pipelineApifyInvoker } from "../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { COMPANY_RECORD_ACTOR } from "../../../supabase/functions/_shared/leadPipeline/canonical.ts";
import { lookupNamedCompanies } from "../../../supabase/functions/_shared/leadPipeline/namedCompanyLookup.ts";
import { qualifyWith, type StoredRecord, verdictOf, type VerifyLead } from "../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import { type SiteCheck, settleWebsite } from "../../../supabase/functions/_shared/lisa/alexandriaMap.ts";
import { foldRepeatedPostings } from "../../../supabase/functions/_shared/lisa/samePosting.ts";
import { extractJobPosting } from "../../../supabase/functions/_shared/lisa/extract.ts";
import { buildSignals, runPass } from "../../../supabase/functions/_shared/lisa/pipeline.ts";
import { apifyJobsSource, countingBudget, firecrawlPageSource, firecrawlSource } from "../../../supabase/functions/_shared/lisa/providers.ts";
import { normalizeCompany, normalizeUrl } from "../../../supabase/functions/_shared/lisa/sourceQuality.ts";
import type { LisaCategory, LisaSignal, Observation, WatchSubject } from "../../../supabase/functions/_shared/lisa/types.ts";
import type { MissionCriterion } from "../../../supabase/functions/_shared/missionCriteria.ts";
import { registrableDomain } from "../../../supabase/functions/_shared/pageIntentResolver.ts";
import { hidden, journal, spent, WS } from "../../alexandria-smoke/run.ts";
import { checkAutomated, MODE } from "./automated.ts";
import type { Reference } from "../../reference-data/reference.ts";
import type { SameSite } from "../../reference-data/sameSite.ts";
import { APIFY, type Arm, type Aside, CAP, checkCompanies, checkTruth, type Claim, type Company, customerOf, FIRST_PART, JOBS_EACH, maximumCost, opened, type Result, type Results, score, SEARCHES, type Sheet, TERMS, type Truth, unchecked, UNCHECKED } from "./paired.ts";

export interface Profile { ideal_customer: { country: string; employees: { min: number; max: number } }; category: LisaCategory; watch_titles: string[]; roles: { title: string; country: string }[]; topics: { term: string; geo: string }[] }
/** One plain Firecrawl or Apify request. Written before it is sent. */
export interface PlainRow { key: string; about: string; path: "today" | "site_check"; state: "sent" | "answered" | "unclear" | "released"; max: { credits: number; usd: number }; credits: number; usd: number; ms: number; http: number | null; body: string }
/** One statement for the judges. */
export interface Statement { id: string; about: string; kind: NonNullable<Claim["kind"]> | "role" | "topic"; says: string; date: string | null; dated: boolean; link: string | null; quote: string; tools: string[] }
interface Failure { id: string; about: string; path: Arm; asked: string; http: number | string | null; code: string | null; we_called_it: string }
interface Side { website: string | null; why: string; fits: boolean | "unknown"; claims: string[] }
export interface Done { id: string; today: Side; with_alexandria: Side; statements: Statement[]; failures: Failure[]; notes: Record<string, number>; missing: number }
export interface Kept { ledger: MemoryPurchase[]; plain: PlainRow[]; /** The clock of a company is the moment it was first asked about, so a second run reads the same answers the same way. */ started: Record<string, string>; calls: Record<string, { ms: number; http: number | null; code: string | null }>; done: Record<string, Done>; /** What the paid test was started against. It cannot change halfway. */ measured_against?: "automated_reference" | "human_truth" }
export const nothing = (): Kept => ({ ledger: [], plain: [], started: {}, calls: {}, done: {} });
export interface Io { fetch: FetchLike; say(s: string): void; key(which: "firecrawl" | "apify"): string; confirm(question: string, answer: string): boolean; load(): Kept; save(k: Kept): void; read(file: string): unknown; write(name: string, v: unknown): void; now(): Date; clock(): number }

/** Claims shown for one company on one path. The same for both, so neither wins by length. */
export const SHOWN = 6;
const USD = USD_PER_CREDIT.free_topup, round = (n: number) => +n.toFixed(5);
const site = (u: string | null | undefined) => (u ? registrableDomain(u) : null);
const uniq = <T>(xs: T[]) => [...new Set(xs)];

// ── plain Firecrawl and Apify: written down before, never bought twice ──

/** The most one request can cost. An address this test does not use is refused. */
function worst(url: string, body: string): PlainRow["max"] {
  const u = new URL(url), b = JSON.parse(body || "{}");
  if (u.origin === "https://api.firecrawl.dev" && u.pathname === "/v2/search") return { credits: b.sources.length * Math.ceil(b.limit / 10) * 2, usd: 0 };
  if (u.origin === "https://api.firecrawl.dev" && u.pathname === "/v2/scrape" && !b.alexandria) return { credits: 1, usd: 0 };
  const cap = Number(u.searchParams.get("maxTotalChargeUsd"));
  if (u.origin === "https://api.apify.com" && cap > 0) return { credits: 0, usd: cap };
  throw new Error(`not part of this test: ${u.origin}${u.pathname}`);
}
/** What it did cost. Apify does not say, so its published prices are used, with the whole start allowance. */
function actual(url: string, http: number, body: string, max: PlainRow["max"]): PlainRow["max"] {
  let d: unknown = null; try { d = JSON.parse(body); } catch { /* no document, no charge */ }
  const o = d as { creditsUsed?: unknown; data?: { metadata?: unknown } } | null;
  if (http >= 400) return { credits: 0, usd: 0 };
  if (url.includes("/v2/search")) { const n = o?.creditsUsed; return { credits: typeof n === "number" && n >= 0 ? n : max.credits, usd: 0 }; }
  if (url.includes("/v2/scrape")) return { credits: o?.data ? documentCredits(o.data.metadata, 1).credits : 0, usd: 0 };
  const rows = Array.isArray(d) ? d.length : 0, lookup = url.includes(COMPANY_RECORD_ACTOR.actorId.replace("/", "~"));
  return { credits: 0, usd: Math.min(max.usd, round(lookup ? COMPANY_RECORD_ACTOR.perStartUsd + COMPANY_RECORD_ACTOR.perItemUsd * rows : 0.01 + 0.001 * rows)) };
}
export const plainSpent = (rows: readonly PlainRow[]) => rows.reduce((n, r) => r.state === "released" ? n : { credits: n.credits + (r.state === "answered" ? r.credits : r.max.credits), usd: round(n.usd + (r.state === "answered" ? r.usd : r.max.usd)) }, { credits: 0, usd: 0 });

interface Run { k: Kept; io: Io; offline: boolean; halt: string | null; missing: number; keys: { firecrawl: string; apify: string }; config: AlexandriaConfig; ledger: ReturnType<typeof journal>; at: Date; profile: Profile; criteria: MissionCriterion[] }

function plainFetch(r: Run, about: string, path: PlainRow["path"], heard: (row: PlainRow) => void = () => {}): FetchLike {
  return async (url, init) => {
    const key = `${url}\n${init.body ?? ""}`, old = r.k.plain.findLast((x) => x.key === key && x.state !== "released"), again = (x: PlainRow) => { heard(x); return new Response(x.body, { status: x.http ?? 200 }); };
    if (old?.state === "answered") return again(old);
    if (old) { heard(old); throw new Error("unclear: not asked again"); }
    if (r.offline) { r.missing++; throw new Error("no stored answer"); }
    if (r.halt) throw new Error("the test has stopped");
    const max = worst(url, init.body ?? ""), used = plainSpent(r.k.plain);
    if (used.credits + spent(r.ledger.rows) + max.credits > CAP.credits || used.usd + max.usd > CAP.apify_usd + 1e-9) { r.halt = "the approved limit would be passed"; throw new Error(r.halt); }
    const row: PlainRow = { key, about, path, state: "sent", max, credits: 0, usd: 0, ms: 0, http: null, body: "" }, t = r.io.clock();
    r.k.plain.push(row); r.io.save(r.k);
    try {
      const a = await r.io.fetch(url, init); row.http = a.status; row.body = await a.text(); row.ms = Math.round(r.io.clock() - t);
      const apify = url.startsWith("https://api.apify.com");
      // A refusal ran nothing and cost nothing. It is asked again on the next run, once the cause is gone.
      if ([401, 402, 429].includes(a.status) || (apify && [403, 404].includes(a.status))) { row.state = "released"; r.halt = `${apify ? "Apify" : "Firecrawl"} answered ${a.status}`; }
      // Apify also answers 400 for a run that started and failed. Firecrawl bills documents only, so its own
      // "success: false" (a site that blocks it, for example) is a clear answer that cost nothing.
      else if (apify ? a.status >= 400 : (a.status >= 500 || a.status === 408) && !/"success"\s*:\s*false/.test(row.body)) row.state = "unclear";
      else { row.state = "answered"; Object.assign(row, actual(url, a.status, row.body, max)); if (row.credits > max.credits) r.halt = `a price was higher than approved: ${row.credits} instead of ${max.credits}`; }
    } catch (e) { row.state = "unclear"; row.ms = Math.round(r.io.clock() - t); r.io.save(r.k); heard(row); twoUnclear(r); throw e; }
    r.io.save(r.k); twoUnclear(r);
    return again(row);
  };
}
/** Two charges nobody can explain end the test (QUALITY_BENCHMARK_PLAN.md, "Stop at once if"). */
function twoUnclear(r: Run) { const n = r.k.plain.filter((x) => x.state === "unclear" || x.state === "sent").length + r.ledger.rows.filter((x) => x.state === "uncertain" || x.state === "reserved").length; if (n >= 2) r.halt ??= `${n} charges are unclear`; }

// ── Alexandria, through the product's own plan, policy, ledger and reader ──

/** After these nothing more is bought: the account, the key, the approval or a charge needs a person. */
const HALT = new Set<LookupResult["status"]>(["disabled", "workspace_not_allowed", "no_approval", "plan_changed", "not_configured", "ledger_unavailable", "not_recorded", "month_cap", "mission_cap", "key_rejected", "out_of_credits", "charge_unknown", "needs_terms", "terms_not_accepted", "stopped"]);
async function ask(r: Run, about: string, agent: Agent, needs: Need[], ctx: Context, most: number): Promise<{ results: LookupResult[]; data: unknown[] }> {
  if (r.halt) return { results: [], data: [] };
  const plan = await planLookups(agent, needs), scope = { workspaceId: WS, missionId: `paired-${about}` };
  if (plan.skipped.length) throw new Error(`${about}: not a valid question: ${plan.skipped.map((s) => s.need).join(", ")}`);
  const timed: FetchLike = async (url, init) => {
    if (r.offline) { r.missing++; throw new Error("no stored answer"); }
    const id = init.headers["x-request-id"], t = r.io.clock(), row = { ms: 0, http: null as number | null, code: null as string | null }; r.k.calls[id] = row;
    try { const a = await r.io.fetch(url, init), body = await a.text(); row.http = a.status; try { const c = JSON.parse(body)?.data?.alexandria?.[0]?.error?.code; if (typeof c === "string") row.code = c.slice(0, 60); } catch { /* not JSON */ } return new Response(body, { status: a.status }); }
    finally { row.ms = Math.round(r.io.clock() - t); }
  };
  const approval = { ...scope, planHash: plan.planHash, capabilities: plan.capabilities, maxCredits: most, contactAuthorization: false, approvedBy: "operator", approvedAt: r.at.toISOString() };
  const results = await runLookups(plan, approval, scope, ctx, { config: { ...r.config, apiKey: r.keys.firecrawl }, ledger: r.ledger, fetch: timed, now: () => r.at });
  for (const [n, x] of results.entries()) if (!r.offline && (HALT.has(x.status) || x.credits > plan.steps[n].maxCredits)) r.halt ??= `${x.capability}: ${x.credits > plan.steps[n].maxCredits ? "the price was higher than approved" : x.status}`;
  if (!r.offline) twoUnclear(r);
  const data = results.map((x) => (r.ledger.rows.find((y) => y.key === x.provenance?.requestId)?.result as Outcome & { data?: unknown } | undefined)?.data);
  return { results, data };
}

// ── one company ──

const words = (s: string) => ` ${normalizeCompany(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
/** Does the site itself give this name? Not finding it proves nothing, so the answer is then unknown, never no. */
export function siteCheck(name: string, asked: string, row: PlainRow | null): SiteCheck {
  let d: { markdown?: unknown; metadata?: Record<string, unknown> } | null = null; try { d = JSON.parse(row?.body ?? "")?.data ?? null; } catch { /* unread */ }
  const m = d?.metadata ?? {}, status = Number(m.statusCode ?? row?.http), landed = site(typeof m.url === "string" ? m.url : null), text = [m.title, m.ogSiteName, m.ogTitle, d?.markdown].filter((x): x is string => typeof x === "string").join(" \n ");
  if (row?.state !== "answered" || !d) return { website: asked, names_company: null };
  if (status === 404 || status === 410) return { website: asked, names_company: false };
  return { website: asked, names_company: status < 400 && words(text.slice(0, 60_000)).includes(words(name)) ? true : null, redirects_to: landed && landed !== site(asked) ? landed : null };
}

const lead = (c: Company, domain: string | null, linkedinUrl: string | null): VerifyLead => ({ leadId: c.id, accountId: c.id, contactId: null, status: "new", planId: null, leadType: null, name: c.name, domain, linkedinUrl, providerIndustry: null, providerEmployees: null, providerLocation: null, leadRaw: {}, accountRaw: {} });

/** Today's lookup and its verdict. With a website known from elsewhere, the same bought records are read again: free. */
async function whoIsIt(r: Run, c: Company, domain: string | null) {
  const run = pipelineApifyInvoker({ token: r.keys.apify, fetch: plainFetch(r, c.id, "today") }), rows: Record<string, unknown>[] = [];
  const invoke: ActorInvoker = async (...a) => { const x = await run(...a); rows.push(...x.items as Record<string, unknown>[]); return x; };
  const found = await lookupNamedCompanies([{ name: c.name, ...(domain ? { domain } : {}) }], invoke, { maxUsd: APIFY.lookup, now: r.at, idPrefix: c.id });
  const how = found.resolutions[0], page = how?.state === "resolved" ? how.linkedinUrl : null, own = page ? found.companies[0] : null, website = site(own?.domain);
  // The product reads this record a second time by its address. The lookup already returned it, so it is not bought again.
  const raw = own ? rows.map((x) => normalizeLinkedInCompanyEnriched(x)).find((x) => x.external_source_id === own.recordId) : null;
  const evidence = raw ? observationFromCompany(raw, { capability: "company_details_enrichment", actor_key: COMPANY_RECORD_ACTOR.key, provider: "apify", route_id: "paired_test", plan_version: null, provider_call_id: null, mission_id: null, observed_at: r.at.toISOString() }).evidence : [];
  const verdict = (d: string | null): boolean | "unknown" => {
    const record: StoredRecord | null = evidence.length ? { evidence, facts: null, observed_at: r.at.toISOString(), identity: evidenceIdentity(evidence, { domains: d ? [d] : [], linkedinUrls: page ? [page] : [] }) } : null;
    const v = verdictOf(qualifyWith(lead(c, d, page), r.criteria, record, null, r.at).eligibility);
    return v === "qualified" ? true : v === "rejected" ? false : "unknown";
  };
  return { website, why: found.stopped ? "lookup_failed" : how?.state ?? "not_found", verdict };
}

async function statement(c: Company, s: LisaSignal, tools: string[]): Promise<Statement> {
  const kind = s.category === "hiring" ? "opening" : s.evidence.every((e) => e.domain === "sec.gov") ? "filing" : "event";
  return { id: `${c.id}-${(await sha256(s.dedupe_key)).slice(0, 8)}`, about: c.id, kind, says: s.title, date: s.event_date, dated: !!s.event_date && (s.date_precision === "day" || s.date_precision === "month"), link: s.source_url, quote: (s.evidence[0]?.excerpt || s.description).slice(0, 400), tools: uniq(tools).sort() };
}
const at = (u: string) => normalizeUrl(u) ?? u;
const newest = (xs: Statement[]) => xs.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.id.localeCompare(b.id)).slice(0, SHOWN);

export async function company(r: Run, c: Company, opensFiling: boolean, most: number): Promise<Done> {
  const notes: Record<string, number> = {}, note = (k: string, n = 1) => { if (n) notes[k] = (notes[k] ?? 0) + n; }, before = r.missing;
  // ── today ──
  const who = await whoIsIt(r, c, null), plain = plainFetch(r, c.id, "today");
  const subject = (domain: string | null, categories: LisaCategory[]): WatchSubject => ({ kind: "tracked_company", domain, name: c.name, origin: "watchlist", categories, cadence_minutes: 0, limits: { max_searches: 1, max_source_reads: 2 } });
  const pass = await runPass({ workspace_id: WS, subject: subject(who.website, [r.profile.category]), brain: null, now: r.at, method: "lisa_v2_on_demand", limit: 5, sources_per_query: 2, budget: countingBudget(1), max_pages: 2,
    source: firecrawlSource(r.keys.firecrawl, plain as typeof fetch, { now: () => r.at }), reader: { pages: firecrawlPageSource(r.keys.firecrawl, plain as typeof fetch), model: null, budget: countingBudget(2) },
    store: { record: () => Promise.resolve({ status: "new", event_id: null }) } });
  // The company's own page, when LISA read one, is how today's path learns an address without a record.
  const read = uniq(pass.signals.map((s) => site(s.company_domain)).filter((d): d is string => !!d)), mine = who.website ?? (read.length === 1 ? read[0] : null);
  const told = await Promise.all(pass.signals.map((s) => statement(c, s, ["today"]))), today = newest(told);
  note("today_claims_not_shown", told.length - today.length);

  // ── with Alexandria: which website? ──
  const first = await ask(r, c.id, "lisa", [{ need: "company_website", name: c.name }], { knownAddresses: mine ? [{ domain: mine, from: "company_record" }] : [] }, most), choice = first.results[0]?.evidence?.website ?? null;
  let theirs: string | null = null, why: string = choice?.why ?? first.results[0]?.status ?? "not_asked";
  const candidates = choice?.website ? [choice.website] : choice?.why === "several_companies" ? choice.candidates.map((x) => x.website) : [];
  if (mine && candidates.some((x) => site(x) === mine)) { theirs = mine; why = "same_as_today"; }
  else if (choice && candidates.length && candidates.length <= 3) {
    const checks: SiteCheck[] = [];
    for (const w of candidates) { let row: PlainRow | null = null; await firecrawlPageSource(r.keys.firecrawl, plainFetch(r, c.id, "site_check", (x) => { row = x; }) as typeof fetch).fetch(`https://${w}/`, { signal: AbortSignal.timeout(30_000) }); checks.push(siteCheck(c.name, w, row)); }
    // One exact name is still only a name until its own site says so.
    const settled = choice.website ? (checks[0].names_company && !checks[0].redirects_to ? choice : null) : settleWebsite(choice, checks);
    theirs = settled?.website ?? null; why = theirs ? "confirmed_on_site" : "not_confirmed_on_site";
  } else if (candidates.length > 3) why = "too_many_companies_with_this_name";
  // Two different answers are a question for a person, not a choice between tools.
  const differ = !!mine && !!theirs && site(theirs) !== mine, website = differ ? null : site(theirs) ?? mine;
  if (differ) why = "two_different_addresses"; else if (!theirs && mine) why = `today's (${why})`;

  // ── with Alexandria: the company itself ──
  const lookups = [...first.results], found: Observation[] = [], from = new Map<string, string[]>();
  if (website) {
    const about = { name: c.name, domain: website }, ctx: Context = { about, category: r.profile.category, watchTitles: r.profile.watch_titles };
    const needs: Need[] = [{ need: "company_events", domain: website }, { need: "company_openings", domain: website }, ...(c.board ? [{ need: "company_openings", domain: website, board: { ...c.board, confirmed: true } } as Need] : []), ...(c.check_filings ? [{ need: "funding_filing", name: c.name } as Need] : [])];
    const plan = await planLookups("lisa", needs), got = await ask(r, c.id, "lisa", needs, ctx, most);
    lookups.push(...got.results);
    for (const [n, x] of got.results.entries()) {
      let rows = x.evidence?.observations ?? [];
      const filing = x.need === "funding_filing" ? rows[0] : null;
      if (filing && opensFiling && !r.halt) {
        const cik = filing.attributes.issuer_cik, detail = await ask(r, c.id, "lisa", [{ need: "filing_detail", accession: String(filing.attributes.filing_id), ...(cik ? { cik: String(cik) } : {}) }], ctx, most);
        lookups.push(...detail.results);
        const notice = detail.results[0]?.evidence?.raw; if (notice) rows = translate(plan.steps[n], got.data[n], { ...ctx, notice }, r.at).observations;
      }
      for (const [k, v] of Object.entries(x.evidence?.left_out ?? {})) note(k, v);
      found.push(...rows);
      // The board is kept when PredictLeads lists the same vacancy. Both brought it, so neither was needed for it alone.
      for (const o of rows) {
        const also = x.need !== "company_openings" ? [] : got.results.filter((y, m) => m !== n && y.need === "company_openings" && got.data[m] !== undefined && translate(plan.steps[m], got.data[m], ctx, r.at).observations.some((u) => foldRepeatedPostings([[o], [u]]).groups.flat().length === 1)).map((y) => y.capability);
        from.set(at(o.source_url), uniq([...(from.get(at(o.source_url)) ?? []), x.capability, ...also]));
      }
    }
  } else note("not_asked_without_a_website");
  const extra = await Promise.all(buildSignals(WS, subject(website, uniq([r.profile.category, "hiring", "funding"])), found, null, r.at, "lisa_v2_on_demand", "alexandria").signals.map((s) => statement(c, s, s.evidence.flatMap((e) => from.get(at(e.url)) ?? []))));
  // The same event from both is one claim, and then neither tool was needed for it on its own.
  const more = newest(extra.filter((x) => !told.some((y) => y.id === x.id))); note("alexandria_claims_not_shown", extra.length - more.length - extra.filter((x) => told.some((y) => y.id === x.id)).length);
  const statements = [...today, ...more].map((x) => ({ ...x, tools: uniq([...x.tools, ...(extra.find((y) => y.id === x.id)?.tools ?? [])]) }));

  const bad = ["found", "nothing_found"], failures: Failure[] = [
    ...r.k.plain.filter((x) => x.about === c.id && (x.state === "unclear" || x.state === "sent" || (x.http ?? 200) >= 400)).map((x, n) => ({ id: `${c.id}-plain-${n}`, about: c.id, path: (x.path === "today" ? "today" : "with_alexandria") as Arm, asked: x.key.split("\n")[0].split("?")[0], http: x.http ?? "no answer", code: null, we_called_it: x.state === "answered" ? "no charge" : "charge unclear, held at the highest price" })),
    ...lookups.filter((x) => !bad.includes(x.status)).map((x, n) => { const row = r.ledger.rows.findLast((y) => y.missionId === `paired-${c.id}` && y.capability === x.capability), k = row ? r.k.calls[row.key] : undefined; return { id: `${c.id}-alexandria-${n}`, about: c.id, path: "with_alexandria" as const, asked: x.capability, http: k?.http ?? "no answer", code: x.detail ?? k?.code ?? null, we_called_it: x.status }; })];
  // A record found only by name is read again with the settled address: that can settle two pages of one name.
  const again = website && website !== who.website && who.why !== "lookup_failed" ? await whoIsIt(r, c, website) : who;
  return { id: c.id, today: { website: mine, why: who.website ? "company_record" : mine ? "own_page" : who.why, fits: who.verdict(mine), claims: today.map((x) => x.id) }, with_alexandria: { website, why, fits: differ ? "unknown" : again.verdict(website), claims: statements.map((x) => x.id) }, statements, failures, notes, missing: r.missing - before };
}

// ── the questions that are not about one company ──

async function role(r: Run, n: number): Promise<Done> {
  const id = `role-${n + 1}`, q = r.profile.roles[n], before = r.missing, made = async (path: Arm, o: Observation, tool: string): Promise<Statement> => ({ id: `${id}-${(await sha256(`${path}|${o.source_url}`)).slice(0, 8)}`, about: id, kind: "role", says: `${o.company_name}: ${o.title}`, date: o.event_date, dated: o.date_precision !== "approximate" && !!o.event_date, link: o.source_url, quote: o.excerpt.slice(0, 400), tools: [tool] });
  const jobs = await apifyJobsSource(r.keys.apify, plainFetch(r, id, "today") as typeof fetch).search({ keywords: [q.title], location: q.country, max_results: JOBS_EACH, posted_within_days: 30 }), seen = new Set<string>();
  const mine = jobs.postings.map((p) => extractJobPosting(p, { watchTitles: [q.title], now: r.at, windowDays: 30 }, seen).observation).filter((o): o is Observation => !!o);
  const got = await ask(r, id, "lisa", [{ need: "companies_hiring", titles: [q.title], country: q.country, limit: JOBS_EACH }], {}, 4 * JOBS_EACH), theirs = got.results[0]?.evidence?.observations ?? [];
  const a = await Promise.all(mine.map((o) => made("today", o, "apify"))), b = await Promise.all(theirs.map((o) => made("with_alexandria", o, "hirebase/jobs/search"))), side = (xs: Statement[]): Side => ({ website: null, why: "", fits: "unknown", claims: xs.map((x) => x.id) });
  return { id, today: side(a), with_alexandria: side(b), statements: [...a, ...b], failures: [], notes: { ...got.results[0]?.evidence?.left_out }, missing: r.missing - before };
}
async function topic(r: Run, n: number): Promise<Done> {
  const id = `topic-${n + 1}`, q = r.profile.topics[n], before = r.missing, got = await ask(r, id, "lyra", [{ need: "search_interest", terms: [q.term], geo: q.geo }, { need: "related_searches", term: q.term, geo: q.geo }], {}, 10);
  const [i, rel] = got.data, interest = i ? mapSearchInterest(i, { terms: [q.term], geo: q.geo }).terms[0] : null, related = rel ? mapRelatedSearches(rel, q).related : null, list = (related?.queries ?? []).slice(0, 8).map((x) => x.query);
  const s: Statement[] = interest || list.length ? [{ id: `${id}-web`, about: id, kind: "topic", says: interest ? says(interest) : `Web searches around "${q.term}"`, date: null, dated: false, link: `https://trends.google.com/trends/explore?date=today%2012-m&geo=${encodeURIComponent(q.geo)}&q=${encodeURIComponent(q.term)}`, quote: list.length ? `People who searched for it also searched: ${list.join(", ")}` : "", tools: got.results.filter((x) => x.status === "found").map((x) => x.capability) }] : [];
  const none: Side = { website: null, why: "", fits: "unknown", claims: [] };
  return { id, today: none, with_alexandria: { ...none, claims: s.map((x) => x.id) }, statements: s, failures: [], notes: {}, missing: r.missing - before };
}

// ── the judges ──

/** Mixed, and without the path, the tool or the price. The link can still give a hint: nothing can hide that. */
export async function judgeSheet(done: readonly Done[], companies: readonly Company[], profile: Profile) {
  const rows = done.flatMap((d) => d.statements), order = new Map(await Promise.all(rows.map(async (s) => [s.id, await sha256(`order|${s.id}`)] as const)));
  const who = (id: string) => { const c = companies.find((x) => x.id === id); return c ? c.name : id.startsWith("role-") ? `Companies hiring: ${profile.roles[Number(id.slice(5)) - 1]?.title}` : "Topic for content"; };
  return { judged_by: "", knew_the_path: false, how: "supported: does the link show exactly this? would_act: would you contact this company, or write about this topic, because of it? same_as: the id of another line about the same company that already says this.",
    claims: rows.sort((a, b) => a.about.localeCompare(b.about, "en", { numeric: true }) || order.get(a.id)!.localeCompare(order.get(b.id)!)).map((s) => ({ id: s.id, about: who(s.about), says: s.says, date: s.date, link: s.link, quote: s.quote, supported: null as boolean | null, would_act: null as boolean | null, same_as: null as string | null })) };
}
export type JudgeSheet = Awaited<ReturnType<typeof judgeSheet>>;
export interface FailureSheet { how: string; failures: (Failure & { right: boolean | null })[] }

export function collect(k: Kept, ledger: readonly MemoryPurchase[], sheets: readonly JudgeSheet[], failures: FailureSheet): { problems: string[]; results: Results | null } {
  const problems: string[] = [], judges = uniq(sheets.map((s) => s.judged_by.trim().toLowerCase())), done = Object.values(k.done);
  if (judges.length !== 2 || judges.includes("")) problems.push(`two judges are needed, with their names: ${judges.filter(Boolean).length}`);
  // A judge may give two sheets, one per part. The line they answered counts.
  const said = (id: string) => judges.map((j) => { const own = sheets.filter((s) => s.judged_by.trim().toLowerCase() === j).flatMap((s) => s.claims).filter((c) => c.id === id); return own.find((c) => typeof c.supported === "boolean") ?? own[0]; });
  const open = done.flatMap((d) => d.statements).filter((s) => { const x = said(s.id); return x.length < 2 || x.some((y) => typeof y?.supported !== "boolean" || typeof y?.would_act !== "boolean"); });
  if (open.length) problems.push(`not answered by both judges: ${open.length} lines, first ${open[0].id}`);
  const unmarked = done.flatMap((d) => d.failures).filter((f) => typeof failures.failures.find((x) => x.id === f.id)?.right !== "boolean"); if (unmarked.length) problems.push(`failures.json: ${unmarked.length} without an answer`);
  const lost = done.filter((d) => d.missing).map((d) => d.id); if (lost.length) problems.push(`answers missing for ${lost.join(", ")}`);
  if (problems.length) return { problems, results: null };

  const cost = (id: string, arm: Arm) => {
    const plain = k.plain.filter((x) => x.about === id && x.state !== "released" && (arm === "with_alexandria" || x.path === "today")), bought = arm === "today" ? [] : ledger.filter((x) => x.missionId === `paired-${id}` && x.state !== "released"), p = plainSpent(plain), clear = <T extends { state: string }>(xs: T[], ok: string) => xs.filter((x) => x.state !== ok);
    const credits = p.credits + spent([...bought]), twice = plain.filter((x, n) => plain.findIndex((y) => y.key === x.key) !== n).reduce((n, x) => n + x.credits, 0) + bought.filter((x, n) => bought.findIndex((y) => y.question === x.question) !== n).reduce((n, x) => n + (x.actual ?? x.credits), 0);
    return { credits, held: clear(plain, "answered").reduce((n, x) => n + x.max.credits, 0) + clear([...bought], "settled").reduce((n, x) => n + x.credits, 0), usd: round(credits * USD + p.usd), seconds: +((plain.reduce((n, x) => n + x.ms, 0) + bought.reduce((n, x) => n + (k.calls[x.key]?.ms ?? 0), 0)) / 1000).toFixed(1), bought_twice: twice };
  };
  const claims = (d: Done, arm: Arm): Claim[] => {
    const ids = d[arm].claims, group = new Map(ids.map((x) => [x, x])), top = (x: string): string => group.get(x) === x ? x : top(group.get(x)!);
    // One judge is enough to call it a repeat. The line shown first stands, and only if this path shows both.
    for (const id of ids) for (const j of said(id)) if (j?.same_as && ids.includes(j.same_as)) { const [a, b] = [top(id), top(j.same_as)].sort((x, y) => ids.indexOf(x) - ids.indexOf(y)); group.set(b, a); }
    return ids.map((id) => { const s = d.statements.find((x) => x.id === id)!, j = said(id); return { id, kind: s.kind as Claim["kind"], dated: s.dated, supported: j.every((x) => x!.supported), useful: j.every((x) => x!.would_act), repeats: top(id) === id ? null : top(id), tools: arm === "today" ? ["today"] : s.tools }; });
  };
  const failed = (d: Done, arm: Arm) => { const xs = d.failures.filter((f) => arm === "with_alexandria" || f.path === "today"); return { seen: xs.length, labelled_right: xs.filter((f) => failures.failures.find((x) => x.id === f.id)!.right).length }; };
  const arms: Arm[] = ["today", "with_alexandria"], own = done.filter((d) => /^c\d+$/.test(d.id));
  const results: Result[] = own.flatMap((d) => arms.map((arm): Result => ({ id: d.id, arm, website: d[arm].website, fits: d[arm].fits, claims: claims(d, arm), ...cost(d.id, arm), failures: failed(d, arm) })));
  const aside = (question: Aside["question"], prefix: string, arm: Arm): Aside | null => {
    const ds = done.filter((d) => d.id.startsWith(prefix)), cs = ds.flatMap((d) => claims(d, arm)).filter((c) => !c.repeats), both = ds.reduce((n, d) => n + cost(d.id, "with_alexandria").usd, 0), today = ds.reduce((n, d) => n + cost(d.id, "today").usd, 0);
    return ds.length ? { question, arm, tools: uniq(cs.flatMap((c) => c.tools)), claims: cs.length, supported: cs.filter((c) => c.supported).length, useful: cs.filter((c) => c.supported && c.useful).length, usd: round(arm === "today" ? today : both - today) } : null;
  };
  const by: Record<string, number> = {}; for (const x of ledger) if (x.state !== "released") by[x.capability] = (by[x.capability] ?? 0) + (x.actual ?? x.credits);
  return { problems, results: { ...(k.measured_against === "automated_reference" ? { measured_against: k.measured_against } : {}), tested_on: Object.values(k.started).sort()[0].slice(0, 10), judges, judges_saw_the_path: sheets.some((s) => s.knew_the_path), results, credits_by_tool: by, asides: [aside("companies_by_role", "role-", "today"), aside("companies_by_role", "role-", "with_alexandria"), aside("search_topics", "topic-", "with_alexandria")].filter((x): x is Aside => !!x) } };
}

// ── the command ──

export function criteriaFor(p: Profile): MissionCriterion[] {
  const { country, employees } = p.ideal_customer, none = { role_families: [], company_types: [], geographies: [], employee_range: { min: null, max: null } };
  const m = compileLeadMission({ originalUserQuery: `Find companies headquartered in ${country} with ${employees.min} to ${employees.max} employees`, requestedCount: 1, proposal: { requested_opportunity_count: 1, requested_contact_ready_count: null, company_types: [], soft_preferences: [], preferred_signals: [], adjacent_signals: [], excluded_signals: [], allowed_broadening: none, required_evidence: [], preferred_source_strategy: [], evaluation_instructions: "", founder_unlock_recommended: false, confidence: 1, unknowns: [], geographies: [country], employee_range: employees, decision_maker_roles: [], hard_constraints: [{ field: "geography", operator: "in", value: [country], reason: "headquarters" }], disallowed_broadening: ["geography", "employee_range"], required_capabilities: ["general_company_discovery"] } as never });
  return requirementsFromMission(m.final_mission as never).criteria;
}
export function checkProfile(p: Profile): string[] {
  const bad: string[] = [];
  let dims: string[] = []; try { dims = criteriaFor(p).filter((c) => c.kind === "hard").map((c) => c.dimension).sort(); } catch { /* reported below */ }
  if (JSON.stringify(dims) !== JSON.stringify(["company_size", "geography"])) bad.push(`the ideal customer must be one country and one size range; it was read as: ${dims.join(", ") || "nothing"}`);
  if (!p.watch_titles.length) bad.push("no job titles to watch");
  if (p.roles.length > SEARCHES || p.topics.length > TERMS) bad.push(`at most ${SEARCHES} role searches and ${TERMS} topics are approved`);
  return bad;
}
const FREE = /^--(rebuild|(live|collect|recover|truth|automated|websites|terms-accepted)=.+)$/;

export async function main(args: string[], companies: Company[], profile: Profile, io: Io): Promise<number> {
  const flag = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, odd = args.find((a) => !FREE.test(a));
  if (odd) { io.say(`Unknown option: ${odd}`); return 2; }
  const live = flag("live"), recover = flag("recover"), rebuild = args.includes("--rebuild"), marks = flag("collect");
  if ([live, recover, marks, rebuild || null].filter((x) => x !== null).length > 1) { io.say("One thing at a time: --live, --rebuild, --collect or --recover."); return 2; }
  if (live !== null && live !== "first" && live !== "rest") { io.say("Use --live=first or --live=rest"); return 2; }
  const k = io.load(), r: Run = { k, io, offline: rebuild, halt: null, missing: 0, keys: { firecrawl: "fc-offline", apify: "offline" }, at: io.now(), profile, criteria: criteriaFor(profile), ledger: null as never,
    config: { enabled: true, workspaces: new Set([WS]), testingWorkspaces: new Set([WS]), monthlyCredits: CAP.credits, /* A rebuild only reads what was bought after the terms were accepted. */ termsAccepted: new Set(rebuild ? pilots().map((c) => providerOf(c.id)) : (flag("terms-accepted") ?? "").split(",").map((s) => s.trim()).filter(Boolean)), customerUseConfirmed: new Set(), apiKey: null } };
  r.ledger = journal({ load: () => k.ledger, save: (rows) => { k.ledger = rows; if (!rebuild) io.save(k); }, now: () => recover ? io.now() : r.at }, CAP.credits);

  if (recover) {
    const row = r.ledger.rows.find((x) => x.key === recover);
    if (!row) { io.say("That id is not in out/test.json."); return 1; }
    if (!r.config.termsAccepted.has(providerOf(row.capability))) { io.say(`Add --terms-accepted=${providerOf(row.capability)}. Nothing was sent.`); return 1; }
    if (!io.confirm(`Repeat ${row.capability} under the same id. It costs nothing if Firecrawl finished it, and at most ${row.credits} credits if it never arrived.`, "RECOVER")) { io.say("Nothing sent."); return 1; }
    const x = await recoverPurchase(WS, recover, { config: { ...r.config, apiKey: io.key("firecrawl") }, ledger: r.ledger, fetch: io.fetch, now: io.now });
    io.say(JSON.stringify(x)); return x.status === "settled" || x.status === "released" ? 0 : 1;
  }
  if (marks) {
    const x = collect(k, k.ledger, marks.split(",").map((f) => io.read(f) as JudgeSheet), io.read("out/failures.json") as FailureSheet);
    for (const p of x.problems) io.say(`problem: ${p}`);
    if (!x.results) return 1;
    io.write("results.json", x.results); io.say(`${x.results.results.length / 2} companies collected in out/results.json. Score it with paired.ts --score.`); return 0;
  }

  const bad = [...checkCompanies(companies), ...checkProfile(profile)], cost = await maximumCost(companies), detail = opened(companies);
  const firstTen = companies.slice(0, FIRST_PART).map((c) => c.id), part = live === "first" ? companies.slice(0, FIRST_PART) : live === "rest" ? companies.slice(FIRST_PART) : companies;
  const jobs: { id: string; credits: number; usd: number; go: () => Promise<Done> }[] = [
    ...part.map((c) => ({ id: c.id, credits: cost.each[c.id].credits, usd: cost.each[c.id].apify_usd, go: () => company(r, c, detail.has(c.id), cost.each[c.id].credits) })),
    ...(live === "first" ? [] : [...profile.roles.map((_, n) => ({ id: `role-${n + 1}`, credits: cost.role, usd: APIFY.role_search, go: () => role(r, n) })), ...profile.topics.map((_, n) => ({ id: `topic-${n + 1}`, credits: cost.topic, usd: 0, go: () => topic(r, n) }))])];
  const usedFor = (id: string) => { const p = plainSpent(k.plain.filter((x) => x.about === id)); return { credits: p.credits + spent(r.ledger.rows.filter((x) => x.missionId === `paired-${id}`)), usd: p.usd }; };
  const used = { credits: plainSpent(k.plain).credits + spent(r.ledger.rows), usd: plainSpent(k.plain).usd };

  if (rebuild) {
    if (!Object.keys(k.started).length) { io.say("Nothing is stored yet."); return 1; }
    for (const j of jobs.filter((x) => k.started[x.id])) { r.at = new Date(k.started[j.id]); r.missing = 0; r.halt = null; k.done[j.id] = await j.go(); if (r.missing) io.say(`${j.id}: ${r.missing} answers are not stored`); }
    // The working copy of the ledger may have noted a question that was never sent. The stored one is kept.
    const stored = io.load(); io.save({ ...stored, done: k.done }); await sheets(io, k, companies, profile);
    io.say(`${Object.keys(k.done).length} parts worked out again. Nothing was sent or bought.`); return 0;
  }

  const todo = jobs.filter((j) => !k.done[j.id] || k.done[j.id].missing), most = todo.reduce((n, j) => { const u = usedFor(j.id); return { credits: n.credits + Math.max(0, j.credits - u.credits), usd: round(n.usd + Math.max(0, j.usd - u.usd)) }; }, { credits: 0, usd: 0 });
  io.say(`${todo.length} parts to do: ${todo.map((j) => j.id).join(" ")}`);
  io.say(`At most ${most.credits} credits ($${(most.credits * USD).toFixed(2)}) and $${most.usd.toFixed(2)} of Apify. Already used or held: ${used.credits} credits and $${used.usd.toFixed(2)}. Limits: ${CAP.credits} credits and $${CAP.apify_usd.toFixed(2)}.`);
  const fits = used.credits + most.credits <= CAP.credits && used.usd + most.usd <= CAP.apify_usd + 1e-9;
  if (!fits) io.say("That can pass an approved limit, so it will not start. A higher limit is a new approval and a code change.");
  for (const b of bad) io.say(`not ready: ${b}`);
  if (!live) { io.say("Dry run. Nothing was sent."); return 0; }
  if (bad.length || !fits) return 1;
  if (!todo.length) { io.say("This part is done. Nothing was sent."); return 0; }

  const files = flag("truth")?.split(",") ?? [], automated = flag("automated"), today = io.now().toISOString().slice(0, 10), against = automated ? "automated_reference" as const : "human_truth" as const;
  if (automated && files.length) { io.say("Use --truth or --automated, not both. Nothing was sent."); return 2; }
  if (k.measured_against && k.measured_against !== against) { io.say(`This test was started against ${k.measured_against.replace("_", " ")}. It cannot change halfway. Nothing was sent.`); return 1; }
  if (!automated && files.length !== 3) { io.say("Add --truth=a.json,b.json,settled.json. The truth is written down before the test. Nothing was sent."); return 1; }
  let truth: { problems: string[]; rows: readonly Truth[] };
  if (automated) { io.say(MODE); const x = checkAutomated(companies, io.read(automated) as Reference, customerOf(profile), today); truth = { problems: x.problems, rows: x.truth }; }
  else { const [a, b, settled] = files.map((f) => io.read(f) as Sheet); truth = { problems: checkTruth(companies, a, b, settled, customerOf(profile), today).problems, rows: settled.companies }; }
  if (truth.problems.length) { for (const p of truth.problems.slice(0, 20)) io.say(`truth: ${p}`); io.say("Nothing was sent."); return 1; }
  if (live === "rest") {
    let got: Results | null = null; try { got = io.read("out/results.json") as Results; } catch { /* not there */ }
    const proven = flag("websites") ? io.read(flag("websites")!) as SameSite[] : [], open = got ? unchecked(truth.rows, got, proven) : [];
    if (open.length) { io.say(`${UNCHECKED} ${open.join(", ")}. Then add --websites=out/websites.json. Nothing was sent.`); return 1; }
    const seen = got ? score(truth.rows, got, proven) : null, have = new Set(got?.results.map((x) => x.id));
    if (!seen || seen.verdict === "not_usable" || !firstTen.every((id) => have.has(id))) { io.say("The first ten companies are not scored yet. Nothing was sent."); return 1; }
    if (seen.verdict === "stop") { io.say("The first ten companies already break a limit that protects against wrong answers. The test ends here. Nothing was sent."); return 1; }
  }
  const all: Need[] = [{ need: "company_website", name: "x" }, { need: "company_events", domain: "x.com" }, { need: "company_openings", domain: "x.com" }, ...part.flatMap((c) => c.board ? [{ need: "company_openings", domain: "x.com", board: { ...c.board, confirmed: true } } as Need] : []), ...(part.some((c) => c.check_filings) ? [{ need: "funding_filing", name: "x" } as Need] : []), ...(live === "rest" && profile.roles.length ? [{ need: "companies_hiring", titles: ["x"], limit: 1 } as Need] : [])];
  const terms = uniq([...(await Promise.all(all.map((n) => planLookups("lisa", [n])))).flatMap((p) => p.capabilities.map(providerOf)), ...(live === "rest" && profile.topics.length ? ["firecrawl-trends"] : [])]).filter((p) => !r.config.termsAccepted.has(p));
  if (terms.length) { io.say(`Terms not marked as accepted: ${terms.join(", ")}. Nothing was sent.`); return 1; }
  // A lost answer can be fetched for free for a day. Going on without it would leave that company with a hole.
  const lost = r.ledger.rows.find((x) => (x.state === "uncertain" || x.state === "reserved") && x.attempts < RECOVERY_ATTEMPTS && io.now().getTime() - x.createdAt < RECOVERY_WINDOW_HOURS * 3_600_000);
  if (lost) { io.say(`First settle the unclear request for ${lost.capability}: --recover=${lost.key} --terms-accepted=${providerOf(lost.capability)}. Nothing was sent.`); return 1; }
  if (!io.confirm("This spends real money.", `SPEND ${most.credits} CREDITS AND $${most.usd.toFixed(2)}`)) { io.say("Nothing sent."); return 1; }
  k.measured_against = against;
  r.keys = { firecrawl: io.key("firecrawl"), apify: io.key("apify") };
  twoUnclear(r);
  for (const j of todo) {
    if (r.halt) break;
    r.at = new Date(k.started[j.id] ??= io.now().toISOString()); r.missing = 0; io.save(k);
    const d = await j.go();
    if (r.halt) break; // Unfinished: the stored answers are used when it is run again.
    k.done[j.id] = d; io.save(k);
    const u = usedFor(j.id); io.say(`done  ${j.id.padEnd(8)} ${String(u.credits).padStart(3)} credits, $${u.usd.toFixed(3)} Apify; shown: ${d.today.claims.length} today, ${d.with_alexandria.claims.length} with Alexandria; website: ${d.today.website ? "yes" : "no"} / ${d.with_alexandria.website ? "yes" : "no"}`);
  }
  await sheets(io, k, companies, profile);
  const now = { credits: plainSpent(k.plain).credits + spent(r.ledger.rows), usd: plainSpent(k.plain).usd }, unclear = r.ledger.rows.filter((x) => x.state === "uncertain" || x.state === "reserved");
  io.say(`Used or held in total: ${now.credits} of ${CAP.credits} credits and $${now.usd.toFixed(3)} of $${CAP.apify_usd.toFixed(2)}. Compare it with Firecrawl's and Apify's usage pages.`);
  for (const x of unclear) io.say(`UNCLEAR: ${x.capability}. Within 24 hours: --recover=${x.key} --terms-accepted=${providerOf(x.capability)}`);
  for (const x of k.plain.filter((y) => y.state === "unclear" || y.state === "sent")) io.say(`UNCLEAR: ${x.key.split("?")[0].split("\n")[0]} for ${x.about}. Held at ${x.max.credits} credits and $${x.max.usd.toFixed(3)}, and not sent again.`);
  if (r.halt) { io.say(`STOPPED: ${r.halt}. Send me this output before running it again.`); return 1; }
  io.say("Finished. Give out/judge.json to two people, each their own copy, and fill in out/failures.json."); return 0;
}
async function sheets(io: Io, k: Kept, companies: readonly Company[], profile: Profile) {
  const done = Object.values(k.done); if (!done.length) return;
  io.write("judge.json", await judgeSheet(done, companies, profile));
  let old: FailureSheet | null = null; try { old = io.read("out/failures.json") as FailureSheet; } catch { /* first time */ }
  io.write("failures.json", { how: "right: does what we called it fit the answer we got?", failures: done.flatMap((d) => d.failures).map((f) => ({ ...f, right: old?.failures.find((x) => x.id === f.id && x.we_called_it === f.we_called_it)?.right ?? null })) } satisfies FailureSheet);
}

if (import.meta.main) {
  const here = new URL("./", import.meta.url), out = new URL("out/", here), read = (f: string) => JSON.parse(Deno.readTextFileSync(new URL(f, here)));
  const own = (name: string) => { try { return read(`out/${name}.json`); } catch (e) { if (e instanceof Deno.errors.NotFound) return read(`${name}.proposed.json`); throw e; } };
  const write = (n: string, v: unknown) => { Deno.mkdirSync(out, { recursive: true }); const f = new URL(n, out), t = new URL(`${n}.new`, out); Deno.writeTextFileSync(t, JSON.stringify(v, null, 1), { mode: 0o600 }); Deno.renameSync(t, f); };
  Deno.exit(await main(Deno.args, own("companies").companies, own("profile"), {
    fetch: (u, i) => fetch(u, i), say: (s) => console.log(s), now: () => new Date(), clock: () => performance.now(),
    key: (w) => w === "firecrawl" ? hidden("Firecrawl test key (hidden): ") : hidden("Apify token (hidden): ", /^apify_api_[A-Za-z0-9]{20,80}$/, "an Apify token (apify_api_…)"),
    confirm: (q, a) => prompt(`${q}\nType "${a}" to continue:`)?.trim() === a, read, write, save: (k) => write("test.json", k),
    load: () => { try { return read("out/test.json"); } catch (e) { if (e instanceof Deno.errors.NotFound) return nothing(); throw e; } },
  }));
}
