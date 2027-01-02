// What the topic research panel shows, read from the server's answer. PURE and defensive: a field that is missing is never
// guessed, and a link is only shown when it is an https address.

export interface TopicQuestion { terms: string[]; geo: string | null; because: string; serves: string | null }
export interface TopicPlan { approval: string; atMostUsd: number; /** Nothing has to be bought: it is known already. */ free: boolean; testing: boolean }
/** `about`: what a search result suggests ("3 weeks ago"). It is never shown as the date. */
export interface TopicSource { id: string; title: string; url: string; domain: string; excerpt: string; date: string | null; about: string | null }
export interface MissingFact { fact: string; state: string }

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function readQuestions(answer: unknown): TopicQuestion[] {
  const a = rec(answer);
  // `off` has to be there and say null. An older server that does not know the action shows nothing.
  if (a?.ok !== true || a.off !== null) return [];
  return list(a.questions).flatMap((x) => {
    const q = rec(x), terms = list(q?.terms).filter((t): t is string => typeof t === 'string' && !!t.trim()), because = str(q?.because);
    return terms.length && because ? [{ terms, geo: str(q?.geo), because, serves: str(q?.serves) }] : [];
  });
}

export function readPlan(answer: unknown): TopicPlan | null {
  const p = rec(rec(answer)?.plan), approval = str(p?.approval), usd = p?.at_most_usd;
  if (rec(answer)?.ok !== true || !approval || !/^[0-9a-f]{64}$/.test(approval) || typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return null;
  return { approval, atMostUsd: usd, free: usd === 0, testing: p?.results_for !== 'customer' };
}

export function readRun(answer: unknown): { sources: TopicSource[]; missing: MissingFact[] } | null {
  const a = rec(answer); if (a?.ok !== true || !Array.isArray(a.topics)) return null;
  return {
    sources: a.topics.flatMap((x): TopicSource[] => {
      const t = rec(x), title = str(t?.title), url = str(t?.url), domain = str(t?.domain), on = str(t?.published_on);
      if (!title || !url || !domain || !/^https:\/\/[^\s]+$/.test(url)) return [];
      return [{ id: str(t?.evidence_id) ?? url, title, url, domain, excerpt: str(t?.excerpt) ?? '', date: on && /^\d{4}-\d{2}-\d{2}/.test(on) ? on.slice(0, 10) : null, about: str(t?.published_about) }];
    }),
    missing: list(a.missing).flatMap((x) => { const m = rec(x), fact = str(m?.fact), state = str(m?.state); return fact && state ? [{ fact, state }] : []; }),
  };
}

export const costText = (p: TopicPlan): string => p.free ? 'Free: this was looked up before.' : `Costs at most $${p.atMostUsd < 0.01 ? p.atMostUsd.toFixed(4) : p.atMostUsd.toFixed(2)}.`;
export const dateText = (s: TopicSource): string => s.date ?? (s.about ? `No date given (the search result says ${s.about})` : 'No date given');
/** What goes into the composer. The person changes it before anything is written, and the page is one source, not a fact. */
export const ideaFrom = (s: TopicSource): string => `${s.title}\n\n${s.domain} reports this${s.date ? ` (${s.date})` : ''}. Check it before quoting it: ${s.url}`;
