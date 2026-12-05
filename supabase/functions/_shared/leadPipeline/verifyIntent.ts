// "Verify the companies I already have" — read from the words, never from a model, and never a
// new search. A message is a verification request when it asks to verify / check / qualify AND
// points at results that already exist (previous / last / those / the N companies / my leads /
// the discovery). Anything that asks for NEW or MORE companies is not: that is discovery.
//
// The reply this enables (pilot-chat) resolves the workspace's latest lead-pipeline discovery and
// offers a verification PLAN card; nothing is bought until the owner approves that plan.

const VERB = /\b(re-?)?(verify|verifying|verification|validate|qualify|re-?check|double[- ]check|check)\b/i;
const EXISTING = /\b(previous|prior|last|latest|earlier|existing|those|these|them|already|my|the\s+(\d+|ten|five|twenty)|from\s+(my|the)\s+(previous|last|latest)?\s*(discovery|search|run|results?))\b/i;
const OBJECT = /\b(compan(y|ies)|accounts?|leads?|results?|discovery|businesses|prospects?)\b/i;
const NEW_SEARCH = /\b(find|source|discover|search\s+for|get\s+me|look\s+for|more|new|another|additional)\b/i;

export interface VerifyIntent {
  /** True when the words ask to verify results that already exist. */
  verify: boolean;
  /** "the ten companies" → 10, when the user said a number. */
  requestedCount: number | null;
}

const WORD_NUM: Record<string, number> = { five: 5, ten: 10, twenty: 20 };

export function detectVerifyIntent(raw: string): VerifyIntent {
  const text = String(raw ?? "").replace(/@\w+/g, " ").trim();
  const none = { verify: false, requestedCount: null };
  if (!text || text.length > 400) return none;
  if (!VERB.test(text) || !OBJECT.test(text) || !EXISTING.test(text)) return none;
  // "find 10 new companies and verify them" is discovery first.
  const beforeVerb = text.slice(0, text.search(VERB));
  if (NEW_SEARCH.test(beforeVerb) || /\b(new|more|another|additional)\s+(compan|lead|account|prospect)/i.test(text)) return none;
  const n = text.match(/\bthe\s+(\d{1,2}|five|ten|twenty)\b/i)?.[1];
  const requestedCount = n ? (WORD_NUM[n.toLowerCase()] ?? Number(n)) : null;
  return { verify: true, requestedCount: Number.isFinite(requestedCount) ? requestedCount : null };
}
