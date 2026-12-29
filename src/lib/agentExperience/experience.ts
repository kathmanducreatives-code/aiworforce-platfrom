// HOW EACH SPECIALIST GREETS YOU, WHAT IT SUGGESTS, AND WHAT IT SHOWS OF ITS OWN WORK.
//
// Identity (name, role, portrait) stays in config/agentRegistry, and what an agent may do in config/agentProfiles.
// Everything here is words chosen from records the app has already read: a starter only fills the composer, and
// nothing is sent, bought or run until the person presses Send. An agent without an entry keeps the general chat.
//
// Pure: no React, no network, no `@/` value imports (tests/frontend/agentExperience.test.ts).
import { type BrainLike as DashboardBrain, industryNoun, place, withArticle } from '../dashboard/premiumDashboardModel.ts';
import type { AgentRecords } from './records.ts';

export type SpecialistId = 'orion' | 'atlas' | 'lisa' | 'lyra';

export type { AgentRecords } from './records.ts';

export type BrainLike = DashboardBrain & { positioning?: { promise?: string | null } | null };

export interface Starter {
  id: string;
  /** the part of the specialist's job it belongs to, one word */
  group: string;
  title: string;
  detail: string;
  /** what the composer is filled with */
  prompt: string;
}

/**
 * The small mark on the agent's card: its own way of drawing the records it works with, and the same fact in words.
 *   field: a dot per company, qualified ones lit (Atlas)
 *   ranks: a bar per priority, in order, as long as ORION is confident; the first is lit while the brief is current
 *   days:  a column per day, verified signals lit; a day that was not read is left out (Lisa)
 *   lines: a line per draft, as long as the text (Lyra)
 */
export type AgentMark = { text: string } & (
  | { kind: 'field'; total: number; lit: number }
  | { kind: 'ranks'; ranks: number[]; lit: boolean }
  | { kind: 'days'; days: { count: number; verified: number; known: boolean }[] }
  | { kind: 'lines'; lines: number[] }
);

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
    ? { kind: 'field', total: r.found, lit: Math.min(r.qualified, r.found), text: `${r.qualified.toLocaleString('en-US')} of ${count(r.found, 'company', 'companies')} qualified` }
    : null),
};

const lower = (s: string) => { const w = s.trim().split(/\s+/)[0] ?? ''; return (w.match(/[A-Z]/g) ?? []).length >= 2 ? s.trim() : s.trim().charAt(0).toLowerCase() + s.trim().slice(1); };
/** A record's own title inside a sentence, never cut in the prompt, only in what is shown. */
const quoted = (s: string, max = 54) => `“${s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s}”`;

const orion: AgentExperience = {
  invitation: 'Ask me what matters and why. I weigh what the team has found against your goals, and tell you what I’d do first.',
  placeholder: 'Ask what to prioritise, or what a result means…',
  context: (b) => [b?.company?.name?.trim(), first(b?.target_customer?.industries), first(b?.target_customer?.geography)].filter((x): x is string => !!x),
  missingContext: 'Your Company Brain is still empty, so I can’t weigh anything against your business yet.',
  starters: (_b, r) => {
    const out: Starter[] = [
      { id: 'focus', group: 'Focus', title: 'What should I focus on this week?', detail: 'Ranked from what your team has recorded',
        prompt: 'What should I focus on this week, in order, and what evidence is each one based on?' },
    ];
    if (r.approvals) out.push({ id: 'decide', group: 'Decide', title: r.approvals === 1 ? 'Explain the decision waiting for me' : `Explain the ${r.approvals} decisions waiting for me`, detail: 'What each one does and costs',
      prompt: 'Explain each decision waiting for my approval: what it would do, what it could cost and what you recommend.' });
    if (r.brief?.top) out.push({ id: 'explain', group: 'Explain', title: 'Explain your top priority', detail: quoted(r.brief.top),
      prompt: `You ranked “${r.brief.top}” first. What evidence supports that, and what is still uncertain?` });
    if (r.qualified && r.qualified > 1) out.push({ id: 'compare', group: 'Compare', title: 'Which qualified company comes first?', detail: `${count(r.qualified, 'qualified company', 'qualified companies')} in your Lead Library`,
      prompt: 'Compare our qualified companies using what is already saved. Which should we approach first, and why?' });
    out.push({ id: 'team', group: 'Team', title: 'What has the team been working on?', detail: 'Finished, running and stopped work',
      prompt: 'What has each agent been working on this week, and did anything fail or stop?' });
    return out.slice(0, 4);
  },
  mark: ({ brief }) => (brief?.ranks.length
    ? { kind: 'ranks', ranks: brief.ranks, lit: brief.current, text: `${brief.current ? 'Latest brief' : 'Older brief'}: ${count(brief.ranks.length, 'priority', 'priorities')}` }
    : null),
};

const lisa: AgentExperience = {
  invitation: 'I watch your market and tell you what changed, how well it’s confirmed, and why it matters to you.',
  placeholder: 'Ask what changed, or name a company to watch…',
  context: (b) => [first(b?.triggers), first(b?.competitors), first(b?.target_customer?.industries)].filter((x): x is string => !!x),
  missingContext: 'Your Company Brain doesn’t name any competitors or buying signals yet, so I can’t judge what matters to you.',
  starters: (b, r) => {
    const industry = first(b?.target_customer?.industries);
    const geo = first(b?.target_customer?.geography);
    const competitor = first(b?.competitors);
    const out: Starter[] = [];
    if (r.signals?.total) {
      out.push({ id: 'changes', group: 'Changes', title: 'What changed recently?', detail: `${r.signals.capped ? 'More than ' : ''}${count(r.signals.total, 'signal', 'signals')} on record, ${r.signals.verified.toLocaleString('en-US')} verified`,
        prompt: 'What changed in our market recently? Use the signals already recorded, and separate what is verified from what is not.' });
      if (r.signals.latest) out.push({ id: 'investigate', group: 'Explain', title: 'Explain the latest verified signal', detail: quoted(r.signals.latest),
        prompt: `Explain this signal: “${r.signals.latest}”. What happened, how well is it confirmed, and why would it matter to us?` });
    }
    if (competitor) out.push({ id: 'watch', group: 'Watch', title: `Watch ${competitor} for changes`, detail: 'A monitoring plan for you to approve',
      prompt: `Monitor ${competitor} for product launches, funding, hiring and leadership changes. Save it as a draft for me to approve.` });
    out.push({ id: 'scan', group: 'Look', title: 'Look for new announcements', detail: 'You see the plan and its cost first',
      prompt: `Look for new expansion, funding and leadership announcements among ${industry ? industryNoun(industry) : 'companies like our customers'}${geo ? ` in ${place(geo)}` : ''}. Show me the plan and its cost before anything runs.` });
    return out;
  },
  mark: ({ signals }) => {
    if (!signals) return null;
    const n = signals.week.reduce((t, d) => t + d.count, 0), v = signals.week.reduce((t, d) => t + d.verified, 0);
    if (!n) return null;
    // the read stopped inside the week: what is counted is a lower bound, and says so
    const more = signals.week.some((d) => !d.known || d.partial) ? '+' : '';
    return { kind: 'days', days: signals.week.map(({ count: c, verified, known }) => ({ count: c, verified, known })), text: `${n}${more} ${n === 1 && !more ? 'signal' : 'signals'} this week, ${v}${more} verified` };
  },
};

const lyra: AgentExperience = {
  invitation: 'Give me a thought and who it’s for. I’ll shape it in your voice and leave a draft for you to change or approve.',
  placeholder: 'What would you like to say, and to whom?',
  context: (b) => [first(b?.content_angles), first(b?.buyer_personas), b?.positioning?.promise?.trim()].filter((x): x is string => !!x && x.length <= 60),
  missingContext: 'Your Company Brain doesn’t say what you want to be known for yet, so my drafts will sound general.',
  starters: (b, r) => {
    const angle = first(b?.content_angles);
    const persona = first(b?.buyer_personas);
    const out: Starter[] = [
      { id: 'write', group: 'Write', title: angle ? `Write a post about ${lower(angle)}` : 'Write a LinkedIn post', detail: 'Saved as a draft, never published',
        prompt: angle ? `Write a LinkedIn post about ${lower(angle)}${persona ? ` for ${withArticle(persona)}` : ''}.` : 'Write a LinkedIn post about ' },
      { id: 'ideas', group: 'Ideas', title: 'Suggest three things to write about', detail: 'Each one tied to a signal or your Company Brain',
        prompt: 'Suggest three LinkedIn post topics from our recorded signals and Company Brain, and say what each one is based on.' },
    ];
    if (r.drafts?.latest) out.push({ id: 'again', group: 'Rework', title: 'Write my latest draft again', detail: quoted(r.drafts.latest),
      prompt: 'Regenerate that latest LinkedIn post draft with a fresh version.' });
    if (r.buyerReady) out.push({ id: 'outreach', group: 'Reach out', title: `Draft outreach to ${count(r.buyerReady, 'verified buyer', 'verified buyers')}`, detail: 'Nothing is sent without your approval',
      prompt: 'Draft outreach for my leads that have a verified buyer. Keep every message as a draft for me to approve.' });
    return out;
  },
  mark: ({ drafts }) => (drafts?.lines.length ? { kind: 'lines', lines: drafts.lines, text: `${count(drafts.lines.length, 'draft', 'drafts')} ready to review` } : null),
};

const EXPERIENCES: Readonly<Record<SpecialistId, AgentExperience>> = { orion, atlas, lisa, lyra };

/** Keyed by the public id only: a general chat ("pilot") and older slugs keep the general welcome. */
export function agentExperience(id: string | null | undefined): AgentExperience | null {
  return id && Object.prototype.hasOwnProperty.call(EXPERIENCES, id) ? EXPERIENCES[id as SpecialistId] : null;
}

/** How the mark is drawn: at most `cells` dots, each standing for an equal share of the records. */
export function markDots(mark: { total: number; lit: number }, cells = 24): boolean[] {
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
