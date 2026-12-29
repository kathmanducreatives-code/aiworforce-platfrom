// WHO HAS WORKED ON THIS RECORD: the stored steps that carried one signal or company from one specialist to the
// next. A step appears only when a row proves it; a step nobody took is simply absent, and a read that failed is
// said to have failed. Nothing here infers that one step caused another.
//
// Pure: no React, no network, no `@/` value imports (tests/frontend/agentWork.test.ts).
import { visualAgentKey } from '../agent3d/visualState.ts';
import type { SpecialistId } from './experience.ts';

export interface TrailStep {
  key: string;
  /** null: the step is recorded, but not who did it */
  agent: SpecialistId | null;
  what: string;
  /** the record's own words */
  detail: string | null;
  at: string | null;
  route: string | null;
}

const when = (iso: string | null) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? t : Number.MAX_VALUE; };
/** Oldest first; a step stored without a time comes last. */
export const inOrder = <T extends { at: string | null }>(steps: T[]): T[] => steps.sort((a, b) => when(a.at) - when(b.at));
const text = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim() || null;

interface BriefLike { id: string; created_at: string; brief: unknown }
/** Does this brief cite this record? Every place a brief keeps evidence is read, whatever its section. */
function cites(node: unknown, ids: ReadonlySet<string>, depth = 0): boolean {
  if (!node || typeof node !== 'object' || depth > 6) return false;
  if (Array.isArray(node)) return node.some((x) => cites(x, ids, depth + 1));
  const o = node as Record<string, unknown>;
  if (typeof o.table === 'string' && typeof o.id === 'string' && ids.has(o.id)) return true;
  return Object.values(o).some((x) => cites(x, ids, depth + 1));
}
/** The first brief that cited it: that is when it reached ORION. `briefs` newest first. */
function briefStep(briefs: readonly BriefLike[] | null, ids: ReadonlySet<string>): TrailStep[] {
  const b = [...(briefs ?? [])].reverse().find((x) => cites(x.brief, ids));
  return b ? [{ key: `brief:${b.id}`, agent: 'orion', what: 'Used it in a brief', detail: null, at: b.created_at, route: '/dashboard' }] : [];
}

const VERDICT = { qualified: 'Qualified', pending: 'Could not settle every criterion for', rejected: 'Did not qualify' } as const;

export interface SignalTrail {
  signal: { id: string; detectedAt: string | null; company: string | null; standing: string | null };
  /** `decidedAt`, never the lead's last change: that would put the verdict after work it came before */
  atlas: { verdict: keyof typeof VERDICT; decidedAt?: string | null } | null;
  briefs: readonly BriefLike[] | null;
  drafts: readonly { id: string; title: string | null; status: string; body?: string | null; created_at: string; source_signal_id: string | null; agent_slug?: string | null }[] | null;
}
export function signalTrail(t: SignalTrail): TrailStep[] {
  const who = t.signal.company ?? 'the company';
  return inOrder([
    { key: 'signal', agent: 'lisa', what: 'Found this signal', detail: text(t.signal.standing), at: t.signal.detectedAt, route: null },
    ...(t.atlas ? [{ key: 'atlas', agent: 'atlas' as const, what: `${VERDICT[t.atlas.verdict]} ${who}`, detail: null, at: t.atlas.decidedAt ?? null, route: null }] : []),
    ...briefStep(t.briefs, new Set([t.signal.id])),
    ...(t.drafts ?? []).filter((d) => d.source_signal_id === t.signal.id && d.body?.trim()).map((d): TrailStep => ({
      key: `draft:${d.id}`, agent: visualAgentKey(d.agent_slug) === 'lyra' ? 'lyra' : null, what: d.status === 'draft' ? 'Drafted a post from it' : `Wrote a post from it, now ${d.status.replace(/_/g, ' ')}`,
      detail: text(d.title), at: d.created_at, route: `/content?item=${encodeURIComponent(d.id)}`,
    })),
  ]);
}

export interface CompanyTrail {
  /** the lead row a brief would cite; null when there is none */
  leadId: string | null;
  /** the signal the company was handed over from, when one is recorded; `title` null when its row could not be read */
  signal: { id: string; title: string | null; at: string | null } | null;
  verdict: keyof typeof VERDICT | null;
  decidedAt: string | null;
  verifiedAt: string | null;
  researchedAt: string | null;
  briefs: readonly BriefLike[] | null;
  opener: { at: string | null } | null;
}
export function companyTrail(t: CompanyTrail): TrailStep[] {
  // A verification that reached a verdict stores both at one moment: that is one step, not two.
  const oneRun = !!t.verdict && !!t.decidedAt && !!t.verifiedAt && Date.parse(t.decidedAt) === Date.parse(t.verifiedAt);
  return inOrder([
    ...(t.signal ? [{ key: 'signal', agent: 'lisa' as const, what: 'Found the signal it came from', detail: text(t.signal.title), at: t.signal.at, route: `/signals?signal=${encodeURIComponent(t.signal.id)}` }] : []),
    ...(t.verdict && t.decidedAt ? [{ key: 'decided', agent: 'atlas' as const, what: t.verdict === 'pending' ? 'Checked it, with criteria still open' : t.verdict === 'qualified' ? 'Qualified it against your criteria' : 'Checked it: it does not qualify', detail: oneRun ? 'Company verification' : null, at: t.decidedAt, route: null }] : []),
    ...(t.verifiedAt && !oneRun ? [{ key: 'verified', agent: 'atlas' as const, what: 'Ran the company verification', detail: null, at: t.verifiedAt, route: null }] : []),
    ...(t.researchedAt ? [{ key: 'researched', agent: 'atlas' as const, what: 'Researched the company', detail: null, at: t.researchedAt, route: null }] : []),
    ...(t.leadId ? briefStep(t.briefs, new Set([t.leadId])) : []),
    ...(t.opener ? [{ key: 'opener', agent: null, what: 'First message drafted', detail: 'Not sent', at: t.opener.at, route: null }] : []),
  ]);
}

/** One line for a screen reader or a summary: who, in order, each once. */
export const trailAgents = (steps: readonly TrailStep[]): SpecialistId[] => [...new Set(steps.flatMap((s) => (s.agent ? [s.agent] : [])))];
