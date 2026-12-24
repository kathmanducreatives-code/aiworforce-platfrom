// MONITORING INSTRUCTIONS — what the user EXPLICITLY said about a LISA scan's scope (2026-12-12).
//
// P0 (Brain TEST, LISA V2.2 at 550d2e3): "Expansion ONLY. Exclude technology adoption and hiring.
// Exclude warehouse-only and distribution-only expansions. Maximum 3 searches and 6 source reads."
// was saved as Expansion + Hiring + Technology adoption, 9 searches. The plan builder found its
// categories by matching category words anywhere in the raw message, so "Exclude … hiring" added
// Hiring, and "excluding warehouse-only …" added distribution centers to the facility scope.
//
// These are the user's LIMITS on a scan (what it may watch, what it must leave out, how much it may
// read), so they are read deterministically, like the workforce directives: a model's paraphrase is
// never what widens a paid scan. PRECEDENCE (highest first):
//   1. an explicit exclusion            ("exclude hiring", "not technology", "except funding")
//   2. an explicit restriction          ("expansion only", "only expansion")
//   3. what the user asked for          (the model's requirements, only when grounded in the user's
//                                        own words; bare category words only when it gave none)
//   4. the Company Brain's buying signals, then the default — never an excluded category, and never
//      a category whose source is not configured
// An exclusion can only narrow. Nothing here adds a category the user did not ask for. PURE.

/** The canonical LISA signal categories a plan may watch. */
export const SIGNAL_CATEGORIES = [
  "hiring", "expansion", "funding", "leadership_change", "technology",
  "product_launch", "partnership", "acquisition", "pricing", "competitor",
] as const;
export type SignalCategory = typeof SIGNAL_CATEGORIES[number];

/** A workspace's own words for a buying signal → the canonical category. */
export const CATEGORY_WORDS: ReadonlyArray<[SignalCategory, RegExp]> = [
  ["hiring", /\b(hir(e|es|ing)|recruit\w*|job (opening|posting)s?|headcount|open roles?)\b/i],
  ["expansion", /\b(expan(d|ds|ding|sion|sions)|new (site|plant|location|office|facility|market)s?|opens?|growth|growing)\b/i],
  ["funding", /\b(fund(ing|ed|raise)|raised|investment|series [a-e]|seed)\b/i],
  ["leadership_change", /\b(leadership|new (ceo|cfo|coo|cro|vp|head|director)|executive (change|hire)|appoint(ed|ment))\b/i],
  ["technology", /\b(technolog(y|ies)|adopt(s|ed|ion)?|implement(s|ed|ation)?|software|digital|automation|erp|crm)\b/i],
  ["product_launch", /\b(launch(es|ed)?|new products?|releases?)\b/i],
  ["partnership", /\bpartner(ship|ships|s|ed)?\b/i],
  ["acquisition", /\b(acqui(re|res|red|sition|sitions)|mergers?|m&a)\b/i],
  ["pricing", /\bpric(e|es|ing)\b/i],
  ["competitor", /\bcompetitor(s)?\b/i],
];
export function categoriesFrom(texts: readonly string[]): SignalCategory[] {
  const out: SignalCategory[] = [];
  for (const t of texts) for (const [c, re] of CATEGORY_WORDS) if (re.test(t) && !out.includes(c)) out.push(c);
  return out;
}

/** Facility words: an exclusion naming them excludes a KIND OF SITE, never the expansion category. */
const DISTRIBUTION_WORDS = /\b(warehous\w*|distribution|logistics|fulfil?ment|3pl|storage)\b/i;
const MIXED_USE = /\bmixed[\s-]?use\b/i;

// An exclusion clause starts at one of these and runs to the end of the sentence (or a "but").
const EXCLUSION_START = /\b(?:exclud(?:e|es|ing)|except(?:ing)?|other than|without|not including|do not include|don't include|dont include|leave out|omit(?:ting)?|ignor(?:e|ing)|skip(?:ping)?|no|not|nor)\b/gi;
const CLAUSE_END = /[.;!?\n]|\bbut\b|\b(?:and|then)\s+(?:include|watch|find|look|focus|keep|search|prepare|create|make|draft)\b/i;
const CAP_MARKER = /\b(?:max(?:imum)?|at most|no more than|up to|limit(?:ed)?(?: it)? to|cap(?:ped)? (?:at|to)|not more than)\b/i;

export interface MonitoringInstructions {
  /** "expansion only": the plan watches exactly these (still minus exclusions). Null = no restriction. */
  only_categories: SignalCategory[] | null;
  /** Explicitly excluded categories: never watched, whatever else says so. */
  excluded_categories: SignalCategory[];
  /** Explicitly excluded kinds of site ("warehouse-only", "distribution-only" → distribution_center). */
  excluded_facility_types: string[];
  /** The user's words for each exclusion, as they said them (shown on the plan). */
  exclusion_phrases: string[];
  /** "mixed-use facilities only if manufacturing is explicitly confirmed". */
  mixed_use_requires_manufacturing: boolean;
  /** "maximum 3 searches" / "6 source reads" — user caps (the deployment caps still apply). */
  max_searches: number | null;
  max_source_reads: number | null;
  /** The message with every exclusion clause removed: what the user ASKED for. */
  asked_text: string;
}

function clauseAt(text: string, start: number): string {
  const rest = text.slice(start);
  const m = rest.slice(1).search(CLAUSE_END);
  return m < 0 ? rest : rest.slice(0, m + 1);
}

/** Split a clause into its listed items ("technology adoption and hiring" → two items). */
const items = (clause: string) => clause.split(/,|\band\b|\bor\b|\bnor\b|\//i).map((s) => s.trim()).filter(Boolean);

export function readMonitoringInstructions(message: string): MonitoringInstructions {
  const text = String(message ?? "");
  const excluded: SignalCategory[] = [];
  const facilities: string[] = [];
  const phrases: string[] = [];
  const spans: Array<[number, number]> = [];
  for (const m of text.matchAll(EXCLUSION_START)) {
    const at = m.index ?? 0;
    const clause = clauseAt(text, at);
    const body = clause.slice(m[0].length);
    let hit = false;
    for (const item of items(body)) {
      if (DISTRIBUTION_WORDS.test(item)) {
        // "warehouse-only and distribution-only expansions": a kind of site, not the expansion category.
        if (!facilities.includes("distribution_center")) facilities.push("distribution_center");
        hit = true;
        continue;
      }
      for (const c of categoriesFrom([item])) { if (!excluded.includes(c)) excluded.push(c); hit = true; }
    }
    if (hit) { spans.push([at, at + clause.length]); phrases.push(clause.replace(/\s+/g, " ").trim().replace(/[.;,]$/, "")); }
  }
  // The text the user ASKED for: the message without its exclusion clauses.
  let asked = "";
  let pos = 0;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) { if (a >= pos) { asked += text.slice(pos, a) + " "; pos = b; } else pos = Math.max(pos, b); }
  asked += text.slice(pos);

  // "expansion only" / "only expansion" / "exclusively funding": a restriction. "warehouse-only",
  // "LISA-only", "only if …" are not category restrictions.
  const only: SignalCategory[] = [];
  for (const m of asked.matchAll(/\b(?:only|exclusively|solely)\b/gi)) {
    const at = m.index ?? 0;
    const before = asked.slice(Math.max(0, at - 40), at).split(/[.;:!?,\n]/).pop() ?? "";
    const after = (asked.slice(at + m[0].length).split(/[.;:!?,\n]/)[0] ?? "");
    // "expansion only" / "expansion-only": the words just before; "only expansion": the words just after.
    const near = before.trim().replace(/-$/, "").split(/\s+/).slice(-3).join(" ");
    const next = /^\s*(?:if|when|after|before|where|once)\b/i.test(after) ? "" : after.trim().split(/\s+/).slice(0, 4).join(" ");
    for (const cand of [near, next]) {
      if (!cand || DISTRIBUTION_WORDS.test(cand) || /\b(lisa|atlas|orion|lyra|task|agent|draft|once|one[\s-]time)\b/i.test(cand)) continue;
      for (const c of categoriesFrom([cand])) if (!only.includes(c)) only.push(c);
    }
  }

  const cap = (unit: RegExp): number | null => {
    for (const sentence of text.split(/[.;!?\n]/)) {
      if (!CAP_MARKER.test(sentence) && !/\b\d{1,3}\s+\w+(?:\s+\w+)?\s+(?:max(?:imum)?|at most)\b/i.test(sentence)) continue;
      const m = sentence.match(new RegExp(`\\b(\\d{1,3})\\s+(?:${unit.source})`, "i"));
      if (m) return Number(m[1]);
    }
    return null;
  };
  return {
    only_categories: only.length ? only.filter((c) => !excluded.includes(c)) : null,
    excluded_categories: excluded,
    excluded_facility_types: facilities,
    exclusion_phrases: phrases,
    mixed_use_requires_manufacturing: MIXED_USE.test(text) && /\b(only if|only when|provided|as long as)\b[^.]{0,80}\bmanufactur\w*/i.test(text),
    max_searches: cap(/(?:web\s+|news\s+)?(?:search(?:es)?|search queries|queries)\b/),
    max_source_reads: cap(/(?:source|page)\s+reads?\b|(?:source\s+)?pages?\b|reads\b|sources? to read\b/),
    asked_text: asked,
  };
}

/** Lower-case, collapse whitespace and drop punctuation (for "is this phrase in the message?"). */
const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9&]+/g, " ").trim();

export interface CategoryDecision {
  categories: SignalCategory[];
  /** Where they came from: what the user asked, the Brain's declared buying signals, or the default. */
  basis: "asked" | "brain" | "default" | "none";
  /** Categories considered and NOT watched, with why (kept on the plan; shown, never silent). */
  left_out: Array<{ category: SignalCategory; reason: "excluded_by_user" | "not_in_only_list" | "not_grounded_in_request" | "source_not_configured" }>;
}

/**
 * The categories a plan watches, by the precedence above.
 * `requirements` are the model's (event + the user's words for it); one counts only when its phrase is
 * the user's own words (it appears in the message) or the category is named outside an exclusion.
 */
export function decideCategories(input: {
  message: string;
  requirements: ReadonlyArray<{ event?: string | null; phrase?: string | null }>;
  declared: readonly SignalCategory[];
  ready: (c: SignalCategory) => boolean;
  instructions?: MonitoringInstructions;
}): CategoryDecision {
  const ins = input.instructions ?? readMonitoringInstructions(input.message);
  const left_out: CategoryDecision["left_out"] = [];
  const leave = (category: SignalCategory, reason: CategoryDecision["left_out"][number]["reason"]) => {
    if (!left_out.some((x) => x.category === category)) left_out.push({ category, reason });
  };
  const fromWords = categoriesFrom([ins.asked_text]);
  const msg = norm(input.message);
  const fromModel: SignalCategory[] = [];
  for (const r of input.requirements) {
    // An event that IS a category id ("leadership_change") counts as that category; its words alone
    // can miss it ("leadership_change" has no word boundary before the underscore).
    const named = (CATEGORY_WORDS.map(([c]) => c) as string[]).includes(String(r.event ?? "")) ? [r.event as SignalCategory] : [];
    const cats = [...new Set([...named, ...categoriesFrom([`${r.event ?? ""} ${r.phrase ?? ""}`])])];
    const grounded = !!r.phrase && norm(r.phrase).length > 0 && msg.includes(norm(r.phrase));
    for (const c of cats) {
      if (fromModel.includes(c)) continue;
      if (grounded || fromWords.includes(c)) fromModel.push(c);
      else leave(c, "not_grounded_in_request");
    }
  }
  const allowed = (c: SignalCategory) => {
    if (ins.excluded_categories.includes(c)) { leave(c, "excluded_by_user"); return false; }
    if (ins.only_categories && !ins.only_categories.includes(c)) { leave(c, "not_in_only_list"); return false; }
    return true;
  };
  // 2. An explicit restriction is the list (minus exclusions).
  if (ins.only_categories) {
    for (const c of [...fromWords, ...fromModel]) allowed(c);
    const cats = ins.only_categories.filter(allowed);
    return { categories: cats, basis: cats.length ? "asked" : "none", left_out };
  }
  // 3. What the user asked for: the understanding's requirements (grounded above). Category words in
  // the raw message count on their own only when the understanding gave no requirement at all — a
  // word inside an evidence field ("investment amount") or a passing remark is not an ask.
  const asked = [...new Set(input.requirements.length ? fromModel : fromWords)].filter(allowed);
  if (asked.length) return { categories: asked, basis: "asked", left_out };
  // 4. Not asked: the Brain's declared signals, then the default — only what can actually be collected.
  for (const [basis, list] of [["brain", input.declared], ["default", ["hiring", "expansion"] as SignalCategory[]]] as const) {
    const cats = list.filter(allowed).filter((c) => (input.ready(c) ? true : (leave(c, "source_not_configured"), false)));
    if (cats.length) return { categories: cats, basis, left_out };
  }
  return { categories: [], basis: "none", left_out };
}

// ── STRUCTURED QUALIFIERS FIRST (2026-12-12, round 2) ───────────────────────────────────────────
// The understanding contract now carries each part's qualifiers (RequestConstraints: exclusions,
// "only", evidence, limits, conditions). They are the PRIMARY source; the deterministic reader above
// stays as a safety net that can only NARROW (an exclusion either source states is applied, the
// lower of two limits wins, two "only" lists intersect). Neither can widen a scan.

/** A version stamp the run checks: a plan built before this contract is never run as if it had it. */
export const PLAN_INSTRUCTIONS_VERSION = "lisa-instructions-2" as const;

/** A kind of SITE in the user's words → the facility class the pipeline stores. */
export function facilityClassFor(words: string): string | null {
  if (DISTRIBUTION_WORDS.test(words)) return "distribution_center";
  if (/\b(office|headquarters|hq)\b/i.test(words)) return "office";
  if (/\b(retail|stores?|shops?)\b/i.test(words)) return "store";
  if (/\b(r&d|research (?:and|&) development|lab(?:oratory|oratories|s)?)\b/i.test(words)) return "r_and_d";
  return null;
}

/**
 * WHAT AN EXCLUSION EXCLUDES (2026-12-18). Hosted T1: "excluding warehouse-only and distribution-only
 * expansions" was read with "distribution-only expansions" as kind industry. The facility rule was
 * also applied (the text reader caught it), but the same words were stored again as an excluded
 * INDUSTRY — which would reject every distribution company, and showed the exclusion twice.
 *
 * An exclusion is a facility exclusion when its words name a kind of site AND describe a site or an
 * expansion of one ("-only", "sites", "centers", "expansions", "facilities"), whatever kind the reading
 * gave it. Everything else keeps its kind: "distribution companies" stays an industry. Only the KIND of
 * a qualifier is decided here; nothing is added or removed.
 */
const SITE_SHAPE = /(?:-|\s)only\b|\b(?:sites?|centers?|centres?|facilit(?:y|ies)|expansions?|locations?|buildings?|hubs?|depots?)\b/i;
export function exclusionKind(x: { kind: string; value: string; event?: string | null }): string {
  if (x.kind === "facility" || x.kind === "event") return x.kind;
  const words = `${x.value ?? ""}`;
  return facilityClassFor(words) && SITE_SHAPE.test(words) ? "facility" : x.kind;
}

export interface StructuredQualifiers {
  exclusions?: ReadonlyArray<{ kind: string; value: string; event?: string | null }>;
  requirements_exclusive?: boolean;
  evidence?: readonly string[];
  limits?: { max_searches?: number | null; max_source_reads?: number | null; max_results?: number | null; max_spend_usd?: number | null };
  conditions?: readonly string[];
}

export interface MergedInstructions extends MonitoringInstructions {
  /** The user's evidence fields (structured), in their words. Empty = not stated. */
  evidence_fields: string[];
  /** Industry / geography / company / other exclusions, kept with their kind. */
  other_exclusions: Array<{ kind: string; value: string }>;
  max_results: number | null;
  max_spend_usd: number | null;
  conditions: string[];
  /** Which source stated each restriction (trace): structured, text, or both. */
  basis: { exclusions: "structured" | "text" | "both" | "none"; only: "structured" | "text" | "both" | "none" };
}

const minOf = (a: number | null | undefined, b: number | null | undefined) =>
  a == null ? (b ?? null) : b == null ? a : Math.min(a, b);
const basisOf = (s: boolean, t: boolean) => (s && t ? "both" : s ? "structured" : t ? "text" : "none") as MergedInstructions["basis"]["exclusions"];

export function mergeInstructions(
  text: MonitoringInstructions,
  q: StructuredQualifiers | null | undefined,
  requirements: ReadonlyArray<{ event?: string | null; phrase?: string | null }>,
): MergedInstructions {
  const excluded = [...text.excluded_categories];
  const facilities = [...text.excluded_facility_types];
  const phrases = [...text.exclusion_phrases];
  const other: MergedInstructions["other_exclusions"] = [];
  let sExcl = false;
  for (const x0 of q?.exclusions ?? []) {
    const x = { ...x0, kind: exclusionKind(x0) };
    const words = `${x.event ?? ""} ${x.value ?? ""}`;
    if (x.kind === "event") {
      for (const c of categoriesFrom([words])) if (!excluded.includes(c)) { excluded.push(c); sExcl = true; }
    } else if (x.kind === "facility") {
      const f = facilityClassFor(words);
      if (f && !facilities.includes(f)) { facilities.push(f); sExcl = true; }
    } else if (x.value) {
      other.push({ kind: x.kind, value: x.value }); sExcl = true;
    }
    if (x.value && !phrases.some((p) => p.toLowerCase().includes(x.value.toLowerCase()))) phrases.push(x.value);
  }
  // "only": the part's own requirements are the whole list.
  const sOnlyRaw = q?.requirements_exclusive ? categoriesFrom(requirements.map((r) => `${r.event ?? ""} ${r.phrase ?? ""}`)) : [];
  const sOnly = sOnlyRaw.length ? sOnlyRaw : null;
  const tOnly = text.only_categories;
  let only = sOnly && tOnly ? sOnly.filter((c) => tOnly.includes(c)) : (sOnly ?? tOnly);
  if (only) only = only.filter((c) => !excluded.includes(c));
  return {
    ...text,
    only_categories: only && only.length ? only : (sOnly || tOnly ? [] : null),
    excluded_categories: excluded,
    excluded_facility_types: facilities,
    exclusion_phrases: phrases,
    max_searches: minOf(text.max_searches, q?.limits?.max_searches),
    max_source_reads: minOf(text.max_source_reads, q?.limits?.max_source_reads),
    max_results: q?.limits?.max_results ?? null,
    max_spend_usd: q?.limits?.max_spend_usd ?? null,
    evidence_fields: [...new Set((q?.evidence ?? []).map((e) => e.trim()).filter(Boolean))],
    other_exclusions: other,
    conditions: [...(q?.conditions ?? [])],
    basis: { exclusions: basisOf(sExcl, text.excluded_categories.length + text.excluded_facility_types.length > 0), only: basisOf(!!sOnly, !!tOnly) },
  };
}

/**
 * RUN-TIME CHECK of a saved plan's instructions, before any provider call (lisa-monitor run_plan).
 * Refuses (a) a plan drafted before the instruction contract (no stamp) — such drafts may carry
 * categories the user excluded (the P0 drafts on Brain TEST) and must be re-drafted, never run as
 * acceptance evidence; and (b) a plan whose stored scope contradicts itself. PURE.
 */
export function planInstructionProblem(plan: { signal_categories?: readonly string[] | null; target?: Record<string, unknown> | null }):
  { code: "plan_predates_instruction_contract" | "excluded_category_watched" | "excluded_facility_in_scope" | "limit_invalid"; detail: string } | null {
  const scope = ((plan.target ?? {}) as { scope?: Record<string, unknown> }).scope ?? null;
  if (!scope || scope.instructions_version !== PLAN_INSTRUCTIONS_VERSION) {
    return { code: "plan_predates_instruction_contract", detail: "This plan was drafted before explicit instructions were stored with it. Ask LISA for a new draft and approve that one." };
  }
  const arr = (v: unknown) => Array.isArray(v) ? v.map(String) : [];
  const cats = arr(plan.signal_categories);
  const bad = arr(scope.excluded_categories).filter((c) => cats.includes(c));
  if (bad.length) return { code: "excluded_category_watched", detail: `The plan watches ${bad.join(", ")}, which the request excluded.` };
  const fac = arr(scope.excluded_facility_types).filter((f) => arr(scope.facility_types).includes(f));
  if (fac.length) return { code: "excluded_facility_in_scope", detail: `The plan's facility scope includes ${fac.join(", ")}, which the request excluded.` };
  for (const k of ["max_searches", "max_source_reads"] as const) {
    const v = scope[k];
    if (v != null && !(typeof v === "number" && Number.isInteger(v) && v >= 0)) return { code: "limit_invalid", detail: `${k} is not a valid limit.` };
  }
  return null;
}
