// COMPANY BRAIN · STRATEGIC INTELLIGENCE — the concept layer (2026-12-24, proposal; NOT wired).
//
// Today the Brain is matched LEXICALLY: a goal "links" to a company through a shared word
// (orionRecommendations), LISA counts a goal when any 5-letter word of it appears in an event
// (lisa/relevance.ts), and "Midwest" never matches "Fort Scott, Kansas". This module gives the
// strategic layer concepts instead of words:
//
//   · industries   — the EXISTING family taxonomy (companyIcpFilter.industryFamilies), reused,
//                    never a second vocabulary; read here by whole word, plus the segments it lacks;
//   · places       — a small hierarchy (US states → US regions → United States → North America;
//                    countries → Nordics / DACH / Europe / EU …) so "within" can be decided;
//   · triggers     — event types (the six LISA categories plus declared extensions), recognised
//                    from Brain phrases such as "opening a new plant" or "raised a Series B";
//   · objectives   — what a goal asks the workforce to do (acquire, enter a market, monitor …).
//
// UNKNOWN IS NOT A NEGATIVE. Every relation returns `within | outside | unknown`; "outside" is
// only claimed when both sides are recognised and disjoint. PURE, deterministic, no I/O, no model.

import { INDUSTRY_FAMILIES } from "../companyIcpFilter.ts";

export type Relation = "within" | "outside" | "unknown";

const lc = (s: string | null | undefined) => String(s ?? "").toLowerCase();
const words = (s: string) => lc(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

// ── places ──────────────────────────────────────────────────────────────────────────────────────
// id → parents. A place is "within" a target when the target is the place or one of its ancestors.
const US_STATES: Record<string, string[]> = {
  alabama: ["al"], alaska: ["ak"], arizona: ["az"], arkansas: ["ar"], california: ["ca", "calif"], colorado: ["co", "colo"],
  connecticut: ["ct", "conn"], delaware: ["de", "del"], florida: ["fl", "fla"], georgia: ["ga"], hawaii: ["hi"], idaho: ["id"],
  illinois: ["il", "ill"], indiana: ["in", "ind"], iowa: ["ia"], kansas: ["ks", "kan", "kans"], kentucky: ["ky"], louisiana: ["la"],
  maine: ["me"], maryland: ["md"], massachusetts: ["ma", "mass"], michigan: ["mi", "mich"], minnesota: ["mn", "minn"],
  mississippi: ["ms", "miss"], missouri: ["mo"], montana: ["mt", "mont"], nebraska: ["ne", "neb"], nevada: ["nv", "nev"],
  "new hampshire": ["nh"], "new jersey": ["nj"], "new mexico": ["nm"], "new york": ["ny"], "north carolina": ["nc"],
  "north dakota": ["nd"], ohio: ["oh"], oklahoma: ["ok", "okla"], oregon: ["or", "ore"], pennsylvania: ["pa", "penn"],
  "rhode island": ["ri"], "south carolina": ["sc"], "south dakota": ["sd"], tennessee: ["tn", "tenn"], texas: ["tx", "tex"],
  utah: ["ut"], vermont: ["vt"], virginia: ["va"], washington: ["wa", "wash"], "west virginia": ["wv"], wisconsin: ["wi", "wis"],
  wyoming: ["wy", "wyo"],
};
const US_REGIONS: Record<string, string[]> = {
  midwest: ["illinois", "indiana", "iowa", "kansas", "michigan", "minnesota", "missouri", "nebraska", "north dakota", "ohio", "south dakota", "wisconsin"],
  northeast: ["connecticut", "maine", "massachusetts", "new hampshire", "new jersey", "new york", "pennsylvania", "rhode island", "vermont"],
  south: ["alabama", "arkansas", "delaware", "florida", "georgia", "kentucky", "louisiana", "maryland", "mississippi", "north carolina", "oklahoma", "south carolina", "tennessee", "texas", "virginia", "west virginia"],
  west: ["alaska", "arizona", "california", "colorado", "hawaii", "idaho", "montana", "nevada", "new mexico", "oregon", "utah", "washington", "wyoming"],
  southeast: ["alabama", "florida", "georgia", "mississippi", "north carolina", "south carolina", "tennessee"],
  "pacific northwest": ["oregon", "washington", "idaho"],
  "new england": ["connecticut", "maine", "massachusetts", "new hampshire", "rhode island", "vermont"],
};
const COUNTRY_GROUPS: Record<string, string[]> = {
  nordics: ["norway", "sweden", "denmark", "finland", "iceland"],
  dach: ["germany", "austria", "switzerland"],
  benelux: ["belgium", "netherlands", "luxembourg"],
  uk: ["united kingdom"],
  eu: ["germany", "france", "spain", "italy", "netherlands", "belgium", "luxembourg", "austria", "ireland", "poland", "portugal", "sweden", "denmark", "finland", "czech republic", "greece"],
  europe: ["germany", "france", "spain", "italy", "netherlands", "belgium", "luxembourg", "austria", "switzerland", "ireland", "poland", "portugal", "sweden", "denmark", "finland", "norway", "iceland", "united kingdom", "czech republic", "greece"],
  "north america": ["united states", "canada", "mexico"],
  latam: ["mexico", "brazil", "argentina", "chile", "colombia", "peru"],
  apac: ["australia", "new zealand", "japan", "south korea", "singapore", "india", "china", "vietnam", "indonesia", "philippines", "nepal"],
  "middle east": ["united arab emirates", "saudi arabia", "israel", "qatar"],
};
const COUNTRY_ALIASES: Record<string, string[]> = {
  "united states": ["usa", "u.s.", "u.s.a.", "us", "united states of america", "america"],
  "united kingdom": ["uk", "u.k.", "england", "scotland", "wales", "great britain", "britain"],
  "united arab emirates": ["uae"],
  "czech republic": ["czechia"],
  germany: ["deutschland"],
};
const GROUP_ALIASES: Record<string, string> = {
  nordic: "nordics", scandinavia: "nordics", scandinavian: "nordics", european: "europe", "north american": "north america",
  "latin america": "latam", "asia pacific": "apac", "asia-pacific": "apac", benelux: "benelux", "mid-west": "midwest", midwestern: "midwest",
};
const CITY_HINTS: Record<string, string> = {
  // A few unambiguous metro names; a city we do not know stays unknown.
  chicago: "illinois", detroit: "michigan", columbus: "ohio", cleveland: "ohio", cincinnati: "ohio", milwaukee: "wisconsin",
  minneapolis: "minnesota", "st. louis": "missouri", "kansas city": "missouri", indianapolis: "indiana", omaha: "nebraska",
  houston: "texas", dallas: "texas", austin: "texas", atlanta: "georgia", miami: "florida", boston: "massachusetts",
  seattle: "washington", portland: "oregon", denver: "colorado", phoenix: "arizona", "san francisco": "california",
  "los angeles": "california", "new york city": "new york", london: "united kingdom", berlin: "germany", munich: "germany",
  paris: "france", oslo: "norway", stockholm: "sweden", copenhagen: "denmark", helsinki: "finland", toronto: "canada",
  vancouver: "canada", sydney: "australia", kathmandu: "nepal",
};

/** W5: the states of a US region key ("midwest" → [...12 states]); [] for anything else. */
export function regionStates(key: string): string[] {
  return [...(US_REGIONS[lc(key).trim()] ?? [])];
}

/** Every node above a place (itself included): kansas → [kansas, midwest, united states, north america]. */
export function ancestors(place: string): string[] {
  const p = lc(place).trim();
  const out = new Set<string>([p]);
  if (p in US_STATES) {
    for (const [r, members] of Object.entries(US_REGIONS)) if (members.includes(p)) out.add(r);
    out.add("united states");
  }
  if (p in US_REGIONS) out.add("united states");
  if (out.has("united states")) out.add("north america");
  for (const [g, members] of Object.entries(COUNTRY_GROUPS)) if (members.includes(p)) out.add(g);
  return [...out];
}

function stateFromAbbrev(text: string): string | null {
  // "Fort Scott, Kan." / "Columbus, OH" — an abbreviation counts only after a comma, and in a sentence
  // only when written as one: ", in 2026" is not Indiana and ", or" is not Oregon.
  const m = (/^[a-z .'-]+,\s*[a-z]{2}$/.test(text.trim()) ? text.trim().match(/,\s*[a-z]{2}$/g) : text.match(/,\s*([A-Z]{2}|[A-Z][a-z]{2,4})\.?(?![A-Za-z])/g)) ?? [];
  for (const hit of m) {
    const ab = hit.replace(/[,.\s]/g, "").toLowerCase();
    for (const [state, abbr] of Object.entries(US_STATES)) if (abbr.includes(ab)) return state;
  }
  return null;
}

/** The recognised places a text names, most specific first (deduplicated). Empty = none recognised. */
export function placesIn(text: string | null | undefined): string[] {
  const raw = String(text ?? ""), t = ` ${words(raw)} `;
  // For the country names only: "Latin America" is not the United States.
  const c1 = t.replace(/\b(north|south|latin|central) america(n|s)?\b/g, " ");
  const found: string[] = [];
  const has = (k: string, x = t) => new RegExp(`(^|[^a-z])${k.replace(/[.]/g, "\\.")}([^a-z]|$)`).test(x);
  // Two letters: "US expansion", "US$70m" or the whole value; "join us" is a pronoun.
  const abbr = (a: string) => lc(raw).trim() === a || new RegExp(`(^|[^A-Za-z])${a.toUpperCase()}([^A-Za-z]|$)`).test(raw);
  for (const [city, state] of Object.entries(CITY_HINTS)) if (has(city)) found.push(state);
  for (const s of Object.keys(US_STATES)) if (has(s)) found.push(s);
  const ab = stateFromAbbrev(text ?? "");
  if (ab) found.push(ab);
  for (const r of Object.keys(US_REGIONS)) if (has(r)) found.push(r);
  for (const [c, aliases] of Object.entries(COUNTRY_ALIASES)) if (has(c) || aliases.some((a) => a.length > 2 ? has(a, c1) : abbr(a))) found.push(c);
  for (const g of Object.keys(COUNTRY_GROUPS)) if (has(g)) found.push(g);
  for (const [alias, g] of Object.entries(GROUP_ALIASES)) if (has(alias)) found.push(g);
  for (const members of Object.values(COUNTRY_GROUPS)) for (const c of members) if (has(c)) found.push(c);
  // Washington the state vs Washington D.C.: "D.C." is not a state.
  const out = [...new Set(found)].filter((p) => !(p === "washington" && /washington,?\s*d\.?\s*c\.?/i.test(text ?? "")));
  return out;
}

/** Is `place` (free text) within `target` (a Brain geography)? Unknown when either side is unrecognised. */
export function geoRelation(place: string | null | undefined, target: string): Relation {
  const ps = placesIn(place), ts = placesIn(target);
  if (!ps.length || !ts.length) return "unknown";
  if (ps.some((p) => { const up = ancestors(p); return ts.some((tg) => up.includes(tg)); })) return "within";
  // The place is LARGER than the target (place "United States", target "Midwest"): not proven either way.
  if (ps.some((p) => ts.some((tg) => ancestors(tg).includes(p)))) return "unknown";
  return "outside";
}

// ── industries ──────────────────────────────────────────────────────────────────────────────────
// ATLAS compares provider LABELS with that taxonomy by substring. Here the text is also a goal or a
// headline, where a substring misreads ("ai" in "maintenance", "tech" in "technician"), so short tokens
// must be whole words and long ones must start a word.
const SEGMENTS: Array<[string, RegExp]> = [
  // A "distribution center" is a building any company may open, not an industry.
  ["distribution", /\b(distributors?|wholesal(e|er|ers|ing)|distribution(?! (cent(er|re)|facilit|hub|warehouse|network|site))|industrial suppl(y|ies))\b/],
  ["field_services", /\b(field[- ]services?|hvac|plumb(er|ers|ing)|electricians?|electrical (contractors?|services?)|heating (and|&) (air|cooling)|air conditioning|pest control|landscap(ing|ers?)|roof(ing|ers?)|home services|facilit(y|ies) (maintenance|services))\b/],
  ["logistics", /\b(truck transportation|haulage|motor carriers?|3pl)\b/],
  ["construction", /\b(contractors?|contracting|home ?builders?)\b/],
];
const esc = (k: string) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const FAMILY_RE: Array<[string, RegExp]> = INDUSTRY_FAMILIES.map(({ family, tokens }) =>
  [family, new RegExp(`\\b(${tokens.map((k) => k.length <= 5 || k === "hospital" ? `${esc(k)}s?\\b` : esc(k)).join("|")})`)]);
// "construction procurement AI", "government contracting software": the words before a software noun say
// who the vendor sells to, not what it is.
const SOFTWARE_FOR = /\b(?:(?!(?:and|or|for|in|of|to|the|a|with|as) )[a-z&-]+ ){1,3}(?=(?:software|platform|saas|app|ai)\b)/g;

/** The industry families a text evidences. Empty = not known. */
export function industryFamilies(text: string | null | undefined): string[] {
  const t = words(text ?? "").replace(SOFTWARE_FOR, "");
  return [...new Set([...FAMILY_RE, ...SEGMENTS].filter(([, re]) => re.test(t)).map(([f]) => f))];
}

/** Same family = within; both recognised and disjoint = outside; otherwise unknown. */
export function industryRelation(subject: string | null | undefined, target: string): Relation {
  const a = industryFamilies(subject), b = industryFamilies(target);
  if (!a.length || !b.length) return "unknown";
  return a.some((f) => b.includes(f)) ? "within" : "outside";
}

// ── triggers ────────────────────────────────────────────────────────────────────────────────────
/** The LISA categories (implemented) and the declared extension types (not collected yet). */
export const TRIGGER_TYPES = ["expansion", "funding", "hiring", "product_launch", "leadership_change", "technology",
  "acquisition", "partnership", "contract_win", "regulatory", "layoffs"] as const;
export type TriggerType = typeof TRIGGER_TYPES[number];
export const COLLECTED_TRIGGERS: readonly TriggerType[] = ["expansion", "funding", "hiring", "product_launch", "leadership_change", "technology"];

const TRIGGER_PATTERNS: Array<[TriggerType, RegExp]> = [
  ["expansion", /\b(new (plant|facility|factory|site|office|location|warehouse|store|branch|clinic|campus)|expan(d|ds|ding|sion)|opens?|opening|relocat|additional capacity|new market)\b/],
  ["funding", /\b(rais(e|ed|es|ing)|funding|series [a-f]|seed round|investment round|venture|private equity|ipo|grant)\b/],
  ["hiring", /\b(hir(e|es|ed|ing)|recruit|job (posting|opening)s?|headcount|open roles?|staffing up)\b/],
  ["product_launch", /\b(launch(es|ed|ing)?|new product|release[sd]?|unveil)\b/],
  ["leadership_change", /\b(new (ceo|cfo|cio|cto|coo|vp|head|director|leaders?(hip)?)|appoint(s|ed|ing|ments?)?|named .* (ceo|cfo|cio|cto|coo)|leadership changes?|executive hire)\b/],
  ["technology", /\b(migrat(e|ing|ion)|implement(s|ing|ation)?|adopt(s|ing|ion)?|erp|crm|digital transformation|moving to (the )?cloud|tech stack|new system)\b/],
  ["acquisition", /\b(acquir(e|es|ed|ing)|acquisition|merger|merg(e|es|ed|ing))\b/],
  ["partnership", /\b(partner(s|ship)?( with)?|alliance|joint venture)\b/],
  ["contract_win", /\b(wins? (a )?contract|awarded|contract award|tender)\b/],
  ["regulatory", /\b(regulat(ion|ory)|compliance (deadline|requirement)|new (law|rule|standard)|certification)\b/],
  ["layoffs", /\b(layoffs?|lay(s|ing)? off|job cuts|downsiz|restructur)\b/],
];

/** The trigger types a phrase names (a declared Brain trigger, a goal, an event title). */
export function triggerTypesIn(text: string | null | undefined): TriggerType[] {
  const t = words(text ?? "");
  return [...new Set(TRIGGER_PATTERNS.filter(([, re]) => re.test(t)).map(([k]) => k))];
}

// ── objectives ──────────────────────────────────────────────────────────────────────────────────
export const OBJECTIVES = ["acquire_customers", "enter_market", "expand_accounts", "monitor_competitors", "build_pipeline_content", "hire", "unknown"] as const;
export type Objective = typeof OBJECTIVES[number];
const OBJECTIVE_PATTERNS: Array<[Objective, RegExp]> = [
  ["monitor_competitors", /\b(competitors?|competitive|track (rivals?|the market)|watch (rivals?|competitors?)|market share)\b/],
  ["enter_market", /\b(enter|break into|launch in|expand (in)?to|new (market|region|territory|vertical)|go into)\b/],
  ["expand_accounts", /\b(upsell|cross-?sell|expand (existing )?accounts|retention|renewals?|grow (existing|current) (customers|accounts))\b/],
  ["hire", /\b(hire|hiring|recruit)\b.*\b(team|engineer|sales|people|role)s?\b/],
  ["build_pipeline_content", /\b(content|thought leadership|posts?|newsletter|audience|brand awareness|followers)\b/],
  ["acquire_customers", /\b(win|land|close|sign|acquire|book|get|find|generate|source)\b.*\b(customers?|clients?|accounts?|deals?|logos?|meetings?|demos?|leads?|pipeline)\b|\b(new (customers?|clients?|logos?|business)|pipeline|sales)\b/],
];
export function objectiveOf(text: string | null | undefined): Objective {
  const t = words(text ?? "");
  return OBJECTIVE_PATTERNS.find(([, re]) => re.test(t))?.[0] ?? "unknown";
}
