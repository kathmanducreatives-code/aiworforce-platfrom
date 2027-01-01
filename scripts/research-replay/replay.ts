// THE NEW SHARED-RESEARCH RULES ON ANSWERS THAT WERE ALREADY PAID FOR. Free: no key is read, no paid request can be sent.
// It reads out/test.json of the first ten companies and works each company out again with research/ (shared-research-3).
// When out/replay.json of the first version of the rules is there, it is read, left as it is, and printed beside the new result.
//
//   replay.ts --reference=reference/reference.json                 from the saved answers only
//   replay.ts --reference=reference/reference.json --open-pages    also opens public front pages from this computer, free
//   --limit=0.05      dollars one company may cost, as the product would count them
//
// WHAT IT IS NOT. Not the benchmark: that result stays as it was and is printed beside this one. Not a proof either: the
// rules were written after these companies had been seen, so this is the DEVELOPMENT set. A fresh, sealed set decides (seal.ts).
//
// THE COMPARISON WAS CORRECTED ON 2027-01-01. The benchmark stored each link in a cleaned form, without "www." and tracking
// parts; the events here keep it as it came. Both were compared letter by letter, so a finding that was still there read as
// "gone". Now the same article is the same article, and for every finding that is really gone the step is named at which it was
// lost. The rules did not change. The file of the first comparison, out/replay-2.json, is not written again.
//
// THE THIRD VERSION OF THE RULES, also 2027-01-01. A lead needs a company that is PROVEN to be the one meant, a size and country
// that are proven to be its own, and an event told by itself or by two independent sources. Before, "well supported" was enough,
// so one recommendation stood beside the remark that its company was not proven. Results of the second version stay in
// out/replay-2.json, out/replay-2b.json and out/recovery-result.json. This version writes files of its own.
//
// What is printed, and out/replay-3.json, hold ids, counts and fixed words only. No name, address, link or text of a provider.

import { sha256 } from "../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import { readAlexandriaConfig } from "../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import { memoryPurchases } from "../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import { choose, type Need } from "../../supabase/functions/_shared/discoveryProviders/alexandria/plan.ts";
import type { Outcome } from "../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import type { SharedBrainContext } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { COMPANY_RECORD_ACTOR } from "../../supabase/functions/_shared/leadPipeline/canonical.ts";
import { brainLimits, fitDetail } from "../../supabase/functions/_shared/research/brain.ts";
import { readResearchConfig } from "../../supabase/functions/_shared/research/config.ts";
import { type Fit, type Missing, type Objective, OBJECTIVES, RESEARCH_CONTRACT, type ResearchRequest } from "../../supabase/functions/_shared/research/contract.ts";
import { articleKey } from "../../supabase/functions/_shared/research/articles.ts";
import { memoryEvidence } from "../../supabase/functions/_shared/research/evidence.ts";
import { type Gateway, gateway, memoryMeter } from "../../supabase/functions/_shared/research/gateway.ts";
import { claimsFromSite, judgeSite, linkedinSlug, proven } from "../../supabase/functions/_shared/research/identity.ts";
import { research } from "../../supabase/functions/_shared/research/run.ts";
import { extract } from "../../supabase/functions/_shared/lisa/extract.ts";
import { firecrawlSource } from "../../supabase/functions/_shared/lisa/providers.ts";
import { factsFromHtml } from "../../supabase/functions/_shared/research/siteFacts.ts";
import { type Answer, type Ask, askedAbout, CREDIT_USD, namedIn, type Source, SOURCES, type State } from "../../supabase/functions/_shared/research/sources.ts";
import { LEAD_STEPS, STEPS, standing, type Step } from "../../supabase/functions/_shared/research/standing.ts";
import { checkAutomated } from "../alexandria-bench/paired/automated.ts";
import { type Company, customerOf } from "../alexandria-bench/paired/paired.ts";
import { type Done, type Kept, plainSpent, type Profile } from "../alexandria-bench/paired/run.ts";
import { spent as creditsOf } from "../alexandria-smoke/run.ts";
import { checkWebsites } from "../alexandria-bench/paired/websites.ts";
import type { Results } from "../alexandria-bench/paired/paired.ts";
import type { Reference } from "../reference-data/reference.ts";
import { type Follow, followPage, hostOf, isRight, plainlySame, type SameSite, wasChecked } from "../reference-data/sameSite.ts";

export const METHOD = "shared-research-3, replayed on saved answers" as const;
const WS = "00000000-0000-4000-8000-000000000001", IDS = SOURCES.map((s) => s.id);
const read = (k: string) => ({ SHARED_RESEARCH_ENABLED: "true", SHARED_RESEARCH_WORKSPACES: WS, SHARED_RESEARCH_TESTING_WORKSPACES: WS, SHARED_RESEARCH_SOURCES: IDS.join(","), SHARED_RESEARCH_MAX_USD_PER_RUN: "5",
  ALEXANDRIA_ENABLED: "true", ALEXANDRIA_WORKSPACES: WS, ALEXANDRIA_TESTING_WORKSPACES: WS, ALEXANDRIA_MONTHLY_CREDITS: "5000", ALEXANDRIA_TERMS_ACCEPTED: "companyenrich,predictleads,sec-gov,firecrawl-trends", ALEXANDRIA_FIRECRAWL_API_KEY: "none" } as Record<string, string>)[k];

/** The saved answer to one question of the new rules, as the provider sent it. Null: that question was never asked. */
export function savedAnswer(k: Kept, id: string, x: Source, a: Ask): { response: () => Response; row: string } | null {
  const plain = k.plain.filter((r) => r.about === id && r.state === "answered"), body = (r: { key: string }) => JSON.parse(r.key.slice(r.key.indexOf("\n") + 1) || "{}"), give = (r: typeof plain[number] | undefined, text = r?.body) => r ? { response: () => new Response(text, { status: r.http ?? 200 }), row: r.key } : null;
  if (x.id === "firecrawl/company_page") return give(plain.find((r) => r.key.startsWith("https://api.firecrawl.dev/v2/scrape\n") && hostOf(body(r).url) === hostOf(String(a.options.url)) && new URL(body(r).url).pathname === "/"));
  if (x.id === "firecrawl/read_article") return give(plain.find((r) => r.key.startsWith("https://api.firecrawl.dev/v2/scrape\n") && articleKey(String(body(r).url)) === articleKey(String(a.options.url))));
  if (x.id === "firecrawl/company_news") return give(plain.find((r) => r.key.startsWith("https://api.firecrawl.dev/v2/search\n")));
  if (x.id === "apify/company_record") {
    const runs = plain.filter((r) => r.key.includes(COMPANY_RECORD_ACTOR.actorId.replace("/", "~"))), page = a.options.linkedin as string | undefined; if (!page) return give(runs.find((r) => body(r).searches?.length));
    for (const r of runs) { const rows = (JSON.parse(r.body) as { linkedinUrl?: string }[]).filter((y) => linkedinSlug(y.linkedinUrl) === page); if (rows.length) return give(r, JSON.stringify(rows)); }
    return null;
  }
  if (!x.id.startsWith("alexandria/")) return null;
  const c = choose(a.options.need as Need), about = (o: Record<string, unknown>) => String(o.company_id_or_domain ?? o.query ?? o.q ?? "").toLowerCase();
  const row = c && k.ledger.find((r) => r.missionId === `paired-${id}` && r.state === "settled" && r.capability === c.capability && (about(r.request.options) === about(c.options) || plainlySame(about(r.request.options), about(c.options)) !== null));
  if (!row) return null;
  const o = row.result as Outcome & { data?: unknown }, credits = row.actual ?? 0, of = (data: unknown) => () => Response.json({ success: true, data: { creditsCost: credits, alexandria: [{ creditsCost: credits, ...data as object }] } });
  return { row: row.key, response: of(o.kind === "found" ? { data: o.data } : o.kind === "nothing_found" ? { data: [] } : { error: { code: "detail" in o ? o.detail : "unknown" } }) };
}

type Judged = "right" | "WRONG" | "none" | "not_checked"; type FitJudged = "right" | "WRONGLY_A_FIT" | "wrongly_refused" | "not_decided" | "not_checkable";
/**
 * What became of one claim of the old result. `because` is a fixed word, never a text of a source. A step means: the same article
 * is still shown, on that step. "maybe": only another article about the same kind of event at that time is there.
 */
export interface OldClaim { id: string; path: "today" | "only_with_alexandria"; now: Step | "history" | "told_twice" | "maybe" | "gone"; because: string; dated_then: boolean; dated_now: boolean | null }
export interface Finding { id: string; step: Step; dated: boolean; sources: number; support: string; lacks: string[]; /** Did the old result show this article too? */ known_before: boolean }
export const isKept = (c: OldClaim): boolean => (STEPS as readonly string[]).includes(c.now);
/** Answers bought later for this set, and a list of what is still open. Used by recover.ts; the plain replay has neither. */
export interface Later { answer?(id: string, x: Source, a: Ask): { response: () => Response; row: string } | null; open?(id: string, x: Source, a: Ask, s: State): void }
export interface Row {
  id: string; stop: string; website: { today: Judged; with_alexandria: Judged; now: Judged; status: string; why: string; open: number };
  /** How the website was decided. `right_one_was_stated`: did any source name the known address at all? */
  who: { records: number; addresses: number; voices: number; set_aside: number; pages: string[]; right_one_was_stated: boolean | null };
  fit: { truth: Fit; today: FitJudged; with_alexandria: FitJudged; now: FitJudged; because: string[] };
  asked: { source: string; outcome: string; usd: number }[]; /** Questions the new rules would ask and nobody asked then, with the most they cost. */ lacking: { source: string; usd: number }[]; pages_read_free: number;
  findings: Finding[]; not_shown: Record<string, number>; missing: Missing[];
  /** What the old result claimed, one by one. */ old_claims: OldClaim[]; old: { today: { claims: number; dated: number }; with_alexandria: { claims: number; dated: number } };
  /** Bought then, and not asked for by the new rules. */ not_bought_again: { tool: string; credits: number }[];
  /** ATLAS asks about the same company right after LISA. */ second_agent: { asked: number; usd: number };
}

const NEWS = SOURCES.find((x) => x.id === "firecrawl/company_news")!;
const sameArticle = (a: string | null, b: string | null): boolean => !!a && !!b && articleKey(a) === articleKey(b);
const exactDay = (e: { date: string | null; date_precision: unknown }): boolean => !!e.date && e.date_precision !== "approximate";

async function one(k: Kept, c: Company, done: Done, profile: Profile, limit: number, follow: Follow | null, later: Later) {
  const at = new Date(k.started[c.id]), used = new Set<string>(), lacking: Row["lacking"] = []; let now: () => Response = () => { throw new Error("nothing is sent"); }, free = 0;
  const brain = { workspace_id: WS, status: "ready", fingerprint: "replay", canonical: { target_customer: { industries: [], company_size: { min: profile.ideal_customer.employees.min, max: profile.ideal_customer.employees.max }, geography: [profile.ideal_customer.country] } }, recent_changes: [], decisions: [], facts: [], competitors: [], exclusion_refs: [], exclusions: { industries: [], companies: [], geographies: [], keywords: [] } } as unknown as SharedBrainContext;
  const fetch = () => Promise.resolve(now()), io = { firecrawl: { key: "none", fetch }, apify: { token: "none", fetch }, alexandria: { config: readAlexandriaConfig(read), ledger: memoryPurchases({ [WS]: 5000 }, () => at), fetch, approvedBy: "replay" } };
  const real = gateway({ config: readResearchConfig(read), io, meter: memoryMeter(1000) });
  const openPage = async (a: Ask, s: State): Promise<Answer | null> => {
    const url = String(a.options.url), p = await follow!(url).catch(() => null); if (!p || p.status !== 200) return null;
    const f = factsFromHtml({ url, landed: p.hosts.at(-1) ? `https://${p.hosts.at(-1)}/` : null, status: p.status, html: p.text }); free++;
    // Counted at the price the product would pay for this page, so the sums stay comparable.
    const about = askedAbout(s, hostOf(url)); return { outcome: "answered", usd: CREDIT_USD, found: { page: { ...judgeSite(f, about), host: hostOf(url)! }, claims: claimsFromSite(f, about, at.toISOString(), "firecrawl") } };
  };
  const g: Gateway = { refuses: real.refuses, async call(x, a, s, left, ms) {
    if (x.id === "firecrawl/company_page" && follow) { const p = await openPage(a, s); if (p) return p; }
    const saved = savedAnswer(k, c.id, x, a) ?? later.answer?.(c.id, x, a) ?? null; if (!saved) { if (s.request.agent === "lisa") later.open?.(c.id, x, a, s); lacking.push({ source: x.id, usd: a.usd }); return { outcome: "refused", usd: 0, found: {}, detail: "not_in_the_saved_answers" }; }
    used.add(saved.row); now = saved.response; const out = await real.call(x, a, s, left, ms);
    // The saved search may have been asked WITH a website in it. Then that it found this website proves nothing.
    const query = String((x.id === "firecrawl/company_news" ? JSON.parse(saved.row.slice(saved.row.indexOf("\n") + 1) || "{}") as { query?: string } : {}).query ?? "");
    return query ? { ...out, found: { ...out.found, claims: (out.found.claims ?? []).filter((c) => !namedIn(query, c.value)) } } : out;
  } };
  const ask = (agent: ResearchRequest["agent"], objective: Objective): ResearchRequest => ({ contract: RESEARCH_CONTRACT, workspace_id: WS, request_id: `replay-${c.id}-${agent}`, agent, objective, subject: { kind: "company", name: c.name }, need: [...OBJECTIVES[objective]], category: profile.category, watch_titles: profile.watch_titles, brain: brainLimits(brain), evidence: [], window_days: 180, limits: { usd: limit, seconds: 300, steps: 12 }, allowed: IDS, only_if_fit: true, scope: agent === "atlas" ? "customers" : "market" });
  const store = memoryEvidence(), deps = { config: readResearchConfig(read), gateway: g, store, now: at, clock: () => 0, fit: (i: Parameters<typeof fitDetail>[1]) => fitDetail(brain, i, at).fit };
  const r = await research(ask("lisa", "company_developments"), deps), before = lacking.length, known = [...store.rows], second = await research(ask("atlas", "qualify_company"), deps), mine = lacking.splice(before), i = r.identity!;
  const same = (e: { category: string }) => e.category === profile.category ? "watched" : null, s = standing(r, { relevant: same, trigger: same }), developments = r.missing.find((m) => m.fact === "developments"), news = (x: string) => x === "firecrawl/company_news" || x.startsWith("alexandria/predictleads/companies/news"), asked = r.used.filter((u) => u.detail !== "not_in_the_saved_answers");
  // Why a claim of the old result is not there any more. The first reason that applies, from "who is it" to "what does the source say".
  const inAnswer = savedAnswer(k, c.id, NEWS, { options: {}, usd: 0 }), hits = inAnswer ? (await firecrawlSource("none", (() => Promise.resolve(inAnswer.response())) as unknown as typeof globalThis.fetch, { now: () => at }).search("saved", { limit: 5 })).hits : [];
  // The benchmark's first path read this very answer. So the step at which the new rules let go of it can be named exactly.
  const lostAt = (link: string | null): string => {
    const h = hits.find((y) => y.url && link && articleKey(y.url) === articleKey(link)); if (!h) return "its_link_is_not_in_the_saved_news_answer";
    const x = extract(h, { kind: "tracked_company", domain: proven(i.site) ? i.site.value : null, name: c.name, origin: "watchlist", categories: [profile.category], cadence_minutes: 0, limits: { max_searches: 1 } }, profile.category); if (x.observations.length) return "it_was_read_and_then_left_out";
    const opened = known.some((y) => y.claim === "asked" && (y.value as { source: string }).source === "firecrawl/read_article" && articleKey(String(JSON.parse((y.value as { ask: string }).ask).url)) === articleKey(link!)); return `${x.dropped[0]?.reason ?? "nothing_was_read"}_${opened ? "also_in_the_article" : "in_the_search_result_and_the_article_was_not_opened"}`;
  };
  const gone = (tool: string, link: string | null): string => {
    if (tool.includes("job-openings")) return "openings_are_only_asked_for_when_somebody_needs_them";
    const mineSource = tool === "today" ? "firecrawl/company_news" : `alexandria/${tool}`;
    if (asked.some((u) => u.source === mineSource)) return tool === "today" ? lostAt(link) : "the_provider_s_row_is_no_event_by_the_new_rules";
    if (lacking.some((l) => l.source === mineSource)) return "the_saved_answer_does_not_fit_the_new_question";
    if (!developments) return "one_dated_event_was_enough"; return ["several_companies_have_this_name", "another_company_may_be_meant", "the_company_does_not_fit", "not_known_to_fit", "over_the_limit"].includes(developments.why) ? developments.why : i.site.status === "ambiguous" ? "several_companies_have_this_name" : r.fit === "does_not_fit" ? "the_company_does_not_fit" : r.fit === "unknown" ? "not_known_to_fit" : "not_asked";
  };
  const seen = new Set<string>(), old_claims = done.statements.map((x): OldClaim => {
    const e = r.events.find((e) => e.sources.some((y) => sameArticle(y.url, x.link))), base = { id: x.id, path: done.today.claims.includes(x.id) ? "today" as const : "only_with_alexandria" as const, dated_then: x.dated, dated_now: e ? exactDay(e) : null };
    if (!e) {
      const near = x.kind === "event" && s.shown.find((y) => y.event.category === profile.category && y.event.date && x.date && Math.abs(Date.parse(y.event.date) - Date.parse(x.date)) <= 45 * 86_400_000);
      return near ? { ...base, now: "maybe", because: "another_article_about_such_an_event_at_that_time" } : { ...base, now: "gone", because: gone(x.tools[0] ?? "today", x.link) };
    }
    if (seen.has(e.id)) return { ...base, now: "told_twice", because: "the_same_event" }; seen.add(e.id);
    const at = s.shown.find((y) => y.event.id === e.id); return at ? { ...base, now: at.step, because: at.lacks[0] ?? "nothing_is_missing" } : { ...base, now: "history", because: e.state };
  });
  const spare = new Map<string, number>(); for (const x of k.ledger) if (x.missionId === `paired-${c.id}` && !used.has(x.key) && (x.actual ?? x.credits) > 0 && x.state !== "released") spare.set(x.capability, (spare.get(x.capability) ?? 0) + (x.actual ?? x.credits));
  const stated = [...new Set(known.filter((a) => a.claim === "official_site" && a.status !== "rejected").map((a) => String(a.value)))], side = (ids: readonly string[]) => ({ claims: ids.length, dated: done.statements.filter((x) => ids.includes(x.id) && x.dated).length });
  return { r, stated, because: fitDetail(brain, { identity: i, record: r.record }, at).because, row: { id: c.id, stop: r.stop, asked: asked.map((u) => ({ source: u.source, outcome: u.outcome, usd: u.usd + u.held_usd })), lacking: [...lacking], pages_read_free: free,
    who: { records: known.filter((a) => a.claim === "company_record").length, addresses: stated.length, voices: i.site.voices ?? 0, set_aside: i.site.set_aside?.length ?? 0, pages: known.filter((a) => a.claim === "page_read").map((a) => (a.value as { why: string }).why).sort() },
    findings: await Promise.all(s.shown.map(async (y): Promise<Finding> => ({ id: `${c.id}-${(await sha256(y.event.id)).slice(0, 8)}`, step: y.step, dated: exactDay(y.event), sources: y.event.independent_sources, support: y.event.support, lacks: y.lacks, known_before: done.statements.some((x) => y.event.sources.some((z) => sameArticle(z.url, x.link))) }))), not_shown: s.left_out.reduce<Record<string, number>>((n, y) => ({ ...n, [y.why]: (n[y.why] ?? 0) + 1 }), {}), missing: r.missing,
    old_claims, old: { today: side(done.today.claims), with_alexandria: side(done.with_alexandria.claims) }, not_bought_again: [...spare].map(([tool, credits]) => ({ tool, credits })), second_agent: { asked: second.used.length - mine.length, usd: second.spent_usd } } };
}

export interface Replay { method: typeof METHOD; development_set: true; human_reviewed: false; /** 2: links are compared as articles, not letter by letter. */ comparison: 2; replayed_on: string; limit_usd: number; problems: string[]; /** What the two paths of the benchmark cost then, in all. */ paid_then: { today: number; with_alexandria: number }; rows: Row[] }
export async function replay(k: Kept, companies: readonly Company[], ref: Reference, profile: Profile, o: { today: string; proven?: readonly SameSite[]; follow?: Follow | null; limit?: number; later?: Later }): Promise<Replay> {
  const done = Object.values(k.done).filter((d) => /^c\d+$/.test(d.id)).sort((a, b) => a.id.localeCompare(b.id)), cs = companies.filter((c) => done.some((d) => d.id === c.id)), limit = o.limit ?? 0.05;
  const checked = checkAutomated(cs.length === companies.length ? companies : companies.slice(0, cs.length), ref, customerOf(profile)), right = (id: string) => ref.items.find((i) => i.id === id)?.website.value ?? null;
  const ran = await Promise.all(cs.map((c) => one(k, c, done.find((d) => d.id === c.id)!, profile, limit, o.follow ?? null, o.later ?? {})));
  const proven = [...o.proven ?? [], ...(o.follow ? await checkWebsites(ref.items.filter((i) => i.website.value).map((i) => ({ id: i.id, website: i.website.value!, pages: i.evidence.filter((e) => e.check.result === "confirmed").map((e) => e.url) })), { results: ran.map((x) => ({ id: x.row.id, website: x.r.identity?.site.value ?? null })) } as unknown as Results, o.follow, o.today, o.proven ?? []) : [])];
  const site = (id: string, v: string | null): Judged => { const r = right(id); return !v ? "none" : !r || !wasChecked(id, v, r, proven) ? "not_checked" : isRight(id, v, r, proven) ? "right" : "WRONG"; };
  const fit = (truth: boolean | "unknown", v: boolean | "unknown"): FitJudged => v === "unknown" ? "not_decided" : truth === "unknown" ? "not_checkable" : v === truth ? "right" : v ? "WRONGLY_A_FIT" : "wrongly_refused";
  const rows = ran.map(({ r, row, because, stated }): Row => {
    const d = done.find((x) => x.id === row.id)!, t = checked.truth.find((x) => x.id === row.id)?.fits ?? "unknown", s = r.identity!.site;
    const known = right(row.id);
    return { ...row, who: { ...row.who, right_one_was_stated: known ? stated.some((v) => isRight(row.id, v, known, proven)) : null }, website: { today: site(row.id, d.today.website), with_alexandria: site(row.id, d.with_alexandria.website), now: site(row.id, s.value), status: s.status, why: s.why, open: s.open.length },
      fit: { truth: t === "unknown" ? "unknown" : t ? "fits" : "does_not_fit", today: fit(t, d.today.fits), with_alexandria: fit(t, d.with_alexandria.fits), now: fit(t, r.fit === "unknown" ? "unknown" : r.fit === "fits"), because } };
  });
  const then = (rows: Kept["plain"]) => { const p = plainSpent(rows); return p.credits * CREDIT_USD + p.usd; }, today = then(k.plain.filter((r) => r.path === "today"));
  return { method: METHOD, development_set: true, human_reviewed: false, comparison: 2, replayed_on: o.today, limit_usd: limit, problems: checked.problems, paid_then: { today: +today.toFixed(4), with_alexandria: +(then(k.plain) + creditsOf(k.ledger) * CREDIT_USD).toFixed(4) }, rows };
}

/** The result of the first version of these rules, as its own run wrote it. Only what is compared here. */
export interface First { method: string; rows: { id: string; stop: string; website: { now: Judged; status: string; why: string }; fit: { now: FitJudged }; asked: { source: string; outcome: string; usd: number }[]; lacking: { source: string; usd: number }[]; events: Record<string, number>; not_shown: Record<string, number> }[] }
export type NoFinding = "identity" | "stop_rule" | "answer_not_saved" | "event_filter" | "nothing_in_the_answer" | "qualification_gate";
/**
 * WHY A COMPANY SHOWED NOTHING under the first version, from that run's own record. One reason each, in the order in which they
 * struck: a company whose name was unclear never reached the filters, so the filters are not to blame for it.
 */
export function whyNothing(r: First["rows"][number]): NoFinding | null {
  if (Object.values(r.events).some((n) => n > 0)) return null;
  const news = (x: { source: string }) => x.source === "firecrawl/company_news" || x.source.includes("news-events"), asked = r.asked.filter(news);
  if (!asked.length) return r.stop === "identity_unclear" ? "identity" : r.stop === "not_a_fit" ? "stop_rule" : r.lacking.some(news) ? "answer_not_saved" : "stop_rule";
  return Object.values(r.not_shown).some((n) => n > 0) ? "event_filter" : asked.every((a) => a.outcome === "nothing" || a.outcome === "answered") ? r.lacking.some(news) ? "answer_not_saved" : "nothing_in_the_answer" : "qualification_gate";
}

const CAUSE: Record<NoFinding, string> = { identity: "it was not clear which company it is, so no news was asked for", stop_rule: "a stop rule ended the run before the news (mostly: does not fit)", answer_not_saved: "the question had no saved answer", event_filter: "events were found and all left out (no day, contradicted, old or called off)", nothing_in_the_answer: "the news was read and no event was found in it", qualification_gate: "stopped by a later step" };
/** What an answer nobody has could still change. */
const COULD_TELL: Record<string, string> = { "firecrawl/company_page": "whether that address is theirs", "firecrawl/find_website": "which address is theirs", "firecrawl/company_news": "whether anything happened", "firecrawl/read_article": "the day, or which company the article means", "firecrawl/second_source": "whether somebody else reports the same event", "apify/company_record": "size, country and website" };
export const couldTell = (source: string) => COULD_TELL[source] ?? (source.includes("autocomplete") ? "another address for this name (free)" : source.includes("news-events") ? "developments no article had" : "one more fact");

/** Must always be 0: a lead at a company that is not proven to be the one meant, or beside any remark that says so. */
export const leadWithoutProof = (r: Row): number => r.findings.filter((y) => LEAD_STEPS.has(y.step) && (r.website.status !== "verified" || r.website.open > 0 || y.lacks.some((l) => l !== "not_a_trigger_the_customer_named"))).length;

export function show(x: Replay, first: First | null = null): string[] {
  const n = (f: (r: Row) => boolean) => x.rows.filter(f).length, add = (f: (r: Row) => number) => x.rows.reduce((t, r) => t + f(r), 0), sum = (f: (r: Row) => number) => +add(f).toFixed(4), pad = (v: string | number, w: number) => String(v).padEnd(w), asked = x.rows.flatMap((r) => r.asked), lacking = x.rows.flatMap((r) => r.lacking.map((l) => ({ ...l, id: r.id })));
  const per = <T>(xs: readonly T[], id: (v: T) => string, usd: (v: T) => number) => [...new Set(xs.map(id))].sort().map((i) => { const m = xs.filter((v) => id(v) === i); return `${i} ${m.length} ($${m.reduce((t, v) => t + usd(v), 0).toFixed(4)})`; }).join(", ") || "none", spare = x.rows.flatMap((r) => r.not_bought_again), tally = (xs: readonly string[]) => [...new Set(xs)].sort().map((i) => `${i} ${xs.filter((v) => v === i).length}`).join(", ") || "none";
  const f1 = (f: (r: First["rows"][number]) => boolean) => first ? first.rows.filter(f).length : null, cols = ["then: today", "then: + Alexandria", "first version", "now"], line = (what: string, ...v: (string | number | null)[]) => `  ${pad(what, 47)}${v.map((y, i) => pad(y ?? "-", [13, 20, 15, 8][i])).join("")}`.trimEnd();
  const web = (v: Judged) => line({ right: "websites right", WRONG: "websites wrong", none: "no website named", not_checked: "websites not checked" }[v], n((r) => r.website.today === v), n((r) => r.website.with_alexandria === v), f1((r) => r.website.now === v), n((r) => r.website.now === v));
  const fit = (v: FitJudged, w: string) => line(w, n((r) => r.fit.today === v), n((r) => r.fit.with_alexandria === v), f1((r) => r.fit.now === v), n((r) => r.fit.now === v)), all = x.rows.flatMap((r) => r.findings), step = (v: Step, w: string) => line(w, null, null, first ? first.rows.reduce((t, r) => t + (r.events[v] ?? 0), 0) : null, all.filter((y) => y.step === v).length);
  const then = (a: "today" | "with_alexandria", b: "claims" | "dated") => add((r) => r.old[a][b]), firstShown = first ? first.rows.reduce((t, r) => t + Object.values(r.events).reduce((a, b) => a + b, 0), 0) : null, claims = x.rows.flatMap((r) => r.old_claims);
  const usd = (v: number | null) => v === null ? null : `$${v.toFixed(4)}`;
  return [`REPLAY (${x.method}). Nothing was bought.`, "The benchmark result of 2026-12-31 stays as it was. This is the development set: the rules were written after it was seen.", "The reference was made by software and was not reviewed by people.", first ? `The first version is read from its own file (${first.method}).` : "No file of the first version was found, so its column is empty.", ...x.problems.map((p) => `PROBLEM: ${p}`), "",
    `BEFORE AND AFTER${" ".repeat(33)}${cols.map((c, i) => pad(c, [13, 20, 15, 8][i])).join("")}`.trimEnd(),
    ...(["right", "WRONG", "none", "not_checked"] as const).map(web), line("wrong and called verified", "-", "-", f1((r) => r.website.now === "WRONG" && r.website.status === "verified"), n((r) => r.website.now === "WRONG" && r.website.status === "verified")),
    line("wrong and called supported", "-", "-", f1((r) => r.website.now === "WRONG" && r.website.status === "supported"), n((r) => r.website.now === "WRONG" && r.website.status === "supported")),
    fit("right", "fit right, for the company found"), line("  and proven to be the company meant", null, null, first ? first.rows.filter((r) => r.fit.now === "right" && r.website.status === "verified").length : null, n((r) => r.fit.now === "right" && r.website.status === "verified")), fit("WRONGLY_A_FIT", "wrongly a fit"), fit("wrongly_refused", "wrongly refused"), fit("not_decided", "fit not decided"),
    line("findings shown, all", then("today", "claims"), then("with_alexandria", "claims"), firstShown, all.length), line("  of these with an exact day", then("today", "dated"), then("with_alexandria", "dated"), null, all.filter((y) => y.dated).length),
    step("reported", "  reported, something is open"), step("company_development", "  happened at the company"), step("relevant_development", "  matters, and is not a lead"), step("qualified_opportunity", "  proven company, and it fits"), step("buying_intent_evidence", "  and a named trigger is well supported"),
    line("A LEAD WITHOUT A PROVEN COMPANY (must be 0)", null, null, null, x.rows.reduce((t, r) => t + leadWithoutProof(r), 0)),
    line("dollars, all ten", usd(x.paid_then.today), usd(x.paid_then.with_alexandria), first ? usd(first.rows.reduce((t, r) => t + r.asked.reduce((a, b) => a + b.usd, 0), 0)) : null, usd(sum((r) => r.asked.reduce((t, a) => t + a.usd, 0)))), line("  more, at most, for what nobody asked then", null, null, first ? usd(first.rows.reduce((t, r) => t + r.lacking.reduce((a, b) => a + b.usd, 0), 0)) : null, usd(sum((r) => r.lacking.reduce((t, a) => t + a.usd, 0)))), "",
    ...(first ? ["WHY THE FIRST VERSION SHOWED NOTHING, one reason for each company", ...first.rows.map((r) => `  ${pad(r.id, 8)}${((c) => c ? CAUSE[c] : "it showed something")(whyNothing(r))}`), `  together: ${tally(first.rows.map((r) => whyNothing(r) ?? "shown"))}`, ""] : []),
    "WHAT BECAME OF THE OLD FINDINGS, one by one", ...(claims.length ? claims.map((c) => `  ${pad(c.id, 20)}${pad(c.path, 22)}${pad(c.now, 24)}${c.because}. Exact day then: ${c.dated_then ? "yes" : "no"}${c.dated_now === null ? "" : `, now: ${c.dated_now ? "yes" : "no"}`}`) : ["  there were none"]), `  together: ${tally(claims.map((c) => c.now))}`,
    `  the same article is still shown: ${claims.filter(isKept).length} of ${claims.length}. Perhaps told by another article: ${claims.filter((c) => c.now === "maybe").length}. Shown now and not in the old result: ${all.filter((y) => !y.known_before).length} of ${all.length}`, "",
    "WEBSITE   then: today   then: with Alexandria   now           standing now", ...x.rows.map((r) => `  ${pad(r.id, 8)}${pad(r.website.today, 14)}${pad(r.website.with_alexandria, 24)}${pad(r.website.now, 14)}${r.website.status}: ${r.website.why}`),
    "HOW IT WAS DECIDED   records  addresses  voices  set aside  still open  right one stated  pages read", ...x.rows.map((r) => `  ${pad(r.id, 19)}${pad(r.who.records, 9)}${pad(r.who.addresses, 11)}${pad(r.who.voices, 8)}${pad(r.who.set_aside, 11)}${pad(r.website.open, 12)}${pad(r.who.right_one_was_stated === null ? "not known" : r.who.right_one_was_stated ? "yes" : "NO", 18)}${r.who.pages.join(", ") || "none"}`), "",
    "FIT       known         then: today      then: with Alexandria   now", ...x.rows.map((r) => `  ${pad(r.id, 8)}${pad(r.fit.truth, 14)}${pad(r.fit.today, 17)}${pad(r.fit.with_alexandria, 24)}${r.fit.now}${r.fit.now === "not_decided" ? ` (${r.fit.because.join(", ")})` : ""}`), "",
    "FINDINGS NOW", ...x.rows.map((r) => `  ${pad(r.id, 8)}${r.findings.map((y) => `${y.step}${y.dated ? "" : ", no exact day"}${y.lacks.length ? ` (${y.lacks.join(", ")})` : ""}`).join("; ") || `none: ${((m) => m ? `${m.state}, ${m.why}` : "nothing was missing")(r.missing.find((m) => m.fact === "developments"))}`}${Object.keys(r.not_shown).length ? `. Kept as history: ${Object.entries(r.not_shown).map(([w, c]) => `${w} ${c}`).join(", ")}` : ""}. Ended: ${r.stop}`), "",
    "NOT KNOWN, AND WHY", ...x.rows.map((r) => `  ${pad(r.id, 8)}${r.missing.map((m) => `${m.fact}: ${m.state} (${m.why})`).join("; ") || "nothing"}`), "",
    `ASKED: ${per(asked, (a) => a.source, (a) => a.usd)}`, `  together $${sum((r) => r.asked.reduce((t, a) => t + a.usd, 0)).toFixed(4)} at the prices of then; public pages read free and counted at one credit: ${sum((r) => r.pages_read_free)}`, "",
    "QUESTIONS WITHOUT A SAVED ANSWER. Only live requests can answer them, and none was sent.", ...(lacking.length ? lacking.map((l) => `  ${pad(l.id, 8)}${pad(l.source, 50)}at most $${l.usd.toFixed(4)}   could tell: ${couldTell(l.source)}`) : ["  none"]), `  together at most $${lacking.reduce((t, l) => t + l.usd, 0).toFixed(4)}. What these would have said is not known.`, "",
    `BOUGHT THEN, NOT ASKED NOW: ${[...new Set(spare.map((s) => s.tool))].sort().map((t) => `${t} ${spare.filter((s) => s.tool === t).reduce((a, s) => a + s.credits, 0)} credits`).join(", ") || "nothing"}`,
    `ATLAS AFTER LISA, same company: ${sum((r) => r.second_agent.asked)} new requests, $${sum((r) => r.second_agent.usd).toFixed(4)}`, "", "Not measured here: whether a finding is useful or true (two people decide that), events that no source had, and speed."];
}

export interface Saved { kept: Kept; companies: readonly Company[]; reference: Reference; profile: Profile; proven: SameSite[] }
/** What is on this computer from the first ten companies. Read only. */
export function savedFiles(dir: URL, reference: string): Saved {
  const json = (f: string) => JSON.parse(Deno.readTextFileSync(new URL(f, dir))), own = (name: string) => { try { return json(`out/${name}.json`); } catch (e) { if (e instanceof Deno.errors.NotFound) return json(`${name}.proposed.json`); throw e; } };
  let proven: SameSite[] = []; try { proven = json("out/websites.json"); } catch { /* evaluate.ts was not run */ }
  return { kept: json("out/test.json"), companies: own("companies").companies, reference: json(reference), profile: own("profile"), proven };
}
export const folder = (dir: string | null): URL => new URL(dir ? `file://${Deno.realPathSync(dir)}/` : "../alexandria-bench/paired/", import.meta.url);

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, dir = folder(flag("dir")), limit = Number(flag("limit") ?? 0.05);
  if (!flag("reference") || !(limit > 0 && limit <= 5)) { console.error("Use --reference=reference/reference.json, and if you like --open-pages and --limit=0.05"); Deno.exit(2); }
  const f = savedFiles(dir, flag("reference")!), x = await replay(f.kept, f.companies, f.reference, f.profile, { today: new Date().toISOString().slice(0, 10), proven: f.proven, follow: Deno.args.includes("--open-pages") ? followPage : null, limit });
  let first: First | null = null; try { const f = JSON.parse(Deno.readTextFileSync(new URL("out/replay.json", dir))) as First; if (String(f.method).startsWith("shared-research-1,")) first = f; } catch { /* the first version was not run here */ }
  Deno.writeTextFileSync(new URL("out/replay-3.json", dir), JSON.stringify(x, null, 1) + "\n", { mode: 0o600 }); for (const l of show(x, first)) console.log(l); console.log("Saved as out/replay-3.json. The files of earlier versions stay as they are.");
}
