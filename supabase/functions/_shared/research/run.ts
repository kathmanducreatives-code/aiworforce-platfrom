// ONE BOUNDED PIECE OF RESEARCH: read what is stored, ask only for what is missing, check it, and stop.

import { companyNameKey } from "../missionContract/namedCompanies.ts";
import { licenceFor, purposeOf, type ResearchConfig, switchedOff } from "./config.ts";
import { type CompanyRecord, type Fact, FACTS, type Fit, type Missing, RESEARCH_CONTRACT, type ResearchRequest, type ResearchResult, requestProblem, type Stop, type TopicSource, type Used } from "./contract.ts";
import { articleKey } from "./articles.ts";
import type { CustomerPage } from "./customers.ts";
import { assertion, type Assertion, type ClaimType, type Draft, type EvidenceStore, isIdentity, subjectKeys, toIdentityClaim } from "./evidence.ts";
import { events } from "./events.ts";
import { ALREADY_ASKED, type Gateway } from "./gateway.ts";
import { type Identity, type IdentityClaim, proven, settleIdentity, type SiteVerdict } from "./identity.ts";
import { customersOf, known, next, sure, TRIES, type Tried } from "./planner.ts";
import { type Answer, type Ask, type Found, type Source, SOURCES, type State } from "./sources.ts";
import { plainlySame } from "./sites.ts";
import { addressSpells } from "../lisa/extract.ts";
import { normalizeUrl } from "../lisa/sourceQuality.ts";
import type { Observation } from "../lisa/types.ts";

export interface ResearchDeps {
  config: ResearchConfig; gateway: Gateway; store: EvidenceStore; now: Date; clock: () => number; sources?: readonly Source[];
  /** What the asking agent holds already, for example the articles LISA found. Used like any other evidence, never bought or stored again. */ observations?: readonly Observation[]; claims?: readonly IdentityClaim[];
  /** The agent's own rule, with the approved Company Brain. This engine never decides what a good customer is. */ fit?: (i: { identity: Identity; record: CompanyRecord | null }) => Fit;
}

const openings = (o: Observation) => o.source_type === "job_board" || o.source_type === "provider_structured";
function excluded(s: State): boolean {
  const b = s.request.brain, subject = s.request.subject; if (subject.kind !== "company") return false;
  const names = [subject.name, ...subject.other_names ?? [], s.record?.name].filter((x): x is string => !!x).map(companyNameKey), sites = [s.identity?.site.value, subject.site].filter((x): x is string => !!x);
  return b.excluded_companies.some((x) => names.includes(companyNameKey(x))) || b.excluded_sites.some((x) => sites.some((y) => plainlySame(y, x) !== null));
}
/** Two pages for one company, such as an old one and a new one. Only what they agree on is taken. */
function agreeing(rows: CompanyRecord[]): CompanyRecord | null {
  if (rows.length < 2) return rows[0] ?? null;
  const same = <K extends keyof CompanyRecord>(k: K): CompanyRecord[K] | null => rows.every((r) => JSON.stringify(r[k]) === JSON.stringify(rows[0][k])) ? rows[0][k] : null;
  return { ...rows[0], linkedin: same("linkedin"), country: same("country"), size: same("size"), industry: same("industry") };
}
/** Work everything out again from the plain statements. Nothing is carried over as a conclusion. */
function settle(s: State, left: Record<string, number>, judged: ReadonlySet<string>): void {
  const subject = s.request.subject;
  if (subject.kind === "company") {
    const i = s.identity = settleIdentity(subject.name, s.claims, [], s.pages), newest = [...s.records].sort((a, b) => b.seen_on.localeCompare(a.seen_on)), sites = [i.site.value, ...i.alternates].filter((x): x is string => !!x);
    const here = (x: CompanyRecord) => x.site !== null && sites.some((y) => plainlySame(x.site!, y) !== null || s.pages[x.site!]?.landed === y);
    // The record of THIS company: its LinkedIn page or its site. Of two records with one name, none is picked.
    // While it is open which website is theirs, a record found under the name alone could be somebody else's.
    // A record that names another website than the one that was settled on is somebody else's, unless its page is proven.
    s.record = i.site.status === "ambiguous" && i.linkedin.status !== "verified" ? null : newest.find((x) => i.linkedin.value !== null && x.linkedin === i.linkedin.value && (i.linkedin.status === "verified" || x.site === null || !sure(s) || here(x))) ?? agreeing(newest.filter(here));
  }
  // A report on the company's own PROVEN address is its own word, also when it was found before that address was known. On an
  // address that is only probably theirs it is neither their word nor an independent voice for them: it counts for nothing more.
  const home = s.identity && sure(s) ? [s.identity.site.value!, ...s.identity.alternates] : [], sayso = proven(s.identity?.site), name = subject.kind === "company" ? subject.name : "";
  const told = s.observations.map((o): Observation => !home.some((h) => plainlySame(o.source_domain, h) !== null) ? o : sayso ? o.source_type === "news" ? { ...o, source_type: "company_site" } : o
    : o.source_type === "news" || (o.source_type === "company_site" && !judged.has(o.source_url) && !addressSpells(o.source_domain, name)) ? { ...o, source_type: "syndicated" } : o);
  const e = events(told, s.identity?.site.value ?? (subject.kind === "company" ? companyNameKey(subject.name) : "topic"), s.now, judged);
  s.events = e.events; for (const k of Object.keys(e.left_out)) left[k] = e.left_out[k];
}

export async function research(r: ResearchRequest, d: ResearchDeps): Promise<ResearchResult> {
  const problem = requestProblem(r); if (problem) throw new Error(`research request: ${problem}`);
  const s: State = { request: r, now: d.now, claims: [...d.claims ?? []], identity: null, records: [], record: null, pages: {}, customers: [], hits: [], articles: [], observations: [...d.observations ?? []], events: [], topics: [], interest: [] };
  const used: Used[] = [], tried: Tried[] = [], left: Record<string, number> = {}, repeats: Record<string, number> = {}, ids = new Set<string>(), t0 = d.clock(), sources = d.sources ?? SOURCES, limit = Math.min(r.limits.usd, d.config.maxUsdPerRun);
  const judged = new Set((d.observations ?? []).map((o) => o.source_url));
  let spent = 0, held = 0, fit: Fit = "unknown", stop: Stop | null = null, why: Partial<Record<Fact, string>> = {};
  const done = (at: Stop): ResearchResult => ({
    contract: RESEARCH_CONTRACT, request_id: r.request_id, workspace_id: r.workspace_id, agent: r.agent, objective: r.objective, stop: at,
    answered: FACTS.filter((f) => r.need.includes(f) && known(f, s) && (f !== "event_details" || s.events.length > 0)), missing: FACTS.filter((f) => r.need.includes(f) && !known(f, s)).map((fact) => notKnown(fact, s, used, tried, why[fact] ?? at)),
    identity: s.identity, record: s.record, customer_type: customersOf(s), fit, events: s.events, topics: s.topics, interest: s.interest, used, spent_usd: +spent.toFixed(5), held_usd: +held.toFixed(5), evidence: [...ids].sort(), left_out: { ...left, ...repeats },
  });
  const off = switchedOff(d.config, r.workspace_id); if (off) return done(off);

  // ── what is already known ──
  if (r.subject.kind === "company") {
    const c = r.subject, own = { provider: "workspace", source_url: null, seen_on: d.now.toISOString().slice(0, 10) };
    // `site` comes from a person or from earlier proof, never from a provider: see CompanySubject.
    if (c.site) s.claims.push({ field: "official_site", value: c.site.toLowerCase(), status: "verified", basis: "person", why: "given_with_the_request", ...own });
  }
  settle(s, left, judged);
  if (excluded(s)) return done("excluded_by_brain");
  // Only under what is proven. Under a guessed page, news about one company would be read later as news about its namesake.
  const keys = () => subjectKeys(r.subject, { site: proven(s.identity?.site) ? s.identity!.site.value : null, linkedin: proven(s.identity?.linkedin) ? s.identity!.linkedin.value : null });
  const remember = async () => { for (const a of await d.store.read(r.workspace_id, keys(), d.now)) {
    // Kept while this workspace was one of our own for testing. Once it serves a customer, the terms no longer cover it.
    if (ids.has(a.id) || (a.licence === "unconfirmed" && purposeOf(d.config, r.workspace_id) === "customer")) continue;
    ids.add(a.id);
    // A person wants it looked up once more: that it was asked before is then no reason to leave it.
    if (!(r.again && a.claim === "asked")) recall(s, a, tried);
  } };
  await remember(); settle(s, left, judged);

  // ── ask for what is missing ──
  for (let step = 0; stop === null; step++) {
    if (excluded(s)) { stop = "excluded_by_brain"; break; }
    fit = s.identity && d.fit ? d.fit({ identity: s.identity, record: s.record }) : "unknown";
    const n = next(s, fit, tried, sources, d.gateway, limit - spent - held, couldFit(s, d));
    if ("stop" in n) { stop = n.stop; why = n.why; break; }
    if (step >= r.limits.steps) { stop = "steps"; break; }
    const ms = r.limits.seconds * 1000 - (d.clock() - t0); if (ms <= 0) { stop = "time"; break; }
    const a = await d.gateway.call(n.source, n.ask, s, limit - spent - held, ms);
    tried.push({ source: n.source.id, facts: n.for, ask: JSON.stringify(n.ask.options), ...(n.ask.usd === 0 ? { free: true } : {}) });
    // Somebody else in this workspace asked the same thing, is asking it now, or its charge is still unclear. Use what is
    // stored by now; asking another source for the same facts would pay twice for one answer.
    if (a.outcome === "refused" && ALREADY_ASKED.has(a.detail ?? "")) for (let k = 0; k < TRIES; k++) tried.push({ source: "", facts: n.for, ask: "" });
    if (a.outcome === "charge_unclear") held += a.usd; else spent += a.usd;
    used.push({ source: n.source.id, facts: n.for, outcome: a.outcome, usd: a.outcome === "charge_unclear" ? 0 : a.usd, held_usd: a.outcome === "charge_unclear" ? a.usd : 0, reused: a.reused ?? false, ...(a.detail ? { detail: a.detail } : {}) });
    for (const [k, v] of Object.entries(a.found.left_out ?? {})) repeats[k] = (repeats[k] ?? 0) + v;
    fold(s, a.found); settle(s, left, judged);
    for (const x of await keep(n.source, n.ask, a, s, keys(), d)) { ids.add(x.id); name(s, x); }
    // A company that turned out to be known under its site or page brings its stored evidence with it.
    await remember(); settle(s, left, judged);
    if (a.outcome === "charge_unclear") stop = "charge_unclear";
    else if (a.usd > n.ask.usd + 1e-9) stop = "price_higher_than_approved";
    else if (a.stop) stop = "provider_stopped";
  }
  if (s.identity && d.fit) fit = d.fit({ identity: s.identity, record: s.record });
  return done(stop);
}

/** Could any company that may be meant still be a customer? Not known counts as yes. */
function couldFit(s: State, d: ResearchDeps): boolean {
  const i = s.identity; if (!i || !d.fit || !s.records.length) return true;
  return s.records.some((record) => d.fit!({ identity: { ...i, site: { ...i.site, value: record.site } }, record }) !== "does_not_fit");
}
/** Why a fact is missing. "We did not look" and "we looked and there is nothing" must never read the same. */
function notKnown(fact: Fact, s: State, used: readonly Used[], tried: readonly Tried[], why: string): Missing {
  const mine = used.filter((u) => u.facts.includes(fact)), events = s.events.filter((e) => fact === "developments" ? e.category === s.request.category : true), state = (x: string) => events.some((e) => e.state === x), records = s.records.length > 0 && !s.record;
  const found: string | null = fact === "developments" && events.length ? !sure(s) ? "not_certain_which_company" : state("undated") ? "no_source_gives_a_day" : state("disputed") ? "the_sources_contradict_each_other" : state("cancelled") ? "it_was_called_off" : state("outdated") ? "too_old" : "not_certain"
    : fact === "corroboration" && events.length ? "nobody_else_was_found_to_report_it" : fact === "event_details" ? "an_article_was_not_opened"
    : fact === "customer_type" && s.customers.some((c) => c.quotes.length) ? "not_certain_which_company"
    : fact === "website" && s.claims.some((c) => c.field === "official_site" && c.status !== "rejected") ? s.identity?.site.why ?? "not_certain" : fact === "site_proof" && Object.keys(s.pages).length ? s.identity?.site.open.length ? "another_address_is_stated_as_well" : s.pages[s.identity?.site.value ?? ""]?.why ?? "the_page_does_not_prove_it"
    : (fact === "country" || fact === "size" || fact === "industry") && records ? "not_certain_which_company" : fact === "topic_sources" && s.topics.length ? "fewer_than_three_publishers" : null;
  // A page is read, or the address is not proven: what somebody else says about it is no look at it.
  const gave = (u: Used) => u.outcome === "answered" || u.outcome === "nothing", failed = mine.filter((u) => !gave(u)).at(-1), looked = fact === "site_proof" && failed && !Object.keys(s.pages).length ? false : mine.some(gave) || tried.some((t) => t.source !== "" && t.facts.includes(fact) && !used.some((u) => u.source === t.source)); // "" stands for an answer that is still on its way
  if (found && (fact !== "corroboration" || looked)) return { fact, state: "found_but_not_settled", why: found };
  if (looked) return { fact, state: "looked_and_found_nothing", why: fact === "customer_type" && s.customers.length ? "its_pages_do_not_say" : why };
  return failed ? { fact, state: "could_not_look", why: failed.detail ?? failed.outcome } : { fact, state: "not_looked", why };
}

function fold(s: State, f: Found): void {
  // An article that was opened says more than its search result did, so it takes its place.
  const at = (o: Observation) => `${o.category}|${normalizeUrl(o.source_url) ?? o.source_url}`, better = new Set(f.article ? (f.observations ?? []).map(at) : []);
  if (better.size) s.observations = s.observations.filter((o) => !better.has(at(o)));
  s.hits.push(...f.hits ?? []); if (f.article) s.articles.push(f.article);
  s.claims.push(...f.claims ?? []); s.observations.push(...f.observations ?? []); s.topics.push(...(f.topics ?? []).filter((t) => !s.topics.some((x) => x.url === t.url))); s.interest.push(...f.interest ?? []);
  s.records.push(...f.records ?? []);
  if (f.page) { const { host, ...v } = f.page; s.pages[host] = v; }
  if (f.customers && !s.customers.some((c) => c.url === f.customers!.url)) s.customers.push(f.customers);
}
/** The id under which a statement is stored goes with it, so whoever uses it can point to it later. */
function name(s: State, a: Assertion): void {
  if (a.claim === "topic_source") { const t = s.topics.find((x) => x.url === (a.value as TopicSource).url); if (t) t.evidence_id ??= a.id; }
  if (a.claim === "customer_type") { const c = s.customers.find((x) => x.url === (a.value as CustomerPage).url); if (c) c.evidence_id ??= a.id; }
}
function recall(s: State, a: Assertion, tried: Tried[]): void {
  if (isIdentity(a)) { s.claims.push(toIdentityClaim(a)); return; }
  switch (a.claim) {
    case "company_record": s.records.push(a.value as CompanyRecord); return;
    case "page_read": { const { host, ...v } = a.value as SiteVerdict & { host: string }; s.pages[host] = v; return; }
    case "development": case "opening": case "filing": s.observations.push(a.value as Observation); return;
    case "customer_type": if (!s.customers.some((c) => c.url === (a.value as CustomerPage).url)) s.customers.push({ ...a.value as CustomerPage, evidence_id: a.id }); return;
    case "topic_source": if (!s.topics.some((t) => t.url === (a.value as TopicSource).url)) s.topics.push({ ...a.value as TopicSource, evidence_id: a.id }); return;
    case "search_interest": s.interest.push(a.value); return;
    case "asked": {
      const t = a.value as Tried; tried.push(t);
      // Opened by another agent a moment ago. What it said is stored; opening it again would only cost again.
      if (t.source === "firecrawl/read_article") try { s.articles.push(articleKey(String(JSON.parse(t.ask).url))); } catch { /* not readable: then it is only known that something was asked */ }
      return;
    }
  }
}
/** Store the plain statements, and that the question was asked. Conclusions ("fits", "relevant") are never stored. */
async function keep(x: Source, ask: Ask, a: Answer, s: State, subjects: string[], d: ResearchDeps): Promise<Assertion[]> {
  const unopened = a.outcome === "failed" && a.found.page; if (a.outcome !== "answered" && a.outcome !== "nothing" && !unopened) return [];
  const base = { workspace_id: s.request.workspace_id, subjects, source: x.id, purchase: a.purchase ?? null, retrieved_at: d.now.toISOString(), licence: licenceFor(d.config, x), purpose: purposeOf(d.config, s.request.workspace_id), keep_days: x.keep_days };
  const draft = (claim: ClaimType, value: unknown, o: Partial<Draft> = {}): Draft => ({ ...base, claim, value, status: "claimed", basis: "report", why: x.id, provider: x.owner, url: null, published_on: null, ...o });
  // A page that could not be opened cost nothing, so it may be tried again: tomorrow. Until then it is remembered, and nobody
  // runs into the same closed door twice in one day.
  if (unopened) { const out = [await assertion(draft("page_read", unopened, { url: `https://${unopened.host}/`, keep_days: 1 }))]; await d.store.write(out); return out; }
  const f = a.found, rows: Draft[] = [
    ...(f.claims ?? []).map((c: IdentityClaim) => draft(c.field, c.value, { status: c.status, basis: c.basis, why: c.why, provider: c.provider, url: c.source_url })),
    ...(f.records ?? []).map((x) => draft("company_record", x, { status: "supported", basis: "named_record", url: x.linkedin ? `https://www.linkedin.com/company/${x.linkedin}` : null })), ...(f.page ? [draft("page_read", f.page, { url: `https://${f.page.host}/` })] : []),
    ...(f.customers ? [draft("customer_type", f.customers, { url: f.customers.url, basis: "report", why: f.customers.quotes.length ? "its_own_words" : "read_and_nothing_said" })] : []),
    ...(f.observations ?? []).map((o) => draft(openings(o) ? "opening" : o.source_domain === "sec.gov" ? "filing" : "development", o, { url: o.source_url, published_on: o.event_date })),
    ...(f.topics ?? []).map((t) => draft("topic_source", t, { url: t.url, published_on: t.published_on })), ...(f.interest ?? []).map((v) => draft("search_interest", v)),
    draft("asked", { source: x.id, facts: x.answers.filter((y) => s.request.need.includes(y)), ask: JSON.stringify(ask.options), ...(ask.usd === 0 ? { free: true } : {}) }, { status: "verified" }),
  ];
  const out = await Promise.all(rows.map(assertion)); await d.store.write(out);
  return out;
}
