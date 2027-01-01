// LISA V2 — EXTRACTION: one search hit → zero or more Observations.
//
// Deterministic. A claim is extracted only when the text itself states it:
// a funding verb with a round or an amount; an opening verb with a facility
// and a place; a launch verb with something launched; hiring language with
// enough scale to be a business development (not one job ad). Nothing is
// inferred, filled in or paraphrased — `excerpt` is the source's own sentence.
//
// PURE.

import type { DropReason, JobPosting, LisaCategory, Observation, SearchHit, WatchSubject } from "./types.ts";
import { isRedirectUrl, isWireService, normalizeUrl } from "./sourceQuality.ts";
import { assessCandidateName, ROUNDUP } from "./identity.ts";
import { datesIn } from "./eventFacts.ts";

const JOB_BOARDS = ["linkedin.com", "indeed.com", "glassdoor.com", "greenhouse.io", "lever.co", "ashbyhq.com", "workable.com", "wellfound.com"];
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

export const NEGATION_RE = /\b(denies|denied|deny|not raising|no plans to|has no plans|cancell?ed|cancels|postpone[sd]?|scrapped|retracts?|retracted|false report|withdrawn|withdraws|unfounded|rumou?rs?)\b/i;

export function domainOf(url: string | null | undefined): string | null {
  try {
    const u = new URL(String(url ?? ""));
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch { return null; }
}

export function slug(s: string): string {
  return s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "x";
}

/** A date stated in the text (ISO yyyy-mm-dd), or null. Month-only dates resolve to the 1st. */
export function dateInText(text: string): string | null {
  const iso = text.match(/\b(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const mdy = text.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2}),?\s+(20\d\d)\b/i);
  if (mdy) return `${mdy[3]}-${String(MONTHS[mdy[1].toLowerCase().replace(".", "")]).padStart(2, "0")}-${mdy[2].padStart(2, "0")}`;
  const my = text.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d\d)\b/i);
  if (my) return `${my[2]}-${String(MONTHS[my[1].toLowerCase()]).padStart(2, "0")}-01`;
  return null;
}

const SENTENCE_END = /(?<=[.!?])(?<!\b(?:U\.S|U\.K|St|Mt|Ft|Gov|Dr|No)\.)\s+(?=[A-Z"“#])/;

/**
 * A numbered bibliography entry ("10. AutoTechInsight. (2025, March 28). Fuyao Glass announces …") is a
 * citation in somebody else's article, not a report of the event: its place and date are not this
 * page's (Brain TEST 2026-12-19: Fuyao stored in Alabama, Eaton in Ohio, both from one ETF article).
 */
const CITATION = /(?:^|\s)\d{1,3}\.\s+[^()]{2,90}\.\s+\((?:19|20)\d\d(?:,\s*[A-Za-z]+\.?(?:\s+\d{1,2})?)?,?\)\.\s.*?(?=\s\d{1,3}\.\s+[A-Z]|$)/gs;
const withoutCitations = (t: string) => t.replace(/\s+/g, " ").replace(CITATION, " ").trim();

function sentences(text: string): string[] {
  // A markdown heading ("# stow Group opens …") starts a new sentence: otherwise a headline merges
  // with the snippet after it and a word there ("warehouse automation") reclassifies the facility.
  // "U.S." and "St." do not end a sentence: "Expands … with New U.S. Production Facility" was cut in two
  // and lost its facility, so the event was dropped (real hits, 2026-12-09: nVent, Johnson & Johnson).
  return text.replace(/\s+/g, " ").split(SENTENCE_END).map((s) => s.replace(/^#+\s*/, "").trim()).filter(Boolean);
}

// ── category rules ──────────────────────────────────────────────────────────

const FUNDING_VERB = /\b(partners? with|invests? in|invested in|makes?|made|acquires?|acquired|backs?|backed|takes?|sells?|sold|gets?|raises?|raised|raising|secures?|secured|closes?|closed|lands?|landed|announces?|announced|completes?|completed|receives?|received)\b/i;
const ROUND = /\b(pre[- ]seed|seed|series\s+[a-h]|growth (?:capital|equity|round|investment)|(?:growth )?equity investment|minority investment|majority investment|(?:majority|minority|controlling) (?:stake|interest)|recapitali[sz]ation|(?:strategic )?growth investment|venture (?:round|debt)|debt financing|credit facility|private equity investment|strategic investment|(?:state|federal|economic development|expansion) grant|grant)\b(?:\s+(?:round|funding|extension))?/i;
const AMOUNT = /(?:\$|€|£|usd\s?|eur\s?)\s?(\d+(?:\.\d+)?)\s?(million|mn|m|billion|bn|b)\b/i;
// The amount WITH its currency, as stated. A non-USD amount is never converted.
const AMOUNT_CCY = /(\$|US\$|USD\s?|€|EUR\s?|£|GBP\s?|C\$|CAD\s?)\s?(\d+(?:\.\d+)?)\s?(million|mn|m|billion|bn|b)\b/i;
const UNDISCLOSED = /\b(undisclosed|did not disclose|(?:terms|amount) (?:were |was )?not disclosed)\b/i;
function currencyOf(sym: string): string {
  const s = sym.trim().toUpperCase();
  return s === "$" || s.startsWith("US") ? "USD" : s === "€" || s.startsWith("EUR") ? "EUR" : s === "£" || s.startsWith("GBP") ? "GBP" : s.startsWith("C") ? "CAD" : s;
}

const HIRING_WORDS = /\b(is hiring|are hiring|hiring spree|hires (?:about |over |more than )?\d{2,5}|plans? to hire|will hire|to hire|job openings|open roles|new jobs|recruiting|hiring|(?:adds?|adding|creates?|creating|brings?|hires?) (?:about |nearly |up to |at least |more than |over |approximately |an additional |another )?\d[\d,]*(?:\+|[- ]plus)?\s+(?:[a-z-]+ ){0,3}(?:jobs|workers|employees|positions|people))\b/i;
/** Up to three describing words may stand between the number and the noun ("100 local workers", "100-plus jobs"). */
const HIRING_SCALE = /(?<![\d$.,])(\d{1,3},\d{3}|\d{2,5})(?:\+|[- ]plus)?\s+(?:(?:new|additional|more|full-time|local|skilled|production|manufacturing|assembly|open|job|hourly|entry-level|of its)\s+){0,3}(?:jobs|roles|positions|openings|employees|people|engineers|hires|workers|technicians|welders|machinists|drivers|electricians)\b|\bhire\s+(?:about |up to |at least |more than |over |nearly |an additional |another )?(\d{2,5})\b/i;
const HIRING_STRUCTURE = /\b(new (?:team|department|office|hub|headquarters|plant|facility)|first (?:sales|engineering|marketing) hire|head of [a-z]+|build(?:ing)? out (?:its|a|their) [a-z]+ team)\b/i;
const ROLE_FAMILIES: Array<[string, RegExp]> = [
  ["sales", /\b(sales|account executives?|sdrs?|bdrs?|revenue)\b/i],
  ["engineering", /\b(engineer(?:s|ing)?|developers?|software)\b/i],
  ["manufacturing", /\b(manufacturing|production|assembly|plant workers?|technicians?)\b/i],
  ["operations", /\b(operations|logistics|warehouse|supply chain)\b/i],
  ["marketing", /\b(marketing|growth)\b/i],
  ["customer", /\b(customer success|support|service)\b/i],
];

const EXPANSION_VERB = /\b(announc(?:es|ed|ing)? (?:a |an |its )?(?:new|planned)|opens?|opened|opening|will open|to open|plans to open|(?:to|will|plans to) build|builds? (?:a |its )?new|building (?:a |its )?new|construct(?:s|ing)? (?:a |its )?new|plans? (?:for )?(?:a |an |its )?new|adds? (?:a |an |its )?new|(?:to|will) add (?:a |an |its )?(?:new|second|third|fourth|fifth)|unveils? plans|breaks? ground|broke ground|expands?|expanded|expanding|expansion|invests?|investing|relocat(?:es|ing)|brings?|adding|groundbreaking|to expand|(?:official|grand) opening)\b/i;
const FACILITY = /\b(manufacturing (?:plants?|facility|facilities|operations?|footprint|space|building)|production (?:operations?|space)|(?:new|second|third|larger|additional|expanded) building|production (?:plants?|facility|facilities|lines?)|factory|factories|plants?|facility|facilities|offices?|headquarters|hq|warehouses?|distribution (?:center|centre|hub)|fulfil?lment (?:center|centre)|campus|site|hub|r&d (?:center|centre)|store)\b/i;
/** FACILITY plus a plan's own site words (escaped, whole words, optional plural). */
export function siteRegex(terms: readonly string[] | undefined): RegExp {
  const t = (terms ?? []).map((x) => String(x).trim().toLowerCase()).filter((x) => /^[a-z][a-z &-]{1,30}$/.test(x))
    .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return t.length ? new RegExp(`${FACILITY.source}|\\b(?:${t.join("|")})s?\\b`, "i") : FACILITY;
}
const PLACE = /\b(?:in|into)\s+(?:the\s+)?((?:[A-Z][a-zA-Z.'-]+)(?:[ ,]+(?:[A-Z][a-zA-Z.'-]+)){0,3})/;
// Not a confirmed event: a company considering, exploring or rumoured to expand.
const SPECULATION = /\b(considering|consider(?:s|ed)? (?:opening|building)|exploring|explores|may (?:open|build|expand)|might|could (?:open|build|expand)|rumou?red|reportedly|in talks|weighing|eyeing|seeking (?:tax )?incentives|potential(?:ly)? (?:new|open))\b/i;
const MARKET_ENTRY = /\b(enters?|entered|entering|expands? into|expanded into|expanding into|launch(?:es|ed)? operations in|begins? (?:operations|serving) in)\b/i;
/** V2.2: "begins manufacturing in Zeeland" / "to start production in Texas" — a production start is a plant event. */
const PRODUCTION_START = /\b(begins?|beginning|began|starts?|starting|started|will (?:begin|start)|to (?:begin|start)|launch(?:es|ed)?|commenc(?:es|ed|ing)) (?:local |its |u\.?s\.? )?(manufacturing|production|assembly)\b/i;
const ACQUIRES = /\b(acquires?|acquired|completes? (?:the )?acquisition of|completed (?:the )?acquisition of)\b/i;
const CAPACITY = /\b(adds?|added|adding|expands?|expanded|doubles?|doubled|increases?|increased)\b[^.]{0,40}\b(capacity|production lines?|square feet|sq\.? ft)\b/i;
/** "Westerman Inc. to create 135 jobs in Hebron": how small manufacturers' projects are usually headlined. */
const JOBS_ANNOUNCED = /\b(?:to|will|plans to) (?:create|add|bring) (?:about |nearly |up to |at least |more than |over |approximately )?\d[\d,]*\s+(?:new |additional |more |full-time )*(?:manufacturing |production )?jobs\b/i;
/** "completes Utah expansion", "plans $12 million expansion": the project named only by the noun. Counts with a stated place. */
const EXPANSION_PROJECT = /\b(?:plans?|announc(?:es|ed|ing)|completes?|completed|begins?|starts?|unveils?)\b[^.;]{0,50}\bexpansion\b/i;
/** The size of a project, as stated: money, floor space, jobs. */
const PROJECT_SIZE = /(?:\$|€|£)\s?\d[\d.,]*\s?(?:million|billion|mn|bn|m|b)?\b|\b\d[\d,.]*[- ](?:square[- ]f(?:ee|oo)t|sq\.? ?ft|acres?)\b|\b\d[\d,]*(?:\+|[- ]plus)?\s+(?:new |additional |more |full-time )*jobs\b/i;
const STAGE_COMPLETED = /\b(opened|officially opens?|grand opening|ribbon[- ]cutting|began operations|begins operations|now (?:open|operational)|completed construction|has opened|cut the ribbon)\b/i;
const STAGE_BUILDING = /\b(breaks? ground|broke ground|groundbreaking|under construction|construction (?:began|begins|is underway))\b/i;

/**
 * The first "in <Place>" that names a place. A title-case headline ("…Invest $2.2 Billion in New
 * Manufacturing Site in Ohio") also capitalises the facility phrase: a capture containing a facility
 * or money word is not a place, so the next one ("Ohio") is taken (historical Bayer duplicate).
 */
const NOT_A_PLACE_WORD = /^(january|february|march|april|may|june|july|august|september|october|november|december|next|generation|therapy|manufacturing|production|site|sites|plant|plants|facility|facilities|factory|factories|warehouse|distribution|logistics|center|centre|campus|hub|headquarters|hq|office|operations|investment|expansion|billion|million|jobs|footprint)$/i;
const PLACE_ALL = new RegExp(PLACE.source, "g");
function placeIn(text: string): string | null {
  for (const m of text.matchAll(PLACE_ALL)) {
    const cand = m[1].replace(/[,.]+$/, "");
    if (!cand.split(/[ ,]+/).some((w) => NOT_A_PLACE_WORD.test(w))) return cand;
  }
  return null;
}

const STATE_NAMES = "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming";
const STATE_AFTER = new RegExp(String.raw`\b(${STATE_NAMES})\b`);
/** Newspaper datelines inside a sentence: "adding a Fort Scott, Kan., injection molding plant". */
const AP_STATE: Record<string, string> = { Ala: "Alabama", Ariz: "Arizona", Ark: "Arkansas", Calif: "California", Colo: "Colorado", Conn: "Connecticut", Fla: "Florida", Ga: "Georgia", Ill: "Illinois", Ind: "Indiana",
  Kan: "Kansas", Ky: "Kentucky", Md: "Maryland", Mass: "Massachusetts", Mich: "Michigan", Minn: "Minnesota", Miss: "Mississippi", Mo: "Missouri", Neb: "Nebraska", Nev: "Nevada", "N.C": "North Carolina",
  "N.J": "New Jersey", "N.Y": "New York", Okla: "Oklahoma", Ore: "Oregon", Pa: "Pennsylvania", "S.C": "South Carolina", Tenn: "Tennessee", Va: "Virginia", Wash: "Washington", Wis: "Wisconsin" };
const DATELINE = new RegExp(String.raw`\b([A-Z][a-z]+(?: [A-Z][a-z]+){0,2}), (${Object.keys(AP_STATE).map((k) => k.replace(".", "\\.")).join("|")})\.`);
const datelineIn = (s: string) => { const m = s.match(DATELINE); return m ? `${m[1]}, ${AP_STATE[m[2]]}` : null; };
/** The state a headline uses as an adjective ("Opens New Ohio Manufacturing Facility"), read only AFTER the event verb so a state in the company's own name is never its location. */
function stateAfterVerb(s: string): string | null {
  const at = [s.search(EXPANSION_VERB), s.search(SUBJECT_VERB_RE)].filter((i) => i >= 0);
  if (!at.length) return null;
  const rest = s.slice(Math.min(...at));
  return rest.match(STATE_AFTER)?.[1] ?? rest.match(/\bto the ((?:Upper )?Midwest|Northeast|Southeast|Southwest|Pacific Northwest)\b/)?.[1] ?? (/\bnew U\.?S\.? /i.test(rest) ? "United States" : null);
}

function facilityClass(text: string): string {
  const t = text.toLowerCase();
  // A logistics site CONVERTED into manufacturing is a plant (historical Framery: "logistics center
  // converted into full-scale manufacturing operations" was stored as a distribution center).
  if (/\b(convert\w*|transform\w*|repurpos\w*)\b[^.]{0,60}\b(manufactur\w*|production|factory|plant)\b/.test(t)) return "plant";
  if (/\b(warehouse|distribution (?:center|centre|hub)|fulfil?lment (?:center|centre)|logistics (?:hub|center|centre))\b/.test(t)) return "distribution_center";
  if (/\b(manufacturing (?:plant|facility)|production (?:plant|facility|line)|factory|plant)\b/.test(t)) return "plant";
  // V2.2: "a new manufacturing site / production campus / facility to build X" is a plant. The same
  // project described as a "site" in one headline and a "plant" in another must be one event.
  if (/\b(manufactur\w*|production|assembly|fabrication)\b[^.]{0,40}\b(site|campus|facility|hub|center|centre)\b|\b(site|campus|facility)\b[^.]{0,40}\b(manufactur\w*|production|assembly)\b/.test(t)) return "plant";
  if (/\b(headquarters|hq|office|campus)\b/.test(t)) return "office";
  if (/\br&d (?:center|centre)\b/.test(t)) return "r_and_d";
  if (/\bstore\b/.test(t)) return "store";
  return "site";
}
// ── WHAT THE SITE IS USED FOR (2026-12-12) ──────────────────────────────────────────────────────
// `facility` (above) is the site's CLASS and is part of the event's identity (instance keys,
// canonical merging): it is never changed here. `facility_use` is a separate judgement used only for
// scope: is manufacturing at this site actually stated?
//   manufacturing    production activity stated, no warehouse/distribution use
//   distribution     warehouse / distribution / fulfilment use, no production activity stated
//   mixed_confirmed  both stated: production activity is explicitly supported at the site
//   unresolved       neither is established (or "mixed-use" with no production activity stated)
// The word "manufacturing" alone ("a manufacturing company opens a warehouse") is NOT production
// activity: it must be an activity or a production asset at the site.
const PRODUCTION_ACTIVITY = /\b(?:manufacturing (?:operations?|capacity|lines?|plant|facility|floor|space|cell)|production (?:lines?|capacity|operations?|plant|facility|floor|space|of)|assembly (?:lines?|operations?|plant)|factory|factories|will (?:also )?(?:manufacture|produce|assemble|fabricate)|to (?:manufacture|produce|assemble|fabricate)|(?:manufactures|produces|assembles|fabricates) (?:its|the|our|their)?\s*\w+ (?:there|on[- ]site|at the (?:site|facility|plant))|convert\w*[^.]{0,60}\b(?:manufacturing|production))\b/i;
const DISTRIBUTION_USE = /\b(?:warehous\w*|distribution (?:center|centre|hub|space|operations?|facility)|fulfil?l?ment (?:center|centre|operations?)|logistics (?:hub|center|centre|operations?)|cross[- ]dock\w*)\b/i;
const MIXED_USE = /\bmixed[\s-]?use\b/i;
export type FacilityUse = "manufacturing" | "distribution" | "mixed_confirmed" | "unresolved";
export function facilityUse(texts: readonly string[], facility: string): FacilityUse {
  const t = texts.join(" ");
  const prod = PRODUCTION_ACTIVITY.test(t) || facility === "plant";
  const dist = DISTRIBUTION_USE.test(t);
  if (prod && (dist || MIXED_USE.test(t))) {
    // A plant classed only by the word "manufacturing" next to a warehouse is not confirmed production.
    return PRODUCTION_ACTIVITY.test(t) ? "mixed_confirmed" : "unresolved";
  }
  if (prod) return "manufacturing";
  if (MIXED_USE.test(t)) return "unresolved";
  if (dist) return "distribution";
  return "unresolved";
}

function stageOf(text: string): "completed" | "under_construction" | "announced" {
  if (STAGE_COMPLETED.test(text)) return "completed";
  if (STAGE_BUILDING.test(text)) return "under_construction";
  return "announced";
}

// Leadership: a CONFIRMED appointment or departure of an executive — never an open role.
const APPOINT = /\b(appoints?|appointed|names?|named|hires?|hired|promotes?|promoted|elects?|elected|welcomes?|announces? (?:the )?appointments? of|announces? (?:[A-Z][\w.'-]+ ){2,4}(?:as |to |is )?(?:its |the )?(?:new |next )?(?=(?:president|ceo|coo|cfo|chief|vice president|general manager)\b)|joins? (?:[A-Z][\w.'-]+ )*as|has joined as|taps|tapped)\b/i;
const DEPART = /\b(steps? down|stepped down|resigns?|resigned|retires?|retired|departs?|departed|leaves? (?:the company|its role))\b/i;
const EXEC_ROLE = /\b(chief [a-z]+ (?:[a-z]+ )?officer|chief executive|ceo|coo|cfo|cto|cro|cmo|cio|ciso|president|(?:senior )?vice president(?: of)? [a-z]+(?: [a-z]+)?|svp(?: of)? [a-z]+|vp(?: of)? [a-z]+(?: [a-z]+)?|head of [a-z]+(?: [a-z]+)?|general manager|managing director|plant manager|director of operations)\b/i;
const VACANCY = /\b(is hiring|are hiring|seeking|searching for|search for (?:a|its) (?:new|next)|job opening|apply now|we'?re looking for|recruiting (?:a|an|for))\b/i;
const REVENUE_ROLE = /\b(sales|revenue|commercial|cro|business development|go-to-market)\b/i;

// Technology adoption: EXPLICIT adoption language + a named system. A skill asked for in a job ad
// ("experience with SAP") is never an adoption.
const ADOPT = /\b(selects?|selected|deploys?|deployed|implements?|implemented|implementing|goes live (?:with|on)|went live (?:with|on)|migrat(?:es|ed|ing) to|adopts?|adopted|rolls? out|rolled out|chooses|chose|standardi[sz]es on|completes? (?:its )?(?:migration|implementation)|partners? with|switch(?:es|ed|ing) to|upgrad(?:es|ed|ing) to|turn(?:s|ed) to|moderni[sz](?:es|ed|ing)|streamlin(?:es|ed|ing)|(?:takes?|transforms?|grows?|scales?|improves?|unif(?:y|ies|ied)|automates?|gains?|replac(?:es|ed))\b[^.]{0,60}\bwith)\b/i;
const TECH = /\b(ERP|CRM|MES|WMS|TMS|PLM|SAP(?: S\/4HANA)?|Oracle(?: NetSuite)?|NetSuite|Salesforce|HubSpot|Microsoft Dynamics(?: 365)?|Dynamics 365|Epicor|Infor|Plex|Odoo|Acumatica|Manhattan Associates|Blue Yonder|warehouse automation|robotic(?:s| automation)|automated (?:storage|picking)|AI platform|digital (?:twin|transformation)|IoT platform|cloud (?:platform|migration))\b/;
const SKILL_CONTEXT = /\b(experience (?:with|in)|proficien(?:t|cy) (?:in|with)|knowledge of|familiarity with|skills?:|requirements?:|qualifications?:|years of)\b/i;

const LAUNCH_VERB = /\b((?:expands?|expanded|adds?|added|grows?)(?=[^.]{0,80}\b(?:line-?ups?|product (?:line|range|portfolio|family|offering)s?|(?:new )?product lines?)\b)|launch(?:es|ed|ing)?|unveil(?:s|ed|ing)?|introduc(?:es|ed|ing)|debut(?:s|ed)?|rolls? out|rolled out|releas(?:es|ed)|announc(?:es|ed) (?:the )?(?:launch|release|availability|general availability)|now available|generally available)\b/i;
const GENERIC_PAGE = /^(products?|our products|solutions|features|pricing|platform|about us|home)\b/i;


/**
 * The company's own site? For a named subject, its domain. For a market-wide
 * hit the domain is not known up front, so the registrable label must spell the
 * company's name (brightforge.example for "Brightforge Robotics"); otherwise a
 * press release on the company's own site would count as independent press.
 */
function sourceType(domain: string, subject: WatchSubject, companyName: string): Observation["source_type"] {
  if (subject.domain && (domain === subject.domain || domain.endsWith(`.${subject.domain}`))) return "company_site";
  if (!subject.domain && addressSpells(domain, companyName)) return "company_site";
  if (JOB_BOARDS.some((j) => domain === j || domain.endsWith(`.${j}`))) return "job_board";
  // A wire service carries the company's OWN release: official, never independent press.
  if (isWireService(domain)) return "press_release";
  return "news";
}
/** Does the address spell the company's name? Then a page there is that company's own word, never independent press. */
export function addressSpells(domain: string, companyName: string): boolean {
  const label = domain.split(".").slice(-2, -1)[0] ?? "";
  const compact = companyName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const firstWord = companyName.toLowerCase().split(/\s+/)[0].replace(/[^a-z0-9]/g, "");
  if (label.length >= 4 && (label === compact || label === firstWord || compact.startsWith(label))) return true;
  // Initials ("Johnson & Johnson" → jnj.com, "&"/"and" read as "n"): historical audit 2026-12-09
  // stored jnj.com's own press release as one INDEPENDENT news source.
  const words = companyName.toLowerCase().split(/\s+/).filter(Boolean);
  const initials = words.map((w) => (w === "&" || w === "and" ? "n" : w.replace(/[^a-z0-9]/g, "")[0] ?? "")).join("");
  return words.length >= 2 && label.length >= 3 && label === initials;
}

function mentionsSubject(text: string, subject: WatchSubject): boolean {
  const t = text.toLowerCase();
  if (subject.domain && t.includes(subject.domain)) return true;
  const n = subject.name.trim().toLowerCase();
  return n.length > 1 && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(t);
}

// ── WHO A MARKET-WIDE HIT IS ABOUT (real Firecrawl scan, Northwind, 2026-12-03) ─────────────────
// The first real scan returned results and kept nothing: news headlines are Title Case ("Acme Foods
// Opens New Plant in Ohio") and the old pattern required a lower-case verb right after the name, so
// EVERY Title Case headline was `no_company` — as were "X to invest …", "X Corp. Breaks Ground …" and
// wire snippets that start with a dateline ("FORT WAYNE, Ind. — Midwest Fasteners said …").
// Still deterministic and conservative: the company is the run of capitalised words directly before
// an event verb (any case), cut at connectors, and rejected when it is a generic noun ("Top 10
// Manufacturing Companies", "Governor", "Report"). No name is invented: no verb, no company.
const SUBJECT_VERBS = [
  "to break ground", "will break ground", "to create", "will create", "to add", "will add", "is adding",
  "to open", "opens", "opened", "is opening", "will open", "plans to open", "to build", "will build", "is hiring", "are hiring",
  "hiring", "is searching for", "is seeking", "seeks", "breaks ground", "broke ground", "raises", "raised", "secures", "secured",
  "receives", "received", "closes", "lands", "launches", "unveils", "introduces", "expands", "expanded", "is expanding", "to expand",
  "will expand", "plans", "announces", "announced", "invests", "to invest", "will invest", "is investing", "enters", "acquires",
  "acquired", "adds", "completes", "completed", "appoints", "appointed", "names", "named", "hires", "hired", "promotes", "promoted",
  "welcomes", "continues to", "is investing in", "selects", "selected", "deploys", "deployed", "implements", "goes live", "migrates", "adopts", "partners with", "said", "says",
  // 2026-12-26: verbs trade headlines use for the same events ("Acme Grows in Ohio", "Acme to host hiring event").
  "grows", "is growing", "adding", "brings", "to bring", "will bring", "continues", "elects", "elected", "taps", "tapped", "begins", "starts", "celebrates",
  "doubles", "to double", "debuts", "releases", "rolls out", "to hire", "will hire", "looks to hire", "looking to hire", "to host", "relocates", "to relocate", "is relocating",
  "chooses", "chose", "takes", "modernizes", "modernized", "upgrades", "streamlines", "gets", "gains", "to boost", "holds", "hosts", "kicks off", "switches to", "moves to", "standardizes on",
];
const SUBJECT_VERB_RE = new RegExp(String.raw`\b(?:${SUBJECT_VERBS.map((v) => v.replace(/ /g, String.raw`\s+`)).join("|")})\b`, "gi");
const PASSIVE_APPOINTMENT = /\b(?:named|appointed|elected|promoted to|joins as)\s+(?:as\s+)?(?:the\s+|its\s+)?(?:new\s+|next\s+|interim\s+)?(?:president|ceo|coo|cfo|cto|chief\s+\w+|vice president|vp|general manager|managing director)\b/i;
const CONNECTOR = /^(?:as|and|with|for|in|at|of|to|the|after|while|from|by|on|amid|why|how|when|where|what|says?|report|exclusive|breaking|update|watch|video|photos?)$/i;
const NAME_TOKEN = /^(?:\p{Lu}[\p{L}0-9&'’.-]*|&|[A-Z0-9]{2,})$/u;
/** A run right after one of these is an infinitive or a place, never the subject: "to Boost Output, Will Add", "in Machesney Park, hires". */
const NOT_SUBJECT_AFTER = /^(?:to|in|near)$/;
const GENERIC_NAME = /^(?:the|a|an|new|top|report|breaking|update|exclusive|governor|gov\.?|mayor|state|county|city|officials?|company|companies|manufacturers?|manufacturing|firms?|businesses|startups?|investors?|industry|sector|us|u\.s\.|america|american|local|regional|national|global|ceo|president|it|this|that|these|they|we)$/i;
const LEGAL_SUFFIX = /\s+(?:Inc|Ltd|LLC|L\.L\.C|Corp|Corporation|Co|Company|GmbH|AB|AS|plc|LP|LLP|Holdings)\.?$/i;
/** Strip a wire dateline ("FORT WAYNE, Ind. — ", "CHICAGO, Dec. 2, 2026 /PRNewswire/ -- ") and "X-based " prefixes. */
function stripLead(text: string): string {
  return text.trim()
    .replace(/^[A-Z][A-Z .'-]{2,40}(?:,\s*[A-Za-z. ]{2,30})?(?:,\s*[A-Z][a-z]{2,8}\.?\s+\d{1,2}(?:,\s*\d{4})?)?\s*(?:\/[^/]{2,40}\/)?\s*(?:—|–|--|-)\s*/, "")
    .replace(/^(?:\(?(?:[A-Z][a-z]+|[A-Z]{2})\)?\s*[:|]\s*)/, "");
}
/** "US Farathane", "American Baler": a country word is part of a name when what follows is itself a proper name, not a category. */
const COUNTRY_LED = (w: string[]) => w.length >= 2 && w.length <= 4 && /^(?:us|u\.s\.|american|national)$/i.test(w[0]) &&
  w.slice(1).every((x) => !GENERIC_NAME.test(x) && assessCandidateName(x, { text: `${x} ${x}`, sourceDomain: null }).status === "candidate" && !/(?:ers|ors|ies|jobs|economy|market|plants?|factory|workers?|officials?|made|house|senate|steelmaker|\w+makers?)$/i.test(x));
function nameBefore(text: string, at: number): string | null {
  const tokens = text.slice(0, at).trim().split(/\s+/).filter(Boolean);
  // "Lakeshore Packaging today announced", "Acme has officially opened": skip the adverbs/auxiliaries.
  while (tokens.length && /^(?:today|yesterday|recently|officially|formally|also|has|have|had|is|are|will|now|on|monday|tuesday|wednesday|thursday|friday)$/i.test(tokens[tokens.length - 1])) tokens.pop();
  const run: string[] = [];
  for (let k = tokens.length - 1; k >= 0 && run.length < 6; k--) {
    const t = tokens[k].replace(/[,:;"“”]+$/g, "").replace(/^["“[(*_#]+/, "");
    if (/^\([^()]*\)[,:;]?$/.test(tokens[k])) continue; // "NGK Spark Plugs (U.S.A.) names …"
    if (NOT_SUBJECT_AFTER.test(t) && run.length) return null;
    if (!t || CONNECTOR.test(t) || !NAME_TOKEN.test(t)) break;
    run.unshift(t);
    if (/[,:;]$/.test(tokens[k - 1] ?? "")) break;
  }
  // A brand written in lower case at the start of the headline ("stow Group opens …") is part of the name.
  if (run.length === 1 && /^(?:Group|Industries|Technologies|Systems|Holdings)$/.test(run[0]) && tokens.length === 2 && /^[a-z][a-z0-9-]{2,}$/.test(tokens[0]) && !CONNECTOR.test(tokens[0])) run.unshift(tokens[0]);
  let name = run.join(" ").replace(/^[A-Z][a-z]+-based\s+/, "").replace(/['’]s$/, "").trim();
  // "Pittsburgh's Jennmar" or "Dave's Machining": a possessive before ONE word is a home town or a brand, and
  // the headline alone cannot say which. Left unresolved for the source page, never guessed.
  if (/^\p{Lu}[\p{L}.-]+['’]s\s+\S+$/u.test(name)) return null;
  name = name.replace(LEGAL_SUFFIX, "").trim();
  // Only a legal form is left ("GmbH + Co. KG" cut at the plus sign): not a name.
  if (/^(?:(?:Inc|Ltd|LLC|Corp|Co|GmbH|KG|AG|AB|SA|SE|plc|LP|LLP)\.?\s*)+$/.test(name)) return null;
  const words = name.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 5) return null;
  if (words.every((w) => GENERIC_NAME.test(w)) || GENERIC_NAME.test(words[0]) && !COUNTRY_LED(words) || /^\d/.test(name)) return null;
  // A description, not a name: "Family-Owned Plastics Maker", "Ohio Auto Parts Supplier".
  if (/^(?:maker|manufacturer|supplier|producer|distributor|firm|startup|business|operator|provider|giant)s?$/i.test(words[words.length - 1])) return null;
  return name;
}
/** The company a market-wide hit is about: the capitalised subject of an event verb in the headline or a snippet sentence. */
export function companyFromHeadline(title: string): string | null {
  const text = stripLead(String(title ?? "").replace(/\s+/g, " "));
  // "Jane Doe named CEO of Acme Plastics": the person is the grammatical subject, the company follows "of".
  const passive = text.match(PASSIVE_APPOINTMENT);
  if (passive) {
    const after = text.slice((passive.index ?? 0) + passive[0].length).match(/^[^.;]{0,60}?\b(?:of|at)\s+((?:\p{Lu}[\p{L}0-9&'’.-]*|&)(?:\s+(?:\p{Lu}[\p{L}0-9&'’.-]*|&)){0,4})/u)?.[1] ?? null;
    return after ? nameBefore(after, after.length) : null;
  }
  for (const m of text.matchAll(SUBJECT_VERB_RE)) {
    if (!m.index) continue;
    const name = nameBefore(text, m.index);
    if (name) return name;
  }
  return null;
}
/** The company from a snippet: each sentence in turn (a dateline or lead-in sentence may come first). */
function companyFromText(text: string): string | null {
  const flat = String(text ?? "").replace(/\s+/g, " ");
  // The lead first, whole: a dateline ("CHICAGO, Dec. 2, 2026 /PRNewswire/ --") contains periods a sentence split would cut on.
  const lead = companyFromHeadline(flat.slice(0, 300));
  if (lead) return lead;
  for (const s of flat.split(SENTENCE_END).slice(0, 4)) {
    const c = companyFromHeadline(s);
    if (c) return c;
  }
  return null;
}

export interface Extraction {
  observations: Observation[];
  dropped: Array<{ reason: DropReason; url: string | null; category: LisaCategory }>;
}

/** Extract the claims of `category` from one hit for one watched subject. */
export function extract(hit: SearchHit, subject: WatchSubject, category: LisaCategory): Extraction {
  const out: Extraction = { observations: [], dropped: [] };
  const url = typeof hit?.url === "string" ? hit.url.trim() : "";
  const drop = (reason: DropReason) => { out.dropped.push({ reason, url: url || null, category }); return out; };
  if (!hit || typeof hit !== "object") return drop("invalid_hit");
  const domain = domainOf(url);
  if (!url || !domain) return drop("missing_source");
  // D1: a redirect (google.com/goto …) is not the original source; providers unwrap the ones they can.
  if (isRedirectUrl(url)) return drop("redirect_not_original");
  const title = String(hit.title ?? "").trim();
  const description = withoutCitations(String(hit.description ?? ""));
  const body = withoutCitations(String(hit.markdown ?? "").slice(0, 4000));
  const text = `${title}. ${description}. ${body}`;
  if (!title && !description && !body) return drop("invalid_hit");

  // Who is it about?
  let company_name: string;
  let company_domain: string | null = null;
  let identity: Observation["identity"] = { status: "candidate", role_hint: "company", reason: null };
  if (subject.kind === "market") {
    // V2.2: a malformed or missing headline name does NOT reject the hit. It is kept as an UNRESOLVED
    // candidate for bounded source reading; it can never become a canonical company on its own.
    const c = companyFromHeadline(title) ?? companyFromText(description);
    identity = assessCandidateName(c, { text: `${title}. ${description}`, sourceDomain: domain });
    company_name = c ?? "";
  } else {
    if (!mentionsSubject(text, subject)) return drop("no_company");
    company_name = subject.name;
    company_domain = subject.domain;
  }

  const sents = sentences(text);
  const find = (re: RegExp) => sents.find((s) => re.test(s)) ?? null;
  const provDate = (typeof hit.published_at === "string" && /^\d{4}-\d{2}-\d{2}/.test(hit.published_at)) ? hit.published_at.slice(0, 10) : null;
  // An approximate provider date ("3 months ago") yields to a date stated in the text itself.
  const textDate = dateInText(text);
  const event_date = hit.published_precision === "approximate" ? (textDate ?? provDate) : (provDate ?? textDate);
  // V2.2: how exact the date is. A relative provider date ("3 months ago") is approximate and can
  // neither prove a window nor make an event stale on its own.
  const date_precision: Observation["date_precision"] = !event_date ? null
    : event_date === provDate && hit.published_precision !== "approximate" ? "day"
    : event_date === textDate ? (datesIn(text).find((d) => d.iso === textDate && d.precision !== "year")?.precision ?? "day")
    : "approximate";
  const negationSentence = find(NEGATION_RE);
  const negation = negationSentence ? (negationSentence.match(NEGATION_RE)?.[0] ?? null) : null;
  const base = {
    category, company_name, company_domain, source_url: url, source_domain: domain,
    source_type: sourceType(domain, subject, company_name), event_date, negation, identity, date_precision,
  };

  if (category === "funding") {
    const s = sents.find((x) => FUNDING_VERB.test(x) && (ROUND.test(x) || AMOUNT.test(x))) ?? null;
    if (!s) return drop("not_an_event");
    const round = s.match(ROUND)?.[1]?.toLowerCase().replace(/\s+/g, "-").replace("pre-seed", "pre-seed") ?? null;
    // The amount as stated, in its own currency. `amount_usd_m` only when the source says USD —
    // a euro amount is never relabelled as dollars; an undisclosed amount stays null.
    const amt = s.match(AMOUNT_CCY);
    const currency = amt ? currencyOf(amt[1]) : null;
    const amount_m = amt ? Number(amt[2]) * (/^b/i.test(amt[3]) ? 1000 : 1) : null;
    const amount_usd_m = currency === "USD" ? amount_m : null;
    const amount_disclosed = amt ? true : UNDISCLOSED.test(s) || UNDISCLOSED.test(text) ? false : null;
    out.observations.push({ ...base, title: title || s.slice(0, 140), description: description || s,
      attributes: { round, amount_usd_m, amount_m, currency, amount_disclosed: amount_disclosed === null ? null : String(amount_disclosed) },
      excerpt: s.slice(0, 400) });
    return out;
  }

  if (category === "hiring") {
    const s = find(HIRING_WORDS);
    if (!s) return drop("not_an_event");
    const scale = (s.match(HIRING_SCALE) ?? text.match(HIRING_SCALE));
    const count = scale ? Number((scale[1] ?? scale[2]).replace(/,/g, "")) : null;
    const structure = s.match(HIRING_STRUCTURE)?.[0] ?? text.match(HIRING_STRUCTURE)?.[0] ?? null;
    // ONE job ad is not a business development: need scale (≥ 10 roles) or a structural change.
    if (!(count !== null && count >= 10) && !structure) return drop("below_significance");
    const role_family = ROLE_FAMILIES.find(([, re]) => re.test(s))?.[0] ?? "general";
    const place = s.match(PLACE)?.[1] ?? null;
    out.observations.push({ ...base, title: title || s.slice(0, 140), description: description || s,
      attributes: { role_family, count, structure: structure?.toLowerCase() ?? null, location: place }, excerpt: s.slice(0, 400) });
    return out;
  }

  if (category === "expansion") {
    // Facility opening / building / capacity, market entry, or an acquisition of a facility.
    // lisa-research-1: the plan's own place-of-business words (from its Company Brain: "clinic",
    // "branch", "restaurant") count as a site for THIS plan; the base vocabulary is unchanged.
    const SITE = siteRegex(subject.site_terms);
    const facilitySent = sents.find((x) => (EXPANSION_VERB.test(x) || ACQUIRES.test(x) || CAPACITY.test(x)) && SITE.test(x)) ?? null;
    const startSent = facilitySent ? null : (sents.find((x) => PRODUCTION_START.test(x) && PLACE.test(x)) ?? null);
    const entrySent = facilitySent || startSent ? null : (sents.find((x) => MARKET_ENTRY.test(x) && PLACE.test(x)) ?? null);
    const jobsSent = facilitySent || startSent || entrySent ? null : (sents.find((x) => JOBS_ANNOUNCED.test(x)) ?? null);
    const projectSent = facilitySent || startSent || entrySent || jobsSent ? null : (sents.find((x) => EXPANSION_PROJECT.test(x) && (placeIn(x) || datelineIn(x) || stateAfterVerb(x) || PROJECT_SIZE.test(x))) ?? null);
    const s = facilitySent ?? startSent ?? entrySent ?? jobsSent ?? projectSent;
    if (!s) return drop("not_an_event");
    // Speculation is not an event: "considering a plant", "may open", "in talks".
    if (SPECULATION.test(s)) return drop("speculative");
    // Location from the event sentence, else from another sentence of the same hit (headline vs snippet).
    const place = placeIn(s) ?? datelineIn(s) ?? stateAfterVerb(s) ?? sents.map(placeIn).find(Boolean) ?? null;
    // A named company's project with its size stated ("Acme plans $12 million expansion") is an event whose
    // place is UNKNOWN, and is stored as unknown; without a size or a confirmed name, or on a
    // round-up page about many companies, it stays insignificant.
    if (!place && !(PROJECT_SIZE.test(s) && identity?.status === "candidate" && !ROUNDUP.test(title))) return drop("below_significance");
    const kind = jobsSent ? "jobs_announced" : entrySent ? "market_entry" : ACQUIRES.test(s) ? "acquisition_expansion" : CAPACITY.test(s) && !/\b(new|opens?|opening|build)\b/i.test(s) ? "capacity_increase" : "new_facility";
    // The event sentence decides; when it only says "facility"/"site", the hit's other sentences do
    // ("New Facility in Cartersville" + "52,989 square feet of warehouse and distribution space").
    const facility = entrySent ? "market" : startSent ? "plant"
      : [s, ...sents.filter((x) => x !== s)].map(facilityClass).find((c) => c !== "site") ?? "site";
    const inv = s.match(AMOUNT_CCY);
    const invCcy = inv ? currencyOf(inv[1]) : null;
    const invM = inv ? Number(inv[2]) * (/^b/i.test(inv[3]) ? 1000 : 1) : null;
    out.observations.push({ ...base, title: title || s.slice(0, 140), description: description || s,
      attributes: { facility, facility_use: entrySent ? "unresolved" : facilityUse(sents, facility), facility_phrase: entrySent ? "market" : (s.match(FACILITY)?.[1] ?? s.match(SITE)?.[0] ?? "site").toLowerCase(), expansion_kind: kind,
        // Stage from every sentence about the facility: a headline "opens" + body "opened … this week" is completed.
        stage: stageOf(sents.filter((x) => SITE.test(x) || MARKET_ENTRY.test(x)).join(" ")), location: place,
        investment_m: invM, investment_currency: invCcy, investment_usd_m: invCcy === "USD" ? invM : null },
      excerpt: s.slice(0, 400) });
    return out;
  }

  if (category === "leadership_change") {
    const s = sents.find((x) => EXEC_ROLE.test(x) && (APPOINT.test(x) || DEPART.test(x))) ?? null;
    if (!s) {
      // An open executive role is a hiring signal, not a leadership change.
      return drop(sents.some((x) => EXEC_ROLE.test(x) && VACANCY.test(x)) ? "vacancy_not_appointment" : "not_an_event");
    }
    if (VACANCY.test(s) && !/\b(appointed|named|promoted|joined)\b/i.test(s)) return drop("vacancy_not_appointment");
    if (SPECULATION.test(s)) return drop("speculative");
    const role = (s.match(EXEC_ROLE)?.[1] ?? "").toLowerCase();
    const change = DEPART.test(s) && !APPOINT.test(s) ? "departure" : "appointment";
    // No personal contact data is stored: the role and the change; the person's name stays in the
    // quoted excerpt as published.
    out.observations.push({ ...base, title: title || s.slice(0, 140), description: description || s,
      attributes: { role, role_key: slug(role.replace(/^(?:senior )?vice president(?: of)?|^svp(?: of)?/, "vp")), change,
        revenue_role: REVENUE_ROLE.test(role) ? "true" : "false" },
      excerpt: s.slice(0, 400) });
    return out;
  }

  if (category === "technology") {
    if (base.source_type === "job_board" || SKILL_CONTEXT.test(text.slice(0, 1200)) && !sents.some((x) => ADOPT.test(x) && TECH.test(x) && !SKILL_CONTEXT.test(x))) {
      return drop("skill_mention_not_adoption");
    }
    const s = sents.find((x) => ADOPT.test(x) && TECH.test(x) && !SKILL_CONTEXT.test(x)) ?? null;
    if (!s) return drop("not_an_event");
    if (SPECULATION.test(s)) return drop("speculative");
    const technology = s.match(TECH)?.[1] ?? "system";
    const action = (s.match(ADOPT)?.[1] ?? "adopts").toLowerCase();
    out.observations.push({ ...base, title: title || s.slice(0, 140), description: description || s,
      attributes: { technology, action, stage: /\b(went live|goes live|completes?|completed|deployed|implemented)\b/i.test(s) ? "live" : "selected" },
      excerpt: s.slice(0, 400) });
    return out;
  }

  // product_launch
  if (GENERIC_PAGE.test(title)) return drop("generic_page");
  const s = find(LAUNCH_VERB);
  if (!s) return drop(/\b(product|feature|platform)s?\b/i.test(text) ? "generic_page" : "not_an_event");
  const after = s.slice((s.match(LAUNCH_VERB)?.index ?? 0) + (s.match(LAUNCH_VERB)?.[0].length ?? 0));
  const product = after.match(/["“]([^"”]{2,60})["”]/)?.[1]
    ?? after.match(/\b(?:its\s+|the\s+|a\s+|new\s+)*([A-Z][A-Za-z0-9+]*(?:\s+[A-Z0-9][A-Za-z0-9+]*){0,4})/)?.[1]
    ?? null;
  // A described product ("launches new maintenance platform") when no proper name is given.
  const described = product ? null : after.match(/^\s*(?:its\s+|the\s+|a\s+|an\s+)?(?:new\s+)?([a-z][a-z0-9-]*(?:\s+[a-z0-9-]+){0,3}\s+(?:platform|product|app|application|system|software|service|module|suite|tool|line))\b/i)?.[1] ?? null;
  if (!product && !described) return drop("not_an_event");
  out.observations.push({ ...base, title: title || s.slice(0, 140), description: description || s,
    attributes: { product: (product ?? described)!.trim() }, excerpt: s.slice(0, 400) });
  return out;
}


// ── JOB POSTINGS (structured provider records) ───────────────────────────────────────────────
// A posting is evidence that a VACANCY exists — a hiring signal for the roles the Company Brain
// says to watch (jobs_to_watch + hiring triggers), never for its buyer personas (a CEO may be the
// buyer; an Account Executive vacancy is the signal). Closed, out-of-window, undated and duplicate
// postings never become a current event.
/** A posting older than this is not current hiring. One number for every source of postings. */
export const POSTING_WINDOW_DAYS = 30;
export interface JobExtractContext {
  /** Titles whose hiring is a buying signal (jobs_to_watch ∪ hiring triggers). */
  watchTitles: string[];
  now: Date;
  /** A posting older than this is not current hiring. */
  windowDays: number;
}
const wordsOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 1);
/** Does a job title match a watched title (all significant words of the watched title present)? */
export function titleMatches(jobTitle: string, watched: string): boolean {
  const j = new Set(wordsOf(jobTitle));
  const stop = new Set(["of", "and", "the", "for", "senior", "sr", "junior", "jr", "lead"]);
  const w = wordsOf(watched).filter((x) => !stop.has(x));
  return w.length > 0 && w.every((x) => j.has(x) || j.has(x.replace(/s$/, "")) || j.has(`${x}s`));
}
export function extractJobPosting(p: JobPosting, ctx: JobExtractContext, seen: Set<string>):
  { observation: Observation | null; dropped: DropReason | null } {
  const url = normalizeUrl(p.url);
  const company = (p.company ?? "").trim();
  const title = (p.title ?? "").trim();
  if (!url || !company || !title) return { observation: null, dropped: !url ? "missing_source" : "no_company" };
  const id = p.provider_job_id ? `id:${p.provider_job_id}` : url;
  if (seen.has(id)) return { observation: null, dropped: "duplicate_posting" };
  seen.add(id);
  if (p.closed) return { observation: null, dropped: "expired_posting" };
  const posted = p.posted_at && /^\d{4}-\d{2}-\d{2}/.test(p.posted_at) ? p.posted_at.slice(0, 10) : null;
  if (!posted) return { observation: null, dropped: "undated" };
  const age = (ctx.now.getTime() - Date.parse(posted)) / 86_400_000;
  if (!Number.isFinite(age) || age > ctx.windowDays || age < -2) return { observation: null, dropped: "expired_posting" };
  const watched = ctx.watchTitles.find((w) => titleMatches(title, w));
  if (!watched) return { observation: null, dropped: "below_significance" };
  const role_family = ROLE_FAMILIES.find(([, re]) => re.test(title))?.[0] ?? "general";
  const domain = domainOf(p.url) ?? "unknown";
  const desc = (p.description ?? "").replace(/\s+/g, " ").trim();
  return { dropped: null, observation: {
    category: "hiring", company_name: company, company_domain: p.company_domain ?? null,
    title: `${company} is hiring: ${title}`, description: `${company} posted a ${title} role${p.location ? ` in ${p.location}` : ""} on ${posted}.`,
    attributes: { role_family, job_title: title, watched_title: watched, location: p.location ?? null,
      employment_type: p.employment_type ?? null, posted_at: posted, provider_job_id: p.provider_job_id ?? null, source: "job_posting" },
    event_date: posted, source_url: url, source_domain: domain, source_type: "provider_structured",
    excerpt: (desc || `${title} — ${p.location ?? "location not stated"}`).slice(0, 400), negation: null,
  } };
}
