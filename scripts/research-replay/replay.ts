// THE NEW SHARED-RESEARCH RULES ON ANSWERS THAT WERE ALREADY PAID FOR. Free: no key is read, no paid request can be sent.
// It reads out/test.json of the first ten companies and works each company out again with research/ (shared-research-1).
//
//   replay.ts --reference=reference/reference.json                 from the saved answers only
//   replay.ts --reference=reference/reference.json --open-pages    also opens public front pages from this computer, free
//   --limit=0.05      dollars one company may cost, as the product would count them
//
// WHAT IT IS NOT. Not the benchmark: that result stays as it was and is printed beside this one. Not a proof either: the
// rules were written after these companies had been seen, so this is the DEVELOPMENT set. A fresh, sealed set decides (seal.ts).
//
// What is printed, and out/replay.json, hold ids, counts and fixed words only. No name, address, link or text of a provider.

import { readAlexandriaConfig } from "../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import { memoryPurchases } from "../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import { choose, type Need } from "../../supabase/functions/_shared/discoveryProviders/alexandria/plan.ts";
import type { Outcome } from "../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import type { SharedBrainContext } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { COMPANY_RECORD_ACTOR } from "../../supabase/functions/_shared/leadPipeline/canonical.ts";
import { brainLimits, fitDetail } from "../../supabase/functions/_shared/research/brain.ts";
import { readResearchConfig } from "../../supabase/functions/_shared/research/config.ts";
import { type Fit, type Objective, OBJECTIVES, RESEARCH_CONTRACT, type ResearchRequest } from "../../supabase/functions/_shared/research/contract.ts";
import { memoryEvidence } from "../../supabase/functions/_shared/research/evidence.ts";
import { type Gateway, gateway, memoryMeter } from "../../supabase/functions/_shared/research/gateway.ts";
import { claimsFromSite, judgeSite, linkedinSlug } from "../../supabase/functions/_shared/research/identity.ts";
import { research } from "../../supabase/functions/_shared/research/run.ts";
import { factsFromHtml } from "../../supabase/functions/_shared/research/siteFacts.ts";
import { type Answer, type Ask, askedAbout, CREDIT_USD, type Source, SOURCES, type State } from "../../supabase/functions/_shared/research/sources.ts";
import { STEPS, standing, type Step } from "../../supabase/functions/_shared/research/standing.ts";
import { checkAutomated } from "../alexandria-bench/paired/automated.ts";
import { type Company, customerOf } from "../alexandria-bench/paired/paired.ts";
import type { Done, Kept, Profile } from "../alexandria-bench/paired/run.ts";
import { checkWebsites } from "../alexandria-bench/paired/websites.ts";
import type { Results } from "../alexandria-bench/paired/paired.ts";
import type { Reference } from "../reference-data/reference.ts";
import { type Follow, followPage, hostOf, isRight, plainlySame, type SameSite, wasChecked } from "../reference-data/sameSite.ts";

export const METHOD = "shared-research-1, replayed on saved answers" as const;
const WS = "00000000-0000-4000-8000-000000000001", IDS = SOURCES.map((s) => s.id);
const read = (k: string) => ({ SHARED_RESEARCH_ENABLED: "true", SHARED_RESEARCH_WORKSPACES: WS, SHARED_RESEARCH_TESTING_WORKSPACES: WS, SHARED_RESEARCH_SOURCES: IDS.join(","), SHARED_RESEARCH_MAX_USD_PER_RUN: "5",
  ALEXANDRIA_ENABLED: "true", ALEXANDRIA_WORKSPACES: WS, ALEXANDRIA_TESTING_WORKSPACES: WS, ALEXANDRIA_MONTHLY_CREDITS: "5000", ALEXANDRIA_TERMS_ACCEPTED: "companyenrich,predictleads,sec-gov,firecrawl-trends", ALEXANDRIA_FIRECRAWL_API_KEY: "none" } as Record<string, string>)[k];

/** The saved answer to one question of the new rules, as the provider sent it. Null: that question was never asked. */
export function savedAnswer(k: Kept, id: string, x: Source, a: Ask): { response: () => Response; row: string } | null {
  const plain = k.plain.filter((r) => r.about === id && r.state === "answered"), body = (r: { key: string }) => JSON.parse(r.key.slice(r.key.indexOf("\n") + 1) || "{}"), give = (r: typeof plain[number] | undefined, text = r?.body) => r ? { response: () => new Response(text, { status: r.http ?? 200 }), row: r.key } : null;
  if (x.id === "firecrawl/company_page") return give(plain.find((r) => r.key.startsWith("https://api.firecrawl.dev/v2/scrape\n") && hostOf(body(r).url) === hostOf(String(a.options.url)) && new URL(body(r).url).pathname === "/"));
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
export interface Row {
  id: string; stop: string; website: { today: Judged; with_alexandria: Judged; now: Judged; status: string; why: string; open: number };
  fit: { truth: Fit; today: FitJudged; with_alexandria: FitJudged; now: FitJudged; because: string[] };
  asked: { source: string; outcome: string; usd: number }[]; /** Questions the new rules would ask and nobody asked then, with the most they cost. */ lacking: { source: string; usd: number }[]; pages_read_free: number;
  events: Record<Step, number>; not_shown: Record<string, number>;
  /** The claims of the old result: still there, told twice and now one, or gone. */ claims: { kept: number; folded: number; gone: number };
  /** Bought then, and not asked for by the new rules. */ not_bought_again: { tool: string; credits: number }[];
  /** ATLAS asks about the same company right after LISA. */ second_agent: { asked: number; usd: number };
}

async function one(k: Kept, c: Company, done: Done, profile: Profile, limit: number, follow: Follow | null) {
  const at = new Date(k.started[c.id]), used = new Set<string>(), lacking: Row["lacking"] = []; let now: () => Response = () => { throw new Error("nothing is sent"); }, free = 0;
  const brain = { workspace_id: WS, status: "ready", fingerprint: "replay", canonical: { target_customer: { industries: [], company_size: { min: profile.ideal_customer.employees.min, max: profile.ideal_customer.employees.max }, geography: [profile.ideal_customer.country] } }, recent_changes: [], decisions: [], facts: [], competitors: [], exclusion_refs: [], exclusions: { industries: [], companies: [], geographies: [], keywords: [] } } as unknown as SharedBrainContext;
  const fetch = () => Promise.resolve(now()), io = { firecrawl: { key: "none", fetch }, apify: { token: "none", fetch }, alexandria: { config: readAlexandriaConfig(read), ledger: memoryPurchases({ [WS]: 5000 }, () => at), fetch, approvedBy: "replay" } };
  const real = gateway({ config: readResearchConfig(read), io, meter: memoryMeter(1000) });
  const openPage = async (a: Ask, s: State): Promise<Answer | null> => {
    const url = String(a.options.url), p = await follow!(url).catch(() => null); if (!p || p.status !== 200) return null;
    const f = factsFromHtml({ url, landed: p.hosts.at(-1) ? `https://${p.hosts.at(-1)}/` : null, status: p.status, html: p.text }); free++;
    // Counted at the price the product would pay for this page, so the sums stay comparable.
    return { outcome: "answered", usd: CREDIT_USD, found: { page: { ...judgeSite(f, askedAbout(s)), host: hostOf(url)! }, claims: claimsFromSite(f, askedAbout(s), at.toISOString(), "firecrawl") } };
  };
  const g: Gateway = { refuses: real.refuses, async call(x, a, s, left, ms) {
    if (x.id === "firecrawl/company_page" && follow) { const p = await openPage(a, s); if (p) return p; }
    const saved = savedAnswer(k, c.id, x, a); if (!saved) { lacking.push({ source: x.id, usd: a.usd }); return { outcome: "refused", usd: 0, found: {}, detail: "not_in_the_saved_answers" }; }
    used.add(saved.row); now = saved.response; return await real.call(x, a, s, left, ms);
  } };
  const ask = (agent: ResearchRequest["agent"], objective: Objective): ResearchRequest => ({ contract: RESEARCH_CONTRACT, workspace_id: WS, request_id: `replay-${c.id}-${agent}`, agent, objective, subject: { kind: "company", name: c.name }, need: [...OBJECTIVES[objective]], category: profile.category, watch_titles: profile.watch_titles, brain: brainLimits(brain), evidence: [], window_days: 180, limits: { usd: limit, seconds: 300, steps: 8 }, allowed: IDS, only_if_fit: true });
  const deps = { config: readResearchConfig(read), gateway: g, store: memoryEvidence(), now: at, clock: () => 0, fit: (i: Parameters<typeof fitDetail>[1]) => fitDetail(brain, i, at).fit };
  const r = await research(ask("lisa", "company_developments"), deps), before = lacking.length, second = await research(ask("atlas", "qualify_company"), deps), mine = lacking.splice(before);
  const where = (link: string | null) => r.events.find((e) => e.sources.some((s) => s.url === link))?.id ?? null, found = done.statements.map((s) => where(s.link)).filter((x): x is string => !!x), s = standing(r, { relevant: (e) => e.category === profile.category ? "watched" : null, trigger: (e) => e.category === profile.category ? "watched" : null });
  const spare = new Map<string, number>(); for (const x of k.ledger) if (x.missionId === `paired-${c.id}` && !used.has(x.key) && (x.actual ?? x.credits) > 0 && x.state !== "released") spare.set(x.capability, (spare.get(x.capability) ?? 0) + (x.actual ?? x.credits));
  return { r, because: r.identity ? fitDetail(brain, { identity: r.identity, record: r.record }, at).because : [], row: { id: c.id, stop: r.stop, asked: r.used.filter((u) => u.detail !== "not_in_the_saved_answers").map((u) => ({ source: u.source, outcome: u.outcome, usd: u.usd + u.held_usd })), lacking: [...lacking], pages_read_free: free,
    events: Object.fromEntries(STEPS.map((x) => [x, s.shown.filter((y) => y.step === x).length])) as Row["events"], not_shown: s.left_out.reduce<Record<string, number>>((n, y) => ({ ...n, [y.why]: (n[y.why] ?? 0) + 1 }), {}),
    claims: { kept: new Set(found).size, folded: found.length - new Set(found).size, gone: done.statements.length - found.length }, not_bought_again: [...spare].map(([tool, credits]) => ({ tool, credits })), second_agent: { asked: second.used.length - mine.length, usd: second.spent_usd } } };
}

export interface Replay { method: typeof METHOD; development_set: true; human_reviewed: false; replayed_on: string; limit_usd: number; problems: string[]; rows: Row[] }
export async function replay(k: Kept, companies: readonly Company[], ref: Reference, profile: Profile, o: { today: string; proven?: readonly SameSite[]; follow?: Follow | null; limit?: number }): Promise<Replay> {
  const done = Object.values(k.done).filter((d) => /^c\d+$/.test(d.id)).sort((a, b) => a.id.localeCompare(b.id)), cs = companies.filter((c) => done.some((d) => d.id === c.id)), limit = o.limit ?? 0.05;
  const checked = checkAutomated(cs.length === companies.length ? companies : companies.slice(0, cs.length), ref, customerOf(profile)), right = (id: string) => ref.items.find((i) => i.id === id)?.website.value ?? null;
  const ran = await Promise.all(cs.map((c) => one(k, c, done.find((d) => d.id === c.id)!, profile, limit, o.follow ?? null)));
  const proven = [...o.proven ?? [], ...(o.follow ? await checkWebsites(ref.items.filter((i) => i.website.value).map((i) => ({ id: i.id, website: i.website.value!, pages: i.evidence.filter((e) => e.check.result === "confirmed").map((e) => e.url) })), { results: ran.map((x) => ({ id: x.row.id, website: x.r.identity?.site.value ?? null })) } as unknown as Results, o.follow, o.today, o.proven ?? []) : [])];
  const site = (id: string, v: string | null): Judged => { const r = right(id); return !v ? "none" : !r || !wasChecked(id, v, r, proven) ? "not_checked" : isRight(id, v, r, proven) ? "right" : "WRONG"; };
  const fit = (truth: boolean | "unknown", v: boolean | "unknown"): FitJudged => v === "unknown" ? "not_decided" : truth === "unknown" ? "not_checkable" : v === truth ? "right" : v ? "WRONGLY_A_FIT" : "wrongly_refused";
  const rows = ran.map(({ r, row, because }): Row => {
    const d = done.find((x) => x.id === row.id)!, t = checked.truth.find((x) => x.id === row.id)?.fits ?? "unknown", s = r.identity!.site;
    return { ...row, website: { today: site(row.id, d.today.website), with_alexandria: site(row.id, d.with_alexandria.website), now: site(row.id, s.value), status: s.status, why: s.why, open: s.open.length },
      fit: { truth: t === "unknown" ? "unknown" : t ? "fits" : "does_not_fit", today: fit(t, d.today.fits), with_alexandria: fit(t, d.with_alexandria.fits), now: fit(t, r.fit === "unknown" ? "unknown" : r.fit === "fits"), because } };
  });
  return { method: METHOD, development_set: true, human_reviewed: false, replayed_on: o.today, limit_usd: limit, problems: checked.problems, rows };
}

export function show(x: Replay): string[] {
  const n = (f: (r: Row) => boolean) => x.rows.filter(f).length, sum = (f: (r: Row) => number) => +x.rows.reduce((t, r) => t + f(r), 0).toFixed(4), pad = (s: string, w: number) => s.padEnd(w), asked = x.rows.flatMap((r) => r.asked), lacking = x.rows.flatMap((r) => r.lacking);
  const per = <T>(xs: readonly T[], id: (v: T) => string, usd: (v: T) => number) => [...new Set(xs.map(id))].sort().map((i) => { const m = xs.filter((v) => id(v) === i); return `${i} ${m.length} ($${m.reduce((t, v) => t + usd(v), 0).toFixed(4)})`; }).join(", ") || "none", spare = x.rows.flatMap((r) => r.not_bought_again);
  return [`REPLAY (${x.method}). Nothing was bought.`, "The benchmark result of 2026-12-31 stays as it was. This is the development set: the rules were written after it was seen.", "The reference was made by software and was not reviewed by people.", ...x.problems.map((p) => `PROBLEM: ${p}`), "",
    "WEBSITE   then: today   then: with Alexandria   now           standing now", ...x.rows.map((r) => `  ${pad(r.id, 8)}${pad(r.website.today, 14)}${pad(r.website.with_alexandria, 24)}${pad(r.website.now, 14)}${r.website.status}: ${r.website.why}${r.website.open ? `, ${r.website.open} other shown as open` : ""}`),
    ...(["today", "with_alexandria", "now"] as const).map((a) => `  ${pad(a, 16)} ${n((r) => r.website[a] === "right")} right, ${n((r) => r.website[a] === "WRONG")} wrong, ${n((r) => r.website[a] === "none")} none, ${n((r) => r.website[a] === "not_checked")} not checked`),
    `  wrong and called verified: ${n((r) => r.website.now === "WRONG" && r.website.status === "verified")}`, "",
    "FIT       known         then: today      then: with Alexandria   now", ...x.rows.map((r) => `  ${pad(r.id, 8)}${pad(r.fit.truth, 14)}${pad(r.fit.today, 17)}${pad(r.fit.with_alexandria, 24)}${r.fit.now}${r.fit.now === "not_decided" ? ` (${r.fit.because.join(", ")})` : ""}`),
    ...(["today", "with_alexandria", "now"] as const).map((a) => `  ${pad(a, 16)} ${n((r) => r.fit[a] === "right")} right, ${n((r) => r.fit[a] === "WRONGLY_A_FIT")} wrongly a fit, ${n((r) => r.fit[a] === "wrongly_refused")} wrongly refused, ${n((r) => r.fit[a] === "not_decided")} not decided`), "",
    "FINDINGS  steps (happened / matters / right customer / intent)   old claims: kept, told twice, not asked or left out   ended because", ...x.rows.map((r) => `  ${pad(r.id, 8)}${pad(STEPS.map((s) => r.events[s]).join(" / "), 53)}${pad(`${r.claims.kept}, ${r.claims.folded}, ${r.claims.gone}`, 52)}${r.stop}`), "",
    `ASKED: ${per(asked, (a) => a.source, (a) => a.usd)}`, `  together $${sum((r) => r.asked.reduce((t, a) => t + a.usd, 0)).toFixed(4)} at the prices of then; public pages read free and counted at one credit: ${sum((r) => r.pages_read_free)}`,
    `WANTED, BUT NEVER BOUGHT THEN: ${per(lacking, (a) => a.source, (a) => a.usd)} at most. What these would have said is not known.`,
    `BOUGHT THEN, NOT ASKED NOW: ${[...new Set(spare.map((s) => s.tool))].sort().map((t) => `${t} ${spare.filter((s) => s.tool === t).reduce((a, s) => a + s.credits, 0)} credits`).join(", ") || "nothing"}`,
    `ATLAS AFTER LISA, same company: ${sum((r) => r.second_agent.asked)} new requests, $${sum((r) => r.second_agent.usd).toFixed(4)}`, "", "Not measured here: whether a finding is useful, events that no source had, and speed."];
}

if (import.meta.main) {
  const flag = (n: string) => Deno.args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null, dir = new URL(flag("dir") ? `file://${Deno.realPathSync(flag("dir")!)}/` : "../alexandria-bench/paired/", import.meta.url), json = (f: string) => JSON.parse(Deno.readTextFileSync(new URL(f, dir)));
  const own = (name: string) => { try { return json(`out/${name}.json`); } catch (e) { if (e instanceof Deno.errors.NotFound) return json(`${name}.proposed.json`); throw e; } }, limit = Number(flag("limit") ?? 0.05);
  if (!flag("reference") || !(limit > 0 && limit <= 5)) { console.error("Use --reference=reference/reference.json, and if you like --open-pages and --limit=0.05"); Deno.exit(2); }
  let proven: SameSite[] = []; try { proven = json("out/websites.json"); } catch { /* evaluate.ts was not run */ }
  const x = await replay(json("out/test.json"), own("companies").companies, json(flag("reference")!), own("profile"), { today: new Date().toISOString().slice(0, 10), proven, follow: Deno.args.includes("--open-pages") ? followPage : null, limit });
  Deno.writeTextFileSync(new URL("out/replay.json", dir), JSON.stringify(x, null, 1) + "\n", { mode: 0o600 }); for (const l of show(x)) console.log(l);
}
