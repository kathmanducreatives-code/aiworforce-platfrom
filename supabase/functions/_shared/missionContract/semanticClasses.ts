// WHAT KIND OF THING A PHRASE OF THE REQUEST IS (Mission Contract v4).
//
// A lead request mixes six kinds of meaning, and only some of them are criteria a company
// must meet:
//
//   company attribute     what the company IS: industry, business model (B2B), HQ, size
//   qualification         a company attribute the user REQUIRES ("must be B2B")
//   signal                something the company is DOING, dated: hiring, funding, …
//   company status        whether it is operating at all ("active", "defunct")
//   search preference     ranks, never rejects ("preferably 10–200 employees")
//   exclusion             rules companies out ("exclude consumer-only businesses")
//   pipeline operation    how the RESULTS are produced: "no duplicates", "not ones already
//                         in my leads" — never a property of a company
//
// The model reads the request into the contract's fields. When it files a phrase as
// `unsupported` anyway (TEST live pilot 2026-11-21: "active B2B companies" and "duplicates"
// were filed there, and a REQUIRED unsupported item blocks approval), this module breaks
// that phrase into MEANING UNITS from closed vocabularies — the audience words, the company
// status words, the pipeline operations — and reports what is left over. A phrase is
// reclassified only when NOTHING is left over; any residual word keeps the whole phrase
// `unsupported` (and blocking), so nothing the user said is ever dropped or guessed.
//
// Deterministic and pure. Vocabulary, not phrase patterns: "dupes", "repeat companies",
// "the same company twice", "currently operating B2B firms" all resolve through the same
// units.

export type PipelineOperation = "deduplicate" | "exclude_known_records";
export type CompanyStatus = "active" | "inactive";

export type MeaningUnit =
  | { kind: "audience"; audience: "b2b" | "consumer"; words: string[] }
  | { kind: "status"; status: CompanyStatus; words: string[] }
  | { kind: "operation"; operation: PipelineOperation; words: string[] };

/** What the pipeline does for each operation, always (named, so the approval card can say it). */
export const OPERATION_APPLIED_BY: Readonly<Record<PipelineOperation, string>> = Object.freeze({
  deduplicate: "one lead per company: records of the same company (domain, LinkedIn page) are merged into one",
  exclude_known_records: "companies already in this workspace's leads and accounts are excluded",
});

const tokens = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);

// ── Closed vocabularies (single words; multi-word units are sequences of these) ──

/** Words that frame a request or name "a company" — they carry no criterion. */
const FRAME = new Set([
  "a", "an", "the", "any", "all", "of", "in", "at", "for", "to", "from", "on", "and", "or", "be", "is", "are", "as", "by", "with", "that", "which", "who",
  "companies", "company", "firms", "firm", "businesses", "business", "orgs", "organizations", "organisations", "ones", "brands", "vendors", "providers", "accounts",
  // ("us" is NOT here: it is a country as often as a pronoun — a stray pronoun stays residual.)
  "only", "must", "should", "strictly", "just", "real", "genuine", "actual", "proper", "legit", "legitimate",
  "find", "show", "list", "give", "get", "me", "i", "we", "our", "my", "include", "including", "want", "need", "looking", "interested", "keep", "return",
  // Pronouns that point back at "the companies" carry no criterion.
  "they", "them", "their", "these", "those", "it", "its", "each", "every", "one", "please", "results", "result", "leads", "lead", "entries", "entry", "list",
]);
/** Negation / exclusion words: an exclusion's polarity, not its object. */
const EXCLUDE = new Set(["exclude", "excluding", "excluded", "no", "not", "without", "except", "remove", "drop", "skip", "avoid", "minus", "never", "dont", "don", "t"]);
/** Audience (business model) words. Composite forms resolve by token sequence below. */
const B2B = new Set(["b2b", "btob"]);
const CONSUMER = new Set(["b2c", "d2c", "dtc", "consumer", "consumers", "retail", "household"]);
/** "only" in "consumer-only" is a frame word; "business-to-business" is three tokens handled below. */
const STATUS_ACTIVE = new Set(["active", "actively", "operating", "operational", "functioning", "trading", "live", "running", "existing", "current", "currently", "established", "going"]);
const STATUS_INACTIVE = new Set(["inactive", "defunct", "dormant", "closed", "dissolved", "shut", "shuttered", "bankrupt", "acquired", "dead"]);
/** Pipeline operation words. */
const DUPLICATE = new Set(["duplicate", "duplicates", "duplicated", "dupes", "dupe", "dups", "dup", "deduplicate", "dedupe", "deduped", "deduplicated", "repeat", "repeats", "repeated", "twice", "same", "again", "double", "doubles", "overlap", "overlapping"]);
const KNOWN = new Set(["already", "existing", "known", "previous", "previously", "contacted", "crm", "pipeline", "database", "have", "had", "saved", "sourced", "imported", "customers", "clients"]);

/**
 * Break one phrase into meaning units. `residual` is every content word no unit explains;
 * an empty residual means the phrase is fully understood as these units.
 */
export function meaningUnits(span: string): { units: MeaningUnit[]; residual: string[]; negated: boolean } {
  const t = tokens(span);
  const units: MeaningUnit[] = [];
  const used = new Set<number>();
  const take = (i: number) => used.add(i);
  const negated = t.some((w) => EXCLUDE.has(w));
  // business-to-business / business-to-consumer(s) / direct-to-consumer
  for (let i = 0; i + 2 < t.length; i++) {
    if (t[i + 1] === "to" && (t[i] === "business" || t[i] === "direct")) {
      const third = t[i + 2];
      if (t[i] === "business" && (third === "business" || third === "businesses")) { units.push({ kind: "audience", audience: "b2b", words: t.slice(i, i + 3) }); [i, i + 1, i + 2].forEach(take); }
      else if (third === "consumer" || third === "consumers") { units.push({ kind: "audience", audience: "consumer", words: t.slice(i, i + 3) }); [i, i + 1, i + 2].forEach(take); }
    }
  }
  // Operations first: "already in my CRM", "existing customers" are records, not a status.
  const dupIdx = t.map((w, i) => (DUPLICATE.has(w) && !used.has(i) ? i : -1)).filter((i) => i >= 0);
  // "same" / "again" / "twice" / "double" alone are not a duplicate unless a real duplicate word
  // or "twice"/"again" names a repetition of results.
  const strongDup = dupIdx.some((i) => !["same", "again", "double"].includes(t[i]));
  if (strongDup) { units.push({ kind: "operation", operation: "deduplicate", words: dupIdx.map((i) => t[i]) }); dupIdx.forEach(take); }
  const knownIdx = t.map((w, i) => (KNOWN.has(w) && !used.has(i) ? i : -1)).filter((i) => i >= 0);
  // A known-records operation needs a word that points at the user's OWN records.
  const ownRecords = t.some((w, i) => !used.has(i) && ["already", "crm", "contacted", "saved", "sourced", "imported", "previously", "customers", "clients", "database", "pipeline"].includes(w));
  if (ownRecords && knownIdx.length) { units.push({ kind: "operation", operation: "exclude_known_records", words: knownIdx.map((i) => t[i]) }); knownIdx.forEach(take); }
  for (let i = 0; i < t.length; i++) {
    if (used.has(i)) continue;
    const w = t[i];
    if (B2B.has(w)) { units.push({ kind: "audience", audience: "b2b", words: [w] }); take(i); }
    else if (CONSUMER.has(w)) { units.push({ kind: "audience", audience: "consumer", words: [w] }); take(i); }
    else if (STATUS_ACTIVE.has(w)) { units.push({ kind: "status", status: "active", words: [w] }); take(i); }
    else if (STATUS_INACTIVE.has(w)) { units.push({ kind: "status", status: "inactive", words: [w] }); take(i); }
  }
  // "in business" / "still around" — a status idiom made of frame words + a status word.
  const residual = t.filter((w, i) => !used.has(i) && !FRAME.has(w) && !EXCLUDE.has(w) && !["still", "around", "anymore", "out", "up"].includes(w));
  return { units: mergeUnits(units), residual, negated };
}

function mergeUnits(units: MeaningUnit[]): MeaningUnit[] {
  const out: MeaningUnit[] = [];
  for (const u of units) {
    const same = out.find((x) => x.kind === u.kind && (x.kind === "audience" ? x.audience === (u as typeof x).audience : x.kind === "status" ? x.status === (u as typeof x).status : x.operation === (u as typeof x).operation));
    if (same) same.words.push(...u.words); else out.push({ ...u, words: [...u.words] });
  }
  return out;
}

/** Is this phrase a pipeline instruction only (nothing about the companies themselves)? */
export function operationsOnly(span: string): PipelineOperation[] | null {
  const m = meaningUnits(span);
  if (m.residual.length || !m.units.length || m.units.some((u) => u.kind !== "operation")) return null;
  return m.units.map((u) => (u as Extract<MeaningUnit, { kind: "operation" }>).operation);
}

// ── A reference to the Company Brain is not a requirement (ATLAS hosted acceptance V6, 2026-12-02) ──
// "Find 5 US manufacturing companies matching our Company Brain, …" — the live reading filed
// "matching our Company Brain" as a REQUIRED unsupported item, and approval refused the plan
// ("a required requirement no approved tool can check"). The phrase asks for what lead-pipeline
// already does: apply the workspace's Company Brain (brain.ts), with its provenance on the card.
// Closed vocabulary: a linking word, a possessive, and a Brain/ICP noun — and nothing else. Any
// other word ("matching our Company Brain in Ohio") keeps the phrase unsupported (and blocking).
const BRAIN_LINK = String.raw`(?:that\s+|which\s+|who\s+)?(?:(?:match(?:es|ing)?|fit(?:s|ting)?|suit(?:s|ing)?)(?:\s+with)?|(?:based|built)\s+on|(?:aligned|in\s+line)\s+with|according\s+to|per|using|from|against)`;
const BRAIN_NOUN = String.raw`(?:company\s+brain|brain|icp|ideal\s+customer\s+profile|ideal\s+customer\s+profile\s*\(icp\))(?:'s)?(?:\s+(?:rules|criteria|profile|targeting|settings))?`;
const BRAIN_REF_RE = new RegExp(String.raw`^${BRAIN_LINK}\s+(?:our|my|the|your)\s+${BRAIN_NOUN}$`, "i");
const BRAIN_REF_IN_TEXT_RE = new RegExp(String.raw`\b${BRAIN_LINK}\s+(?:our|my|the|your)\s+${BRAIN_NOUN}\b`, "i");

// The Brain NOUN alone ("Company Brain", "our ICP"): hosted acceptance 2026-12-03 (lead-pipeline v6) —
// the live reading of the long prompt quoted only "Company Brain" as unsupported, not the whole
// "matching our Company Brain". A bare noun is a reference ONLY when the request itself links it
// ("matching our Company Brain"); "… and a Company Brain" is not explained away.
const BRAIN_NOUN_RE = new RegExp(String.raw`^(?:(?:our|my|the|your)\s+)?${BRAIN_NOUN}$`, "i");
const BRAIN_REF_IN_TEXT_ALL_RE = new RegExp(BRAIN_REF_IN_TEXT_RE.source, "gi");

/**
 * Is this quoted phrase ONLY a reference to the workspace's Company Brain / ICP? With the request,
 * the bare noun also counts when the request's own linked reference contains it.
 */
export function brainReferenceOnly(span: string, query?: string): boolean {
  const s = (span ?? "").trim().replace(/^[\s,;:—–-]+|[\s,;:.!?—–-]+$/g, "").replace(/\s+/g, " ");
  if (!s) return false;
  if (BRAIN_REF_RE.test(s)) return true;
  if (query === undefined || !BRAIN_NOUN_RE.test(s)) return false;
  const lower = s.toLowerCase();
  return [...String(query).replace(/\s+/g, " ").matchAll(BRAIN_REF_IN_TEXT_ALL_RE)].some((m) => m[0].toLowerCase().includes(lower));
}

/** Does the request refer to the Company Brain anywhere ("matching our Company Brain")? */
export function mentionsBrainReference(query: string): boolean {
  return BRAIN_REF_IN_TEXT_RE.test((query ?? "").replace(/\s+/g, " "));
}

// ── An explicit provider restriction ("LeadOcean only") (finding D, ATLAS acceptance 2026-12-03) ──
// "Prepare a discovery plan using LeadOcean only" left the card on Auto, and Auto stayed blocked until the
// user clicked LeadOcean. The user's own words are the choice: one provider named with "only / alone /
// exclusively". Any other provider named WITHOUT a negation ("LeadOcean only for contacts, Apify for jobs")
// makes it ambiguous: no restriction is read, and the normal strategy choice applies.
export type ProviderOnly = "leadocean" | "apify" | "apollo";
const PROVIDER_WORD = String.raw`(leadocean|lead\s*ocean|apify|apollo)`;
const ONLY_PATTERNS = [
  new RegExp(String.raw`\b${PROVIDER_WORD}(?:[\s-]+only|\s+alone|\s+exclusively)\b`, "gi"),
  new RegExp(String.raw`\bonly\s+(?:use\s+|uses\s+|using\s+|with\s+|via\s+|through\s+|from\s+)?${PROVIDER_WORD}\b`, "gi"),
  new RegExp(String.raw`\b(?:use|using|with|via|through|from)\s+only\s+${PROVIDER_WORD}\b`, "gi"),
  new RegExp(String.raw`\bexclusively\s+(?:use\s+|using\s+|with\s+|via\s+|through\s+|from\s+)?${PROVIDER_WORD}\b`, "gi"),
];
const providerId = (w: string): ProviderOnly => (/apify/i.test(w) ? "apify" : /apollo/i.test(w) ? "apollo" : "leadocean");

/** The single provider the request restricts discovery to, with the user's words; null when none or ambiguous. */
export function providerOnlyCue(query: string): { provider: ProviderOnly; span: string } | null {
  // Pasted text often carries a Unicode hyphen (U+2010, or U+2011 non-breaking) in "LeadOcean‑only";
  // it is the same word. Dashes (– —) are NOT folded: "LeadOcean — only five" is not a restriction.
  const q = String(query ?? "").replace(/[\u2010\u2011]/g, "-").replace(/\s+/g, " ");
  const hits: { provider: ProviderOnly; span: string; at: number; end: number }[] = [];
  for (const re of ONLY_PATTERNS) for (const m of q.matchAll(re)) hits.push({ provider: providerId(m[1]), span: m[0], at: m.index!, end: m.index! + m[0].length });
  const chosen = [...new Set(hits.map((h) => h.provider))];
  if (chosen.length !== 1) return null;
  // Another provider named positively elsewhere → ambiguous. A negated mention ("no Apify") agrees with it.
  for (const m of q.matchAll(new RegExp(String.raw`\b${PROVIDER_WORD}\b`, "gi"))) {
    if (providerId(m[1]) === chosen[0] || hits.some((h) => m.index! >= h.at && m.index! < h.end)) continue;
    const before = q.slice(Math.max(0, m.index! - 24), m.index!);
    if (!/\b(?:no|not|never|without|excluding|exclude|except|zero|avoid)\b[^.;,]*$/i.test(before)) return null;
  }
  hits.sort((a, b) => a.at - b.at);
  return { provider: chosen[0], span: hits[0].span };
}

// ── Instructions that are NOT company properties (hosted acceptance 2026-12-03) ──
// "Create a LeadOcean-only discovery plan … Planning only." The live reading filed "LeadOcean-only"
// and "Planning only" in `understanding.unsupported`, so each became a REQUIRED "Not checked" company
// requirement and the plan was refused. They are a PROVIDER CONSTRAINT (which source to use: the
// contract's `providerConstraint`, applied as the discovery strategy) and an EXECUTION INSTRUCTION
// (whether to run: nothing runs without a signed approval anyway). Same rule as the meaning units
// above: a phrase is reclassified only when EVERY word is explained; any other word keeps it
// unsupported and blocking ("LeadOcean only for companies with a CFO" stays).
const norm = (s: string) => String(s ?? "").replace(/[‐‑]/g, "-").replace(/[.!;:,]+$/g, "").replace(/\s+/g, " ").trim();
// Words that only frame WHERE the provider is used: "a LeadOcean-only discovery plan", "use LeadOcean only for the search".
const PROVIDER_FRAME = new Set(["a", "an", "the", "this", "use", "using", "with", "via", "through", "from", "for", "as", "provider", "source", "data",
  "discovery", "plan", "planning", "search", "searches", "sourcing", "lookup", "records", "it", "please", "run", "do"]);

/** Is the phrase ONLY the request's provider restriction (no company property in it)? */
export function providerConstraintOnly(span: string, provider: ProviderOnly): boolean {
  const s = norm(span);
  const cue = providerOnlyCue(s);
  if (!cue || cue.provider !== provider) return false;
  const rest = s.replace(cue.span, " ").toLowerCase().split(/[^a-z0-9'-]+/).filter(Boolean);
  return rest.every((w) => PROVIDER_FRAME.has(w));
}

// The run verbs and the only objects they may take ("do not execute it yet", "don't run the search").
const RUN_VERB = String.raw`(?:execute|run|start|launch|trigger|spend|buy|purchase|proceed)`;
const RUN_OBJECT = String.raw`(?:\s+(?:it|this|that|them|anything|any(?:thing)?|yet|now|for\s+now|until\s+(?:i|we)\s+approve|without\s+(?:my|our)\s+approval|the\s+(?:plan|search|discovery|run|mission|sourcing|research|providers?)))*`;
const EXECUTION_ONLY_RE = new RegExp(String.raw`^(?:` + [
  String.raw`(?:for\s+)?planning(?:\s+only)?`,                        // "Planning only", "for planning"
  String.raw`plan(?:\s+it)?\s+only|only\s+(?:a\s+|the\s+)?plan(?:ning)?|just\s+(?:a\s+|the\s+)?plan(?:ning)?`,
  String.raw`(?:a\s+)?(?:plan|draft|preview)\s+only|(?:plan|planning)[\s-]+only\s+mode`,
  String.raw`(?:(?:do\s+not|don'?t|never|not\s+to)\s+${RUN_VERB}${RUN_OBJECT})`,  // "do not execute it yet"
  String.raw`(?:without|no)\s+(?:executing|execution|running|spending)(?:\s+(?:it|anything|yet))?`,
  String.raw`(?:not|nothing)\s+(?:yet\s+)?(?:executed|run|started)(?:\s+yet)?`,
  String.raw`(?:prepare|create|make|build|draft|show)\s+(?:me\s+)?(?:the\s+|a\s+)?(?:discovery\s+|sourcing\s+)?plan(?:\s+first)?`,
].join("|") + String.raw`)$`, "i");

/** Is the phrase ONLY an instruction about running ("Planning only", "do not execute it yet")? */
export function executionInstructionOnly(span: string): boolean {
  return EXECUTION_ONLY_RE.test(norm(span));
}
