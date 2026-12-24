// COMPANY BRAIN · F1 — reading a person's own words about a decision. NO MODEL, no I/O, no imports
// (the browser imports this file too, so suggestions appear while the person types).
//
// Two things, and both are SUGGESTIONS a person must confirm:
//   suggestReasons      "too small for us" → offer the `too_small` chip. Only a chip the person
//                       clicks becomes a reason. Unconfirmed text stays a note nobody counts.
//   brainCorrectionsIn  "we never sell to hospitals" → offer a pre-filled Company Brain change
//                       (an exclusion, or the target company size). Saving it goes through the
//                       normal memory write and its conflict confirmation: this is the only route
//                       from words to an exclusion, and it is the person's own statement.
// Nothing here turns a correlation, or a phrase, into a fact.

export type LexiconOutcome = "accepted" | "rejected" | "either";

/** Phrase → reason, with the decision outcome the reason can explain (tested against FEEDBACK_REASONS). */
export const REASON_PHRASES: ReadonlyArray<{ reason: string; outcome: LexiconOutcome; re: RegExp }> = [
  { reason: "too_small", outcome: "rejected", re: /\b(too (small|tiny)|not big enough|too few (people|employees|staff)|(under|fewer than|less than) \d+ (people|employees|staff))\b/i },
  { reason: "too_large", outcome: "rejected", re: /\b(too (big|large)|too many (people|employees)|(over|more than) \d+ (people|employees|staff))\b/i },
  { reason: "wrong_location", outcome: "rejected", re: /\b(wrong (location|region|country|state|city|area|place|territory)|not in our (region|area|territory|market|country|state)|outside (of )?our (region|area|territory|market|country)|too far( away)?)\b/i },
  { reason: "wrong_industry", outcome: "rejected", re: /\b(wrong (industry|sector|vertical)|not (in )?our (industry|sector|vertical)|don'?t (sell to|work with|serve) (that|this) (industry|sector|vertical))\b/i },
  { reason: "wrong_buyer", outcome: "rejected", re: /\b(wrong (buyer|role|title|persona)|not the (decision[- ]maker|buyer|right role))\b/i },
  { reason: "no_trigger", outcome: "rejected", re: /\b(no (reason|need) to buy|no (trigger|buying signal|signal)|nothing (is )?happening)\b/i },
  { reason: "stale_trigger", outcome: "rejected", re: /\b(old news|(signal|trigger|news) is (too )?old|stale|out of date)\b/i },
  { reason: "poor_product_fit", outcome: "rejected", re: /\b(not a (good )?fit for (our|the) (product|service|solution)|(doesn'?t|does not|won'?t) need (our|the|this) (product|service|tool)|already (have|use) (a|another) (competitor|solution|tool|vendor))\b/i },
  { reason: "not_now", outcome: "rejected", re: /\b(not now|bad timing|maybe later|next (quarter|year)|too early|revisit later)\b/i },
  { reason: "already_customer", outcome: "either", re: /\balready (a |our )?(customer|client)\b/i },
  { reason: "already_contacted", outcome: "either", re: /\balready (contacted|reached out|spoke|talked|emailed|called)\b/i },
  { reason: "duplicate", outcome: "either", re: /\b(duplicate|already (seen|listed|on (the|our) list))\b/i },
  { reason: "wrong_contact", outcome: "either", re: /\b(wrong (contact|person|email))\b/i },
  { reason: "bad_data", outcome: "either", re: /\b((bad|wrong|incorrect|outdated) (data|info|information|details)|(company|business|they) (is |are |has |have )?(closed down|shut down|gone)|out of business)\b/i },
  { reason: "right_industry", outcome: "accepted", re: /\b((right|perfect|great|ideal) (industry|sector|vertical))\b/i },
  { reason: "right_location", outcome: "accepted", re: /\b((right|perfect|great|good|ideal) (location|region|area|territory)|in our (territory|region|area))\b/i },
  { reason: "right_size", outcome: "accepted", re: /\b((right|perfect|good|ideal) size)\b/i },
  { reason: "strong_trigger", outcome: "accepted", re: /\b(just (raised|opened|hired|announced|expanded|launched)|perfect timing|great timing|(strong|clear) (buying )?signal)\b/i },
  { reason: "strong_product_fit", outcome: "accepted", re: /\b((perfect|great|strong|ideal) (product )?fit)\b/i },
  { reason: "right_buyer", outcome: "accepted", re: /\b(right (buyer|decision[- ]maker|role|persona))\b/i },
];

/** Chips to OFFER for this note (never applied without a click). At most 4, in lexicon order. */
export function suggestReasons(note: string | null | undefined, outcome: "accepted" | "rejected"): string[] {
  const t = (note ?? "").slice(0, 280);
  if (!t.trim()) return [];
  const out: string[] = [];
  for (const p of REASON_PHRASES) {
    if ((p.outcome === "either" || p.outcome === outcome) && p.re.test(t) && !out.includes(p.reason)) out.push(p.reason);
  }
  return out.slice(0, 4);
}

export interface BrainCorrection {
  /** The Company Brain "add" kind the existing memory write already understands. */
  add_kind: "exclude_industry" | "exclude_geography" | "company_size";
  value: string;
  /** What the person is asked to confirm. */
  label: string;
}

const tidy = (s: string) => s.replace(/\b(companies|businesses|firms|organi[sz]ations|anymore|any more|at all)\b/gi, "").replace(/[.,;!?]+$/, "").replace(/\s+/g, " ").trim();

/** Statements about the Brain itself, offered as a pre-filled change the person can save or ignore. */
export function brainCorrectionsIn(note: string | null | undefined): BrainCorrection[] {
  const t = (note ?? "").slice(0, 280);
  const out: BrainCorrection[] = [];
  const ind = t.match(/\bwe (?:never|don'?t|do not|won'?t) (?:sell|market|work|go) (?:to|with|after) ([a-z][a-z &/-]{2,40}?)(?:[.,;!?]|$| because| since| as | in )/i);
  if (ind) {
    const v = tidy(ind[1]);
    if (v && !/^(them|this|that|these|those|it|him|her|people|anyone|small|large|big)$/i.test(v)) {
      out.push({ add_kind: "exclude_industry", value: v.replace(/^./, (c) => c.toUpperCase()), label: `Never target ${v}` });
    }
  }
  const geo = t.match(/\bwe (?:never|don'?t|do not|won'?t) (?:sell|work|operate) in ([A-Z][A-Za-z .-]{2,40}?)(?:[.,;!?]|$| because| since)/);
  if (geo) { const v = tidy(geo[1]); if (v) out.push({ add_kind: "exclude_geography", value: v, label: `Never target ${v}` }); }
  const size = t.match(/\b(?:our )?(?:target|ideal|sweet spot|focus)(?: customer| company)?(?: size)? (?:is|are) (\d{1,6})\s*(?:-|–|to)\s*(\d{1,6})\s*(?:employees|people|staff)\b/i);
  if (size && Number(size[1]) < Number(size[2])) out.push({ add_kind: "company_size", value: `${Number(size[1])}-${Number(size[2])}`, label: `Target companies with ${Number(size[1])}–${Number(size[2])} employees` });
  return out;
}
