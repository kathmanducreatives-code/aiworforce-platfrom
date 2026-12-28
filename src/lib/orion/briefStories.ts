// The stored brief, one story per subject. A brief names the same company under priorities, developments,
// opportunities and next steps; the page tells it once: what happened, why it matters, why now, the evidence and
// the next step. Joined by the records they cite, never by guessing. Orion's order is kept; nothing is added.
import { editorialHeadline, factualSummary, headlineWithoutCompany, splitSentences } from '../editorialText';
import type { EvidenceRef, ExecutiveBrief } from './executiveBrief';

/** What the workspace's own signal record says, when it can still be read. */
export interface SignalFacts { headline: string; /** Without the company's name: only for use beside it. */ short: string; happened: string | null; whyItMatters: string | null; whyNow: string | null; verified: boolean }

export interface BriefStory {
  key: string;
  company: string | null;
  /** The event or the item, once. */
  headline: string;
  happened: string | null;
  why: string | null;
  whyNow: string | null;
  /** The date of the newest record behind it. */
  at: string | null;
  evidence: EvidenceRef[];
  /** Null when the signal's record could not be found: not known is not "unverified". */
  verified: boolean | null;
  next: { label: string; route: string } | null;
  /** Orion ranked it or proposed a step for it; the rest is "also recorded". */
  lead: boolean;
}

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const refKey = (e: EvidenceRef) => `${e.table}:${e.id}`;

/** The company as the brief's own title patterns state it ("X: event", "X — event", "Act on X"). */
export function storyCompany(title: string, evidence: readonly EvidenceRef[]): string | null {
  for (const e of evidence) {
    for (const sep of [': ', ' — ']) {
      const cut = title.length - e.title.length - sep.length;
      // With no company on record the brief repeats the event ("event: event"); that is not a name.
      if (cut > 0 && title.endsWith(sep + e.title) && title.slice(0, cut) !== e.title) return title.slice(0, cut);
    }
    // A lead's record is named after the company.
    if (e.kind === 'lead') return e.title;
  }
  return title.match(/^Ask [A-Za-z]+ to research (.+?)(?: \(.*\))?$/)?.[1] ?? null;
}

interface Part { title: string; detail: string | null; why: string | null; evidence: EvidenceRef[]; next: BriefStory['next']; lead: boolean }

export function briefStories(b: ExecutiveBrief, facts: (signalId: string) => SignalFacts | null = () => null): BriefStory[] {
  const part = (title: string, evidence: EvidenceRef[], o: Partial<Part> = {}): Part => ({ title, evidence, detail: null, why: null, next: null, lead: false, ...o });
  const parts: Part[] = [
    // Decisions are shown live, from the approvals themselves.
    ...b.priorities.filter((p) => p.category !== 'decision').map((p) => part(p.title, p.evidence, { why: p.why, lead: true, next: p.action })),
    ...b.market_changes.map((e) => part(e.title, e.evidence, { detail: e.detail })),
    ...b.opportunities.map((e) => part(e.title, e.evidence, { detail: e.detail })),
    ...b.recommended_actions.filter((r) => !r.evidence.some((e) => e.kind === 'approval')).map((r) => part(r.action, r.evidence, { lead: true, ...(r.id.startsWith('R-P') ? {} : { why: r.why, next: { label: r.action, route: r.route } }) })),
  ];

  const groups: { refs: Set<string>; company: string | null; parts: Part[] }[] = [];
  for (const p of parts) {
    const company = storyCompany(p.title, p.evidence), refs = p.evidence.filter((e) => e.kind !== 'brain').map(refKey);
    const g = groups.find((x) => refs.some((r) => x.refs.has(r)) || (!!company && !!x.company && key(x.company) === key(company)));
    if (g) { g.parts.push(p); refs.forEach((r) => g.refs.add(r)); g.company ??= company; } else groups.push({ refs: new Set(refs), company, parts: [p] });
  }

  return groups.map((g) => {
    const evidence = [...new Map(g.parts.flatMap((p) => p.evidence).filter((e) => e.kind !== 'brain').map((e) => [refKey(e), e])).values()];
    const signal = evidence.find((e) => e.kind === 'signal');
    const f = signal ? facts(signal.id) : null;
    const event = signal ? (g.company ? f?.short : f?.headline) ?? headlineWithoutCompany(editorialHeadline(signal.title, { company: g.company }).text, g.company) : null;
    const first = g.parts[0];
    const headline = event ?? (evidence.some((e) => e.kind === 'lead') && g.company ? 'Already in your Lead Library' : first.title);
    const says = (s: string | null | undefined): string | null => {
      const t = s ? factualSummary(s, { headline: signal?.title ?? headline, max: 2 })?.text ?? null : null;
      return t && key(t) !== key(headline) ? t : null;
    };
    const detail = g.parts.map((p) => p.detail).find(Boolean) ?? null;
    // Orion's own reasoning first. A step's "why" that only restates the headline is not a reason.
    const reasons = g.parts.map((p) => p.why).filter((w): w is string => !!w).map((w) => (signal ? w.replace(signal.title, '').replace(/^[\s.:—-]+/, '') : w).replace(/It is not in your Lead Library yet\.\s*/, '')).filter((w) => w.length > 12);
    const step = g.parts.find((p) => p.next && /^(Ask|Verify|Review|Find)/.test(p.next.label))?.next ?? g.parts.find((p) => p.next)?.next ?? null;
    const said = reasons[0] ?? f?.whyItMatters ?? null, why = said && said[0].toUpperCase() + said.slice(1);
    const happened = signal ? says(f?.happened) ?? says(detail) : detail && !/^Next:/.test(detail) && key(detail) !== key(headline) ? detail : null;
    return {
      key: [...g.refs][0] ?? first.title, company: g.company, headline,
      happened: happened && why && key(why).includes(key(happened)) ? null : happened, why, whyNow: f?.whyNow ?? null,
      at: evidence.map((e) => e.occurred_at).filter((x): x is string => !!x).sort().pop() ?? null,
      evidence, verified: f ? f.verified : null, next: step, lead: g.parts.some((p) => p.lead),
    };
  });
}

const HEADLINE_MAX = 88;
/**
 * One line for the page. Orion's own first sentence when it is short enough to be one; otherwise the companies
 * Orion ranked, by name. `body` is then what is left of the summary, so nothing is said twice.
 */
export function briefHeadline(b: ExecutiveBrief, stories: readonly BriefStory[]): { headline: string; body: string } {
  const sentences = splitSentences(b.summary.trim());
  if (sentences.length > 1 && sentences[0].length <= HEADLINE_MAX) return { headline: sentences[0], body: sentences.slice(1, 3).join(' ') };
  const body = sentences.slice(0, 2).join(' ');
  const ranked = stories.filter((s) => s.lead && s.company).map((s) => s.company as string);
  const names = ranked.length === 1 ? `${ranked[0]} deserves a closer look.`
    : ranked.length === 2 ? `${ranked[0]} and ${ranked[1]} deserve a closer look.`
      : ranked.length > 2 ? `${ranked[0]}, ${ranked[1]} and ${ranked.length - 2} more deserve a closer look.` : null;
  if (names && names.length <= HEADLINE_MAX + 20) return { headline: names, body };
  return b.priorities[0] ? { headline: b.priorities[0].title, body } : { headline: sentences[0] ?? 'Orion’s brief', body: sentences.slice(1, 3).join(' ') };
}
