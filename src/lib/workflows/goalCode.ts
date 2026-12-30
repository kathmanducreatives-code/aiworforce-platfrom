// The first goal is saved in the words the person chose, because agents read it.
// Recommendations are keyed by code, so the words are matched to one here. Unknown
// words match nothing and get the general recommendation, as before.
const CODES: Record<string, string> = {
  'find qualified leads': 'find_leads',
  'draft outreach': 'draft_outreach',
  'create content': 'create_content',
  'watch the market': 'track_competitors',
  // The earlier setup's wording, still stored in existing Brains.
  'find qualified companies': 'find_leads',
  'improve outbound': 'draft_outreach',
  'detect buying signals': 'track_competitors',
  'build a repeatable gtm system': 'organize_founder_ops',
};

export function goalCode(goal: unknown): string {
  const g = typeof goal === 'string' ? goal.trim().toLowerCase() : '';
  return CODES[g] ?? g;
}
