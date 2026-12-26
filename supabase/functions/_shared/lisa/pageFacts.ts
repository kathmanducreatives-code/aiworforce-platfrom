// LISA · READING A PAGE BY RULES (2026-12-26): who the article is about, and that company's website.
//
// The model reader (sourceReading.ts with a FactModel) extracts many facts and costs a model call per page.
// The two facts that decide whether a headline is usable at all are the COMPANY and its WEBSITE. This
// module finds those without a model, or finds nothing:
//   * a company is named only when the article's own sentences use it as an organisation (the subject of the
//     event, "X, a manufacturer of …", "X, Inc.", the target of an investment), it recurs, and no other
//     name is close. A person, a place, the publisher, an investor and a government body are never it.
//   * a website is taken only when the page LINKS the company's name to it, or states it in a sentence with
//     the company's name. It is never built from the name, and never the publisher's own address.
// Every result is an EventFactsV1 fact with a verbatim excerpt that passed the same validator as the
// model's facts. Two plausible companies → none. PURE.

import { type EventFactsV1, pageText, parseEventFacts } from "./eventFacts.ts";
import { companyFromHeadline } from "./extract.ts";
import { assessCandidateName, domainLabel, ROUNDUP } from "./identity.ts";
import { isWireService } from "./sourceQuality.ts";
import type { LisaCategory } from "./types.ts";

const compact = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LEGAL = String.raw`(?:Inc|LLC|L\.L\.C|Corp|Corporation|Co|Company|Ltd|Limited|GmbH|plc|LP|LLP|Incorporated)`;
const stripLegal = (s: string) => s.replace(new RegExp(String.raw`,?\s+${LEGAL}\.?$`), "").replace(/[™®©]/g, "").trim();
const NAME = String.raw`(?:\p{Lu}[\p{L}\p{N}&'’.+-]*|&)(?:\s+(?:\p{Lu}[\p{L}\p{N}&'’.+-]*|&|of(?=\s+\p{Lu}))){0,5}`;
/** What a sentence calls an organisation: "…, a family-owned manufacturer of …". */
const BUSINESS = String.raw`(?:manufacturer|maker|producer|fabricator|distributor|wholesaler|supplier|contractor|builder|provider|processor|foundry|company|firm|business|subsidiary|division|corporation|operator|retailer|developer|brand|platform|leader|dealer|integrator)s?`;
const ROLE = String.raw`(?:chief\s+\w+|ceo|coo|cfo|cto|president|vice president|vp|director|manager|founder|co-founder|owner|chairman|chairwoman|chair|partner|governor|gov\.?|mayor|senator|sen\.?|rep\.?|commissioner|secretary|superintendent|spokes\w+|editor|reporter|analyst)`;

/** Verbs whose subject is the company this trigger is about. An announcer ("VAI announced that …") is weaker. */
const SUBJECT_VERBS: Record<LisaCategory, string> = {
  expansion: String.raw`opens?|opened|(?:is |are )?opening|expands?|expanded|(?:is |are )?expanding|breaks? ground|broke ground|invests?|(?:is )?investing|builds?|(?:is )?building|adds?|(?:is )?adding|plans?|(?:is )?planning|will|to|begins?|completes?|completed|unveils?|has|hosted|celebrated|celebrates`,
  hiring: String.raw`(?:is |are )?(?:now )?hiring|hires|plans?|will|to|(?:is |are )?(?:looking|seeking|preparing|adding|expanding)|adds?|has|expects|needs`,
  funding: String.raw`raises?|raised|secures?|secured|receives?|received|lands?|landed|closes?|closed|completes?|completed`,
  product_launch: String.raw`launch(?:es|ed)|introduc(?:es|ed)|unveil(?:s|ed)|debut(?:s|ed)|releas(?:es|ed)|expands?|expanded|adds?|rolls out|is launching|offers`,
  leadership_change: String.raw`names?|named|appoints?|appointed|promotes?|promoted|hires?|hired|taps|tapped|elected|elects|welcomes?|selected|has (?:named|appointed|promoted|hired|elected|selected)`,
  technology: String.raw`selects?|selected|deploys?|deployed|implements?|implemented|adopts?|adopted|goes live|went live|chose|chooses|migrat\w+|standardi[sz]e[sd]?|modernized|has (?:selected|deployed|implemented|adopted|modernized|standardi[sz]ed|chosen)|replaced|turned to|needed|uses`,
};
/** The company an investor's deal is about: "invests in X", "a majority stake in X", "partners with X". */
const DEAL_TARGET = new RegExp(String.raw`(?:investment (?:in|into|by \S+(?: \S+){0,4} in)|invest(?:s|ed)? in|(?:majority|minority|controlling)?\s*(?:stake|interest) in|partner(?:s|ed) with|to acquire|acquires?|acquired|recapitali[sz](?:es|ed|ation of)|backs)\s+(${NAME})`, "gu");
const HEADING_NOISE = /\b(sign in|subscribe|newsletter|cookie|privacy policy|advertis|all rights reserved|click here|read more|share this)\b/i;

export interface PageInput {
  markdown: string; url: string; host: string | null; headline: string; description: string; category: LisaCategory;
  /** The headline's name, confirmed or not (null when the headline gives none). */
  headline_name: string | null;
  /** The headline name already stands on its own: the page may confirm it or add its website, never swap it. */
  resolved: boolean;
  source_class: EventFactsV1["source_class"]; read_at: string;
}

/** Article sentences: paragraphs that read as prose, without menus and unrelated link lists. */
export function articleSentences(text: string): string[] {
  return text.split(/\n+/).map((l) => l.trim()).filter((l) => l.length >= 60 && /[.!?]["”’)]?(?:\s|$)/.test(l) && !HEADING_NOISE.test(l))
    .flatMap((l) => l.split(/(?<=[.!?]["”]?)(?<!\b(?:Inc|Co|Corp|Ltd|St|Mt|Ft|Gov|Dr|No|Mr|Ms|Mrs|Sen|Rep|[A-Z])\.)\s+(?=[\p{Lu}"“])/u)).map((s) => s.trim()).filter((s) => s.length >= 25);
}

const PLACE_NAME = /^(?:North|South|East|West|New|Northwest|Northeast|Southwest|Southeast)?\s*(?:Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|Hampshire|Jersey|Mexico|York|Carolina|Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|Tennessee|Texas|Utah|Vermont|Virginia|Washington|Wisconsin|Wyoming|United States|America|Canada|Europe|Asia|Midwest|U\.?S\.?A?\.?)$/i;
const NOT_A_COMPANY = /\b(?:County|City|University|College|Association|Institute|Chamber|Council|Committee|Commission|Authority|Department|Board|Union|School|Parish|Township|Street|Avenue|Road|Park|Airport|Conference|Expo|Summit|Awards?|Act|Credit|Program|Project|Series|Magazine|News|Journal|Times|Center|Centre|Plant|Facility|Day|Week|Month)$/i;
const STATE_ABBR = /^(?:Ala|Ariz|Ark|Calif|Colo|Conn|Del|Fla|Ga|Ill|Ind|Kan|Ky|La|Md|Mass|Mich|Minn|Miss|Mo|Mont|Neb|Nev|Okla|Ore|Pa|Tenn|Tex|Va|Vt|Wash|Wis|Wyo|OEM|[NSRW]\.? ?[A-Z])\.?$/;
const CALENDAR = /^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)[a-z]*\.?\b/;
const COMMON = /^(?:The|This|That|These|Those|It|Its|We|Our|They|He|She|His|Her|With|When|While|As|At|In|On|For|By|From|After|Before|If|But|And|More|Many|Most|Some|One|Two|Three|Company|Officials?|Employees?|Customers?|Manufacturers?|Contractors?|Distributors?|Business(?:es)?|There|Here|How|Why|What|Who|Image|Photo|Credit|Courtesy|Tax|Job|Jobs|Chief|President|CEO|COO|Vice|Senior|General|Local|New|Series|Phase|Additionally|However|Today|Now|Last|Next|Since|Founded|Based|Headquartered|Located|Although|Through|Under|During|According|Also|To|A|An|Private Equity)$/;

function isPerson(name: string, text: string): boolean {
  const parts = name.split(/\s+/);
  const n = esc(name);
  // A surname alone: the text gives that person's title and first name somewhere.
  if (parts.length === 1) {
    const next = new RegExp(String.raw`^\s+(?:\p{Lu}[\p{L}.]+\s+){1,2}${n}(?![\p{L}\p{N}])`, "u"); // capitals matter here: "officer of Acme" is not a person
    return [...text.matchAll(new RegExp(String.raw`\b(?:${ROLE}|mr\.|ms\.|mrs\.|dr\.)`, "gi"))].some((m) => next.test(text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 80)));
  }
  if (parts.length > 4) return false;
  if (new RegExp(String.raw`\b(?:founded|started|owned|led|run|headed) by\s+(?:\w+\s+){0,2}${n}\b`).test(text)) return true;
  return new RegExp(String.raw`(?:\b${ROLE}|\bMr\.|\bMs\.|\bMrs\.|\bDr\.)\s+(?:\(\w+\)\s+)?${n}\b`, "i").test(text)
    || new RegExp(String.raw`\b${n},\s+(?:(?:the|its|our|a|an|who|\w+['’]s|co-?)\s*){0,2}(?:\w+[ -]){0,4}?${ROLE}\b`, "i").test(text)
    || new RegExp(String.raw`\b${n}\s+(?:as|to)\s+(?:its\s+|the\s+|be\s+)?(?:new\s+|next\s+|incoming\s+)?${ROLE}\b`, "i").test(text);
}

interface Found { name: string; score: number; excerpt: string; first: number; subject: boolean }

function findCompany(p: PageInput, sents: string[], text: string): Found | null {
  const found = new Map<string, Found>();
  const site = compact(domainLabel(p.host));
  const note = (raw: string | null | undefined, weight: number, i: number, subject = false) => {
    let name = stripLegal(String(raw ?? "").replace(/^(?:The|At|In|For|When|With|While|As|From|To|About|Why|How)\s+(?=\p{Lu})/u, "").replace(/['’]s?$/, "").replace(/[,.;:]+$/, (m) => (/\bCo\.$/.test(String(raw)) ? "." : ""))).trim();
    name = name.replace(/^\p{Lu}[\p{L}.]+-based\s+/u, "");
    name = name.replace(/\s+(?:&|of)$/, "");
    const w = name.split(/\s+/);
    if (name.length < 3 || new RegExp(`^${LEGAL}\\b`).test(name) || STATE_ABBR.test(name) || w.length > 6 || COMMON.test(name) || /^Project\s/.test(name) || COMMON.test(w[0]) && w.length === 1 || CALENDAR.test(name) || PLACE_NAME.test(name) || NOT_A_COMPANY.test(name)) return;
    if (assessCandidateName(name, { text: `${name} ${name}`, sourceDomain: null }).status !== "candidate") return;
    // The outlet's own name is not the subject, except on the company's own site or its wire release.
    if (site.length >= 3 && (compact(name) === site || site.startsWith(compact(name)) && compact(name).length >= 6) && !p.headline.toLowerCase().includes(w[0].toLowerCase())) return;
    // A software vendor's newsroom announces its customer: on its own site the vendor is not who adopted anything.
    if (p.category === "technology" && site.length >= 3 && compact(name) === site && !new RegExp(`${esc(name)}\\s+(?:${SUBJECT_VERBS.technology})\\b`, "iu").test(p.headline)) return;
    if (isPerson(name, text)) return;
    const k = compact(name), at = found.get(k), pos = Math.max(0, 6 - i) / 3; // the lead names the subject
    if (at) { at.score += weight * 0.5; at.subject ||= subject; } else found.set(k, { name, score: weight + pos, excerpt: sents[i], first: i, subject });
  };
  const verb = new RegExp(String.raw`(?:^|[\s"“(])(${NAME})(?:\s*\([^)]{1,30}\))?(?:,[^,.]{3,120},)?\s+(?:(?:today|recently|also|officially|has|have|is|are)\s+){0,2}(?:${SUBJECT_VERBS[p.category]})\b`, "gu");
  const announced = new RegExp(String.raw`(?:^|[\s"“(])(${NAME})(?:\s*\([^)]{1,30}\))?(?:,[^.]{3,160},)?\s+(?:today\s+|recently\s+|has\s+)?(?:announce[sd]?|announcing)\b`, "gu");
  const apposed = new RegExp(String.raw`(?:^|[\s"“(])(${NAME})(?:,?\s+${LEGAL}\.?)?(?:\s*\([^)]{1,40}\))?,?\s+(?:is\s+|are\s+)?(?:an?|the|one of)\s+(?:[^.,;]{0,90}\s)?${BUSINESS}\b`, "gu");
  const legal = new RegExp(String.raw`(?:^|[\s"“(])(${NAME}),?\s+${LEGAL}\b`, "gu");
  const lead = sents.slice(0, 12);
  lead.forEach((s, i) => {
    if (p.category === "funding") for (const m of s.matchAll(DEAL_TARGET)) note(m[1], 4, i, true);
    for (const m of s.matchAll(verb)) note(m[1], 3, i, true);
    for (const m of s.matchAll(apposed)) note(m[1], 2.5, i);
    for (const m of s.matchAll(legal)) note(m[1], 1.5, i);
    // Announcing somebody else's adoption or deal is what vendors and investors do.
    for (const m of s.matchAll(announced)) note(m[1], p.category === "technology" || p.category === "funding" ? 0.5 : 2, i, p.category !== "technology" && p.category !== "funding");
    if (i < 4) note(companyFromHeadline(s), p.category === "technology" || p.category === "funding" ? 0.5 : 1.5, i);
  });
  // The headline's own (unconfirmed) name counts when the article uses the same words again.
  if (p.headline_name && lead.length) {
    const i = lead.findIndex((s) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(p.headline_name!)}(?![\\p{L}\\p{N}])`, "u").test(s));
    if (i >= 0) note(p.headline_name, 3, i, true);
  }
  // "Acme" and "Acme Tool" are one company: the fuller name the lead uses takes the shorter one's evidence.
  const all = [...found.values()].sort((a, b) => b.name.length - a.name.length);
  for (const long of all) for (const short of all) {
    if (long === short || !short.score || !long.score) continue;
    if (compact(long.name).startsWith(compact(short.name)) && long.name.split(/\s+/).length > short.name.split(/\s+/).length) {
      long.score += short.score * 0.7; long.subject ||= short.subject; if (short.first < long.first) { long.first = short.first; } short.score = 0;
    }
  }
  const head = `${p.headline} ${p.description}`.toLowerCase();
  // The article's own headline opens with this name: it is the subject, unless the headline is a deal somebody else did.
  const opens = compact(p.headline.replace(/^(?:[A-Z]{2}|[A-Z][a-z]+)\s*[:|]\s*/, "").replace(/^The\s+/i, ""));
  const byInvestor = p.category === "funding" && [...p.headline.matchAll(DEAL_TARGET)].length > 0;
  const ranked = all.filter((f) => f.score > 0).map((f) => {
    const n = (text.match(new RegExp(`(?<![\\p{L}\\p{N}])${esc(f.name.split(/\s+/).slice(0, 2).join(" "))}(?![\\p{L}\\p{N}])`, "gu")) ?? []).length;
    const inHead = head.includes(f.name.toLowerCase()) || head.includes(f.name.split(/\s+/)[0].toLowerCase()) && f.name.split(/\s+/)[0].length >= 4;
    return { ...f, n, inHead, score: f.score + Math.min(n, 6) * 0.5 + (inHead ? 3 : 0) + (!byInvestor && compact(f.name).length >= 4 && opens.startsWith(compact(f.name)) ? 5 : 0) };
  }).filter((f) => f.n >= 2 && (f.subject || f.inHead)).sort((a, b) => b.score - a.score);
  const [best, next] = ranked;
  if (!best || best.first > 5 || best.score < 6) return null;
  if (next && best.score < next.score * 1.3) return null; // two plausible companies: say nothing
  return best;
}

const NOT_A_SITE = /(?:^|\.)(?:facebook|twitter|x|linkedin|instagram|youtube|youtu|google|goo|bit|tinyurl|t|pinterest|reddit|tiktok|threads|whatsapp|wikipedia|yahoo|bloomberg|reuters|nasdaq|nyse|finviz|marketwatch|crunchbase|amazon|apple|vimeo|flickr|medium|substack|eventbrite|indeed|glassdoor|ziprecruiter|nylas|hubspot|mailchimp|constantcontact)\.[a-z.]{2,6}$/i;
const isGov = (h: string) => /\.(?:gov|mil|edu)$|\.state\.[a-z]{2}\.us$/.test(h);
const HOST = /\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+(?:com|net|org|us|co|io|biz|info|ca|co\.uk|de))\b(\/[^\s)\]]*)?/gi;

/** The company's website as the page gives it: its name linked to it, or stated beside its name. */
export function findWebsite(name: string, markdown: string, host: string | null): { host: string; excerpt: string } | null {
  const own = String(host ?? "").toLowerCase().replace(/^www\./, ""), nm = compact(name.replace(/^The\s+/i, ""));
  const first = compact(name.replace(/^The\s+/i, "").split(/\s+/)[0]);
  const words = name.replace(/^The\s+/i, "").split(/\s+/).map(compact).filter(Boolean);
  const bad = (h: string) => NOT_A_SITE.test(h) || isGov(h) || isWireService(h) || own === h || own.endsWith(`.${h}`) || h.endsWith(`.${own}`);
  const clean = (h: string) => h.toLowerCase().replace(/^www\d?\./, "");
  /** The address itself carries the name: the whole of it, or its distinctive start ("faithtechinc", "andyegan"). */
  const spells = (h: string) => {
    const l = compact(domainLabel(h));
    const long = words.filter((w) => w.length > 1).join("");
    return l.length >= 3 && (l === nm || l === long || nm.length >= 5 && l.startsWith(nm) || l.length >= 6 && (nm.startsWith(l) || long.startsWith(l)) || first.length >= 4 && l.startsWith(first) && long.startsWith(l.replace(/(?:inc|usa|co|corp|group)$/, "")));
  };
  const hits = new Map<string, { excerpt: string; score: number }>();
  const add = (h: string, excerpt: string, score: number) => { const at = hits.get(h); if (!at || at.score < score) hits.set(h, { excerpt: excerpt.slice(0, 380), score }); };
  for (const m of markdown.matchAll(/\[([^\]\[]{2,90})\]\((https?:\/\/[^)\s]+)\)/g)) {
    let u: URL; try { u = new URL(m[2]); } catch { continue; }
    const h = clean(u.hostname); if (bad(h)) continue;
    const label = compact(m[1]), root = u.pathname.replace(/\/+$/, "").split("/").filter(Boolean).length <= 1;
    // [Acme Tool](https://acmetool.com): the page itself says whose site this is.
    if (label && (label === nm || nm.length >= 6 && (label.startsWith(nm) || nm.startsWith(label) && label.length >= Math.max(5, first.length))) && (spells(h) || root)) add(h, m[0], spells(h) ? 5 : 3);
    else if (spells(h)) add(h, m[0], 4);
  }
  const plain = markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  for (const line of plain.split(/\n+/)) for (const m of line.matchAll(HOST)) {
    const h = clean(m[1]); if (bad(h) || !spells(h) || /@$/.test(line.slice(0, m.index))) continue;
    const at = m.index ?? 0, from = Math.max(0, at - 200);
    add(h, line.slice(from, at + m[0].length).trim().length >= 12 ? line.slice(from, at + m[0].length).trim() : line.trim(), 4);
  }
  const ranked = [...hits].sort((a, b) => b[1].score - a[1].score || a[0].length - b[0].length);
  if (!ranked.length) return null;
  const root = (h: string) => domainLabel(h);
  // Two different sites equally supported: not confirmed. (investors.acme.com and acme.com are one.)
  if (ranked[1] && ranked[1][1].score === ranked[0][1].score && root(ranked[1][0]) !== root(ranked[0][0])) return null;
  const pick = ranked[0][0], label = root(pick);
  return { host: pick.slice(pick.lastIndexOf(`${label}.`)), excerpt: ranked[0][1].excerpt };
}

/** The page's own publication or dateline date, near the top. Never a date from the body of the story. */
function pageDate(text: string): { iso: string; excerpt: string } | null {
  const top = text.slice(0, 2500);
  const m = top.match(/(?:(?:published|posted|updated|released)[^\n]{0,30}?|\/\s*|,\s+|^|\n|\()((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},\s+20\d\d)(?=\s*(?:\n|$|\/|\)|—|–|-|\||at\b|by\b|\d{1,2}:))/i);
  if (!m) return null;
  const d = new Date(`${m[1].replace(".", "")} UTC`);
  if (Number.isNaN(d.getTime())) return null;
  const at = (m.index ?? 0) + m[0].indexOf(m[1]);
  return { iso: d.toISOString().slice(0, 10), excerpt: top.slice(at, at + m[1].length) };
}

export interface PageRead { facts: EventFactsV1; /** The article's opening sentences (for reading the event again). */ lead: string }

export function readPageByRules(p: PageInput): PageRead {
  const { text, truncated } = pageText(p.markdown);
  const sents = articleSentences(text);
  const raw: Array<Record<string, unknown>> = [];
  let company: string | null = null;
  if (p.resolved && p.headline_name) company = p.headline_name; // stays the headline's: only its website is looked up
  else if (!ROUNDUP.test(p.headline)) {
    const f = findCompany(p, sents, text);
    if (f) { company = f.name; const at = sents.find((s) => s.includes(f.name)) ?? f.excerpt; const i = at.indexOf(f.name); raw.push({ field: "company_name", value: f.name, excerpt: at.slice(Math.max(0, i - 150), i + 220).trim() }); }
  }
  const site = company ? findWebsite(company, p.markdown, p.host) : null;
  const d = pageDate(text);
  if (d) raw.push({ field: "publication_date", value: d.iso, precision: "day", excerpt: d.excerpt });
  const page = { url: p.url, host: p.host, truncated, source_class: p.source_class, read_at: p.read_at, model: null };
  const facts = parseEventFacts({ facts: raw }, { ...page, text });
  if (site) {
    // A link's address is on the page but not in its visible text: checked against the page as fetched.
    const s = parseEventFacts({ facts: [{ field: "company_domain", value: site.host, excerpt: site.excerpt }] }, { ...page, text: p.markdown });
    facts.facts.push(...s.facts); if (s.facts.length) facts.unknown = facts.unknown.filter((x) => x !== "company_domain");
  }
  return { facts, lead: sents.slice(0, 5).join(" ").slice(0, 1600) };
}
