// ALEXANDRIA ANSWERS → LISA'S OWN RECORDS. Pure: no network, no clock, no ledger, no provider id.
//
// CALLED ONLY BY discoveryProviders/alexandria/service.ts, WHICH IS OFF BY DEFAULT. docs/architecture/alexandria/IMPLEMENTATION_ROADMAP.md, step 4.
//
// This file only TRANSLATES. A provider's article becomes a search hit and goes through extract();
// a provider's opening becomes a JobPosting and goes through extractJobPosting(). So the rules about
// what counts as an event, which vacancy matters and what is too old stay in one place, and a
// provider's own category or confidence score never decides anything.
//
// What is never done here:
//   · a missing field is never guessed; the row is left out and counted under a reason
//   · an aggregator is never the source: the article's own address is
//   · "first seen" is never presented as "posted", and an offered amount never as a raised amount
//   · people named in filings, articles or openings are never read
//
// Field names: PredictLeads' public API reference and Firecrawl's published examples, both read on
// 2026-12-30. Lever and name suggestions were checked against real
// answers that day (runbook, C1). Hirebase: its own API schema and Firecrawl's page, and one real job with
// one folded duplicate on 2026-12-31 (C2) was read. All but the full Form D answered on 2026-12-31 (C3).

import type { ProviderCompany } from "../discoveryProviders/types.ts";
import { domainOf, extract, extractJobPosting, type JobExtractContext, NEGATION_RE } from "./extract.ts";
import { normalizeCompany, normalizeUrl } from "./sourceQuality.ts";
import type { JobPosting, LisaCategory, Observation, WatchSubject } from "./types.ts";

type Row = Record<string, unknown>;
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});
const list = (v: unknown): Row[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const day = (v: unknown): string | null => { const s = str(v); return s && /^\d{4}-\d{2}-\d{2}/.test(s) && Number.isFinite(Date.parse(s.slice(0, 10))) ? s.slice(0, 10) : null; };
const site = (v: unknown): string | null => {
  const s = str(v);
  const d = s ? domainOf(/^https?:\/\//i.test(s) ? s : `https://${s}`) : null;
  return d && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : null;
};
const sameName = (a: string | null, b: string) => !!a && !!normalizeCompany(b) && normalizeCompany(a) === normalizeCompany(b);

export interface Mapped<T> { rows: T[]; /** Why rows were left out, counted. Never silent. */ left_out: Record<string, number> }
const out = <T>(): Mapped<T> & { drop(r: string): void } => {
  const m = { rows: [] as T[], left_out: {} as Record<string, number> };
  return Object.assign(m, { drop: (r: string) => { m.left_out[r] = (m.left_out[r] ?? 0) + 1; } });
};
const done = <T>(m: Mapped<T>): Mapped<T> => ({ rows: m.rows, left_out: m.left_out });

/** The company the question was about. `domain` is already confirmed by Agentory. */
export interface About { name: string; domain: string }

// ── Name → website ───────────────────────────────────────────────────────────────────────────

/** An address one of our own records already carries for this company, and which record. Free: nothing is looked up. */
export interface KnownAddress { domain: string; from: "linkedin_page" | "company_record" | "email_address" | "job_advert" | "news_article" }
export interface WebsiteCandidate { website: string; /** The address is the name itself ("acme.com" for Acme). */ name_is_address: boolean; seen_in: KnownAddress["from"][] }
export type WebsiteChoice =
  | { website: string; why: "exact_name" | "confirmed_on_site" }
  | { website: null; why: "no_exact_name" }
  /** Several companies, or one with several addresses. `candidates` is for a person or a site check, best first. */
  | { website: null; why: "several_companies"; candidates: WebsiteCandidate[] };

/**
 * One suggestion carrying exactly this name, or none: a near miss or a tie is not an answer.
 * The result is still only a HINT. The caller must confirm the name on the site before using it.
 */
export function chooseWebsite(name: string, data: unknown, known: readonly KnownAddress[] = []): WebsiteChoice {
  const hits = new Set(list(data).filter((r) => sameName(str(r.name), name)).map((r) => site(r.domain)).filter((d): d is string => !!d));
  // "about.acme.com" beside "acme.com" is the same company's site, not a second company.
  for (const d of [...hits]) if ([...hits].some((x) => d.endsWith(`.${x}`))) hits.delete(d);
  if (hits.size === 1) return { website: [...hits][0], why: "exact_name" };
  if (!hits.size) return { website: null, why: "no_exact_name" };
  const compact = normalizeCompany(name).replace(/[^a-z0-9]/g, "");
  const candidates = [...hits].map((website): WebsiteCandidate => ({ website, name_is_address: website.split(".")[0].replace(/-/g, "") === compact,
    seen_in: [...new Set(known.filter((k) => { const d = site(k.domain); return !!d && (d === website || d.endsWith(`.${website}`)); }).map((k) => k.from))].sort() }));
  // Only the ORDER uses what we know. Being first is a suggestion to check, never an answer.
  candidates.sort((a, b) => b.seen_in.length - a.seen_in.length || Number(b.name_is_address) - Number(a.name_is_address));
  return { website: null, why: "several_companies", candidates };
}

/** What a look at one candidate's own site showed. `names_company`: the site itself gives this company's name. */
export interface SiteCheck { website: string; names_company: boolean | null; redirects_to?: string | null }
/**
 * Settle a tie only when EVERY candidate was looked at and exactly one site is this company's: the others
 * failed or lead to it. One unread site, or two that carry the name, stay a question for a person.
 */
export function settleWebsite(choice: WebsiteChoice, checks: readonly SiteCheck[]): WebsiteChoice {
  if (choice.website !== null || choice.why !== "several_companies") return choice;
  const seen = choice.candidates.map((c) => checks.find((k) => site(k.website) === c.website));
  const own = choice.candidates.filter((c, n) => seen[n]?.names_company === true && !(seen[n]!.redirects_to && site(seen[n]!.redirects_to) !== c.website));
  if (own.length !== 1) return choice;
  const rest = choice.candidates.every((c, n) => c === own[0] || seen[n]?.names_company === false || (!!seen[n]?.redirects_to && site(seen[n]!.redirects_to) === own[0].website));
  return rest ? { website: own[0].website, why: "confirmed_on_site" } : choice;
}

// ── PredictLeads news events ─────────────────────────────────────────────────────────────────

/**
 * Events for one company. `signal` is the stored observation being checked, if any: a report that
 * the same project was cancelled often names no opening, so extract() finds no event in it. It is
 * kept as contradicting evidence when it names the company AND the signal's place.
 */
export function mapNewsEvents(data: unknown, about: About, category: LisaCategory, signal?: Observation): Mapped<Observation> {
  const m = out<Observation>(), root = obj(data);
  const included = new Map(list(root.included).map((x) => [`${x.type}:${x.id}`, obj(x.attributes)]));
  const linked = (e: Row, rel: string) => { const r = obj(obj(obj(e.relationships)[rel]).data); return included.get(`${r.type}:${r.id}`) ?? null; };
  // PredictLeads can list one article under several events. It is still one article saying one thing.
  const told = new Set<string>(), again = (o: Observation) => { const k = `${normalizeUrl(o.source_url) ?? o.source_url}|${JSON.stringify(o.attributes)}`; if (told.has(k)) return true; told.add(k); return false; };
  const subject: WatchSubject = { kind: "tracked_company", domain: about.domain, name: about.name, origin: "watchlist", categories: [category], cadence_minutes: 0 };
  for (const e of list(root.data)) {
    const a = obj(e.attributes), article = linked(e, "most_relevant_source"), owner = linked(e, "company1");
    if (!article || !str(article.url)) { m.drop("no_article"); continue; }
    // company2 is the other party (the partner, the target). Its event is not ours.
    if (owner && site(owner.domain) !== about.domain) { m.drop("about_another_company"); continue; }
    const sentence = str(a.article_sentence);
    if (!sentence) { m.drop("no_sentence"); continue; }
    const title = str(article.title) ?? "", url = str(article.url)!, published = day(article.published_at);
    // The article may be about several companies: only its sentences that name this one are read.
    const named = (str(article.body) ?? "").slice(0, 20_000).split(/(?<=[.!?])\s+|\n+/).filter((x) => x.toLowerCase().includes(about.name.toLowerCase())).slice(0, 8).join(" ");
    const got = extract({ url, title, description: sentence, markdown: named, published_at: published, published_precision: "exact", kind: "news" }, subject, category);
    const extra = { planned: a.planning === true ? "true" : null, provider_seen_at: day(a.found_at) };
    if (got.observations.length) {
      for (const o of got.observations) if (again(o)) m.drop("same_article_again"); else m.rows.push({ ...o, attributes: { ...o.attributes, ...extra } });
      continue;
    }
    const negation = `${title}. ${sentence}`.match(NEGATION_RE)?.[0] ?? null;
    const place = String(signal?.attributes.location ?? "").split(",")[0].trim().toLowerCase();
    const text = `${title} ${sentence}`.toLowerCase();
    if (signal && negation && place && signal.category === category && text.includes(place) && text.includes(about.name.toLowerCase())) {
      m.rows.push({ ...signal, company_name: about.name, company_domain: about.domain, title: title || sentence.slice(0, 140), description: sentence, attributes: { ...signal.attributes, ...extra },
        event_date: published, date_precision: published ? "day" : null, source_url: url, source_domain: domainOf(url) ?? "unknown", source_type: "news", excerpt: sentence.slice(0, 400), negation, fetch_url: undefined });
      continue;
    }
    m.drop(got.dropped[0]?.reason ?? "not_an_event");
  }
  return done(m);
}

// ── Openings ─────────────────────────────────────────────────────────────────────────────────

export type OpeningSource = "greenhouse" | "ashby" | "lever" | "workable" | "predictleads" | "hirebase";
export interface Opening extends JobPosting {
  /** What `posted_at` really is. */ date_basis: "posted" | "first_seen" | null;
  source: OpeningSource;
  /** The day an aggregator last saw the advert. An advert it lost sight of long ago is not shown to be open. */ last_seen_at: string | null;
  /** The employer's own number for one job advertised in several places. */ requisition: string | null;
}

const place = (v: unknown): string | null => str(v) ?? (() => { const l = obj(v); return [l.city, l.region, l.country].map(str).filter(Boolean).join(", ") || null; })();

/**
 * A folded Hirebase posting "lists every location", and the first need not be the one that matched the
 * search. So a place in the country that was asked for comes first; without one, the first is kept.
 */
function hirebasePlace(v: unknown, country?: string): string | null {
  const all = (Array.isArray(v) ? v : []).map((x) => ({ text: place(x), country: str(obj(x).country) ?? str(x) })).filter((x) => x.text);
  const want = country?.trim().toLowerCase();
  return (want ? all.find((x) => x.country?.toLowerCase().split(",").at(-1)!.trim() === want) : undefined)?.text ?? all[0]?.text ?? null;
}
/** Hirebase writes the company's fields flat ("company_data.x"); its own API nests them. */
const companyField = (r: Row, k: string): unknown => r[`company_data.${k}`] ?? obj(r.company_data)[k];
/** Adverts often end with a recruiter's address or number. It is not needed and not kept. */
const noContact = (v: string | null): string | null => str(v?.replace(/[\w.+-]+@[\w-]+\.[\w.-]+|(?<![\w/])\+?\d[\d\s().-]{8,}\d(?!\w)/g, ""));
const plain = (v: unknown): string | null => str(str(v)?.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " "));

/**
 * `country`: the country the search was limited to, if any.
 * `board_confirmed`: the board's address was read from the company's own website. Only Greenhouse
 * states the employer on each row; on the others a board name proves nothing by itself.
 */
export function mapOpenings(source: OpeningSource, data: unknown, about: (About & { board_confirmed?: boolean }) | null, country?: string): Mapped<Opening> {
  const m = out<Opening>(), root = obj(data);
  // Hirebase answers a title nobody advertises with SIMILAR titles. Those were not asked for.
  if (source === "hirebase" && root.title_fallback && !(Array.isArray(root.title_fallback) && !root.title_fallback.length)) { for (const _ of list(root.jobs)) m.drop("similar_title_only"); return done(m); }
  if (source !== "hirebase" && !about) { m.drop("no_company"); return done(m); }
  const rows = list(source === "lever" ? root.postings : source === "predictleads" ? root.data : source === "hirebase" ? root.jobs : root.items);
  // One call reads one page of a board. The rest is said to be unread, so a large board never looks fully checked.
  const total = source === "greenhouse" || source === "ashby" || source === "workable" ? num(root.total) : null;
  if (total !== null && total > rows.length) m.left_out.on_further_pages = total - rows.length;
  const owners = new Map(list(root.included).map((x) => [String(x.id), site(obj(x.attributes).domain)]));
  for (const r of rows) {
    const a = source === "predictleads" ? obj(r.attributes) : r;
    const o: Opening = { company: about?.name ?? null, company_domain: about?.domain ?? null, company_linkedin: null, title: str(a.title), url: null, posted_at: null, location: place(a.location),
      employment_type: null, description: noContact(str(a.description)), provider_job_id: str(r.id) ?? (num(r.id) !== null ? String(r.id) : null), closed: false, date_basis: null, source, last_seen_at: null, requisition: null };
    if (source === "greenhouse") {
      if (!sameName(str(r.company_name), about!.name) && !(about!.board_confirmed && !str(r.company_name))) { m.drop("other_company"); continue; }
      // updated_at moves whenever the text is edited, so it is not the posting date.
      o.url = str(r.absolute_url); o.posted_at = day(r.first_published); o.requisition = num(r.internal_job_id) !== null ? String(r.internal_job_id) : null;
    } else if (source === "ashby" || source === "lever" || source === "workable") {
      if (!about!.board_confirmed) { m.drop("board_not_confirmed"); continue; }
      if (source === "ashby") { if (r.is_listed === false) { m.drop("not_public"); continue; } o.url = str(r.job_url); o.posted_at = day(r.published_at); o.employment_type = str(r.employment_type); }
      if (source === "lever") { o.url = str(r.hosted_url); o.posted_at = day(r.created_at); o.employment_type = str(r.commitment); }
      if (source === "workable") { o.url = str(r.url); o.posted_at = day(r.published_at); o.employment_type = str(r.worktype); o.closed = !!str(r.state) && r.state !== "published"; }
    } else if (source === "predictleads") {
      const owner = owners.get(String(obj(obj(obj(r.relationships).company).data).id));
      if (owner && owner !== about!.domain) { m.drop("other_company"); continue; }
      o.url = str(a.url); o.closed = a.status === "closed"; o.posted_at = day(a.posted_at);
      o.last_seen_at = day(a.last_seen_at);
      if (!o.posted_at && day(a.first_seen_at)) { o.posted_at = day(a.first_seen_at); o.date_basis = "first_seen"; }
    } else {
      // An agency's advert does not show that the named company is the one hiring. The search already asks to leave them out.
      if (r.recruiter_agency === true || companyField(r, "is_recruiting_agency") === true) { m.drop("recruiting_agency"); continue; }
      o.company = str(r.company_name); o.company_domain = site(r.company_link); o.company_linkedin = str(companyField(r, "linkedin_link"));
      if (about && !sameName(o.company, about.name) && o.company_domain !== about.domain) { m.drop("other_company"); continue; }
      o.title = str(r.job_title); o.url = str(r.application_link); o.posted_at = day(r.date_posted); o.location = hirebasePlace(r.locations, country); o.description = noContact(plain(r.description));
      o.employment_type = str(r.job_type); o.closed = r.expired === true; o.provider_job_id = str(r._id);
    }
    if (o.posted_at && !o.date_basis) o.date_basis = "posted";
    m.rows.push(o);
  }
  return done(m);
}

/**
 * Openings through LISA's own posting rules (watched roles, age, duplicates, closed). `kept`: the
 * openings that passed. The rules use one word for "closed" and "too old", and one for "not a role we
 * watch" and "no roles were given"; the counts keep them apart, because a live old job is not a closed one.
 */
export function observeOpenings(openings: readonly Opening[], ctx: JobExtractContext, seen: Set<string> = new Set()): Mapped<Observation> & { kept: Opening[] } {
  const m = out<Observation>(), kept: Opening[] = [];
  const reason = (p: Opening, d: string | null) =>
    d === "expired_posting" ? (p.closed ? "closed" : "outside_date_window") : d === "below_significance" ? (ctx.watchTitles.length ? "not_a_watched_role" : "no_watched_roles_given") : d ?? "invalid_hit";
  for (const p of openings) {
    // The same limit as for the posting date: one number for "too old to count as current".
    if (p.last_seen_at && !p.closed && (ctx.now.getTime() - Date.parse(p.last_seen_at)) / 86_400_000 > ctx.windowDays) { m.drop("not_seen_recently"); continue; }
    const { observation, dropped } = extractJobPosting(p, ctx, seen);
    if (!observation) { m.drop(reason(p, dropped)); continue; }
    kept.push(p);
    const o = { ...observation, attributes: { ...observation.attributes, reported_by: p.source, ...(p.last_seen_at ? { last_seen_at: p.last_seen_at } : {}), ...(p.requisition ? { requisition: p.requisition } : {}) } };
    if (p.date_basis !== "first_seen") { m.rows.push(o); continue; }
    m.rows.push({ ...o, description: `${p.company} was advertising a ${p.title} role${p.location ? ` in ${p.location}` : ""}, first seen on ${p.posted_at}.`,
      attributes: { ...o.attributes, posted_at: null, first_seen_at: p.posted_at }, date_precision: "approximate" });
  }
  return { ...done(m), kept };
}

// ── SEC Form D ───────────────────────────────────────────────────────────────────────────────

/**
 * A Form D is the company's OWN statement on a public register: `press_release`, never an
 * independent source. Its amounts are what is OFFERED and SOLD SO FAR. They are kept under their own
 * names and never as `amount_usd_m`, because verify() would then call a normal part-sold round a
 * contradiction of the press report. Officers named in the notice are not read.
 *
 * `notice` is the full form when it was bought. `signal` is the raise being checked: its round is
 * carried over so that the filing joins that event instead of starting a second one.
 *
 * SEC's search looks through the whole notice, so it also returns funds NAMED AFTER the company ("ABC Acme-I,
 * LLC", set up by others to buy its shares). Money raised by such a fund is not money raised by the company. A
 * notice counts only when the company is the issuer or one of several joint issuers, under exactly its name.
 */
export function mapFormD(search: unknown, about: About, signal?: Observation, notice?: unknown): Mapped<Observation> {
  const m = out<Observation>(), n = obj(notice), rows = list(obj(search).results);
  const own = (r: Row) => sameName(str(r.issuer_name), about.name) ? r : list(r.issuers).find((x) => sameName(str(x.name), about.name)) ?? null;
  const inside = (x: string | null) => !!x && ` ${normalizeCompany(x).replace(/[^a-z0-9]+/g, " ")} `.includes(` ${normalizeCompany(about.name).replace(/[^a-z0-9]+/g, " ")} `);
  const cik = (r: Row | null) => { const x = r && (str(r.cik) ?? (num(r.cik) !== null ? String(r.cik) : null)); return x && /^\d{1,10}$/.test(x) ? x.padStart(10, "0") : null; };
  // One company has one SEC number. Two numbers under one name are two companies, and nothing here says which is ours.
  const ambiguous = new Set(rows.map((r) => cik(own(r))).filter(Boolean)).size > 1;
  for (const r of rows) {
    const issuer = own(r);
    if (!issuer) { m.drop([str(r.issuer_name), ...list(r.issuers).map((x) => str(x.name))].some(inside) ? "fund_named_after_company" : "other_company"); continue; }
    if (ambiguous) { m.drop("several_companies_with_this_name"); continue; }
    const id = str(r.accession_number), filed = day(r.filing_date), url = str(r.filing_index_url) ?? str(r.primary_doc_url);
    if (!id || !filed || !url) { m.drop("missing_source"); continue; }
    const full = str(n.accession_number) === id ? n : null;
    if (full && /pooled investment fund/i.test(str(full.industry_group) ?? "")) { m.drop("fund_not_company"); continue; }
    const m$ = (v: unknown) => { const x = num(v); return x === null ? null : Math.round(x / 1e4) / 100; };
    const offered = full && full.total_offering_amount_indefinite !== true ? m$(full.total_offering_amount) : null, sold = full ? m$(full.total_amount_sold) : null;
    const first = full ? day(full.date_of_first_sale) : null;
    const says = `Form D${r.is_amendment === true ? " (amended)" : ""} filed by ${str(r.issuer_name)} on ${filed}${offered !== null ? `: $${offered}M offered` : ""}${sold !== null ? `${offered !== null ? "," : ":"} $${sold}M sold` : ""}.`;
    m.rows.push({ category: "funding", company_name: about.name, company_domain: about.domain, title: `${about.name}: private raise filed with the SEC`, description: says,
      attributes: { round: signal?.attributes.round ?? null, amount_usd_m: null, filing_offered_usd_m: offered, filing_sold_usd_m: sold, filing_id: id, issuer_cik: cik(issuer), business_state: str(r.business_state) },
      event_date: first ?? filed, date_precision: first ? "day" : "approximate", source_url: url, source_domain: "sec.gov", source_type: "press_release", excerpt: says, negation: null });
  }
  return done(m);
}

/** A difference worth showing a person. Not a contradiction: rounds are filed in parts, and late. */
export function filingDifference(reported: Observation, filing: Observation): string | null {
  const said = num(reported.attributes.amount_usd_m), offered = num(filing.attributes.filing_offered_usd_m);
  return said !== null && offered !== null && offered < said * 0.75 ? `The report says $${said}M; the filing offers $${offered}M. There may be another filing.` : null;
}

// ── Companies found through their openings, for ATLAS ────────────────────────────────────────

/**
 * Name, website and LinkedIn page only. Hirebase can also state a size, an industry and a summary. They
 * are left out: no rule lets them prove anything (evidenceAuthority.ts), and tested in the shared engine
 * they change no verdict. What helps is the LinkedIn page: it leads to the record that CAN prove size.
 * docs/architecture/alexandria/ALEXANDRIA_PROVIDER_MATRIX.md, "What Hirebase says about a company".
 * The ATLAS adapter adds its own provider id.
 */
export function companiesFromOpenings(openings: readonly Opening[], retrievedAt: string): Omit<ProviderCompany, "provider">[] {
  const by = new Map<string, Omit<ProviderCompany, "provider">>();
  for (const o of openings) {
    if (!o.company || !o.company_domain || o.closed || by.has(o.company_domain)) continue;
    by.set(o.company_domain, { recordId: o.provider_job_id ?? o.company_domain, retrievedAt, name: o.company, domain: o.company_domain, linkedinUrl: o.company_linkedin });
  }
  return [...by.values()];
}
