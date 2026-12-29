// HOW EACH SPECIALIST GREETS YOU, WHAT IT SUGGESTS, AND WHAT IT SHOWS OF ITS OWN WORK.
//
// Identity (name, role, portrait) stays in config/agentRegistry, and what an agent may do in config/agentProfiles.
// Everything here is words chosen from records the app has already read: a starter only fills the composer, and
// nothing is sent, bought or run until the person presses Send. An agent without an entry keeps the general chat.
//
// Pure: no React, no network, no `@/` value imports (tests/frontend/agentExperience.test.ts).
import { type BrainLike, industryNoun, place, withArticle } from '../dashboard/premiumDashboardModel.ts';

export type SpecialistId = 'orion' | 'atlas' | 'lisa' | 'lyra';

/** What the workspace's own records say. `null` means not known (still loading, or could not be read), never zero. */
export interface AgentRecords { found: number | null; qualified: number | null }

export interface Starter {
  id: string;
  /** the part of the specialist's job it belongs to, one word */
  group: string;
  title: string;
  detail: string;
  /** what the composer is filled with */
  prompt: string;
}

/** The small mark on the agent's card: `lit` of `total` records, with the same fact in words. */
export interface AgentMark { total: number; lit: number; text: string }

export interface AgentExperience {
  /** the agent's opening line on a new conversation */
  invitation: string;
  placeholder: string;
  /** the Company Brain facts this specialist works from; empty when the Brain does not have them yet */
  context(brain: BrainLike | null): string[];
  /** said instead when `context` is empty */
  missingContext: string;
  starters(brain: BrainLike | null, records: AgentRecords): Starter[];
  mark(records: AgentRecords): AgentMark | null;
}

const first = (xs: readonly string[] | null | undefined): string | null => (xs ?? []).map((x) => x.trim()).find(Boolean) ?? null;
const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

const atlas: AgentExperience = {
  invitation: 'Tell me who you want to reach. I’ll find the companies, check them against your customer profile and show you the evidence.',
  placeholder: 'Describe the companies or buyers you’re looking for…',
  context: (b) => [first(b?.target_customer?.industries), first(b?.target_customer?.geography), first(b?.buyer_personas)].filter((x): x is string => !!x),
  missingContext: 'Your Company Brain doesn’t say who you sell to yet, so I can’t judge whether a company fits.',
  starters: (b, r) => {
    const industry = first(b?.target_customer?.industries);
    const geo = first(b?.target_customer?.geography);
    const persona = first(b?.buyer_personas);
    const who = `${industry ? industryNoun(industry) : 'companies'}${geo ? ` in ${place(geo)}` : ''}`;
    const buyer = persona ? withArticle(persona) : 'the right buyer';
    const out: Starter[] = [
      { id: 'find', group: 'Find', title: `Find ${who}`, detail: 'You see the plan and its cost first',
        prompt: `Find ${who} that fit our customer profile. Show me the plan and its cost before anything runs.` },
      { id: 'qualify', group: 'Qualify', title: 'Check a company against our profile', detail: 'Each rule met, missed or unknown, with its source',
        prompt: 'Check this company against our customer profile and exclusions, with the evidence for each rule: ' },
      { id: 'buyer', group: 'Buyers', title: `Find ${buyer} at a company`, detail: 'Only people a source can confirm',
        prompt: `Find ${buyer} at this company and show the source that confirms their role: ` },
    ];
    // Offered only when there is something to verify. The server finds the batch; the card it returns waits for a click.
    if (r.found) out.push({ id: 'verify', group: 'Verify', title: 'Verify my last discovery', detail: `${count(r.found, 'company', 'companies')} in your Lead Library`,
      prompt: 'Verify the companies from my previous discovery' });
    return out;
  },
  mark: (r) => (r.found && r.qualified !== null
    ? { total: r.found, lit: Math.min(r.qualified, r.found), text: `${r.qualified.toLocaleString('en-US')} of ${count(r.found, 'company', 'companies')} qualified` }
    : null),
};

const EXPERIENCES: Partial<Record<SpecialistId, AgentExperience>> = { atlas };

/** Keyed by the public id only: a general chat ("pilot") and older slugs keep the general welcome. */
export function agentExperience(id: string | null | undefined): AgentExperience | null {
  return id && Object.prototype.hasOwnProperty.call(EXPERIENCES, id) ? EXPERIENCES[id as SpecialistId] ?? null : null;
}

/** How the mark is drawn: at most `cells` dots, each standing for an equal share of the records. */
export function markDots(mark: Pick<AgentMark, 'total' | 'lit'>, cells = 24): boolean[] {
  const n = Math.min(cells, Math.max(0, mark.total));
  if (!n) return [];
  // a few qualified companies among many still show as one dot, and all lit only when all are
  let lit = Math.round((mark.lit / mark.total) * n);
  if (mark.lit > 0) lit = Math.max(1, lit);
  if (mark.lit < mark.total) lit = Math.min(n - 1, lit);
  const dots = Array<boolean>(n).fill(false);
  // spread evenly over the field, so the eye has something to find
  for (let i = 0; i < lit; i++) dots[Math.floor(((i + 0.5) * n) / lit)] = true;
  return dots;
}
