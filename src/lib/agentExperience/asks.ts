// "ASK ATLAS ABOUT THIS": the question each department page prepares about the record on screen.
//
// A prepared ask only fills the composer of that specialist's own page (hooks/useAskAgent). The person reads it,
// changes it and sends it. What the specialist is told is what the message says, because the chat cannot look a
// single company or figure up; the one exception is a signal, whose id the server checks (`about`).
//
// Each question is one the specialist can really answer in chat: Atlas plans a qualification, Orion weighs, Lisa
// explains recorded evidence, Lyra writes. None of them starts a search.
//
// Pure: no React, no network, no `@/` value imports (tests/frontend/departmentAsks.test.ts).
import type { DraftAbout } from '../chat/composerDraft.ts';
import { agentExperience, type BrainLike, type SpecialistId } from './experience.ts';
import { NO_RECORDS } from './records.ts';

export interface PreparedAsk { agent: SpecialistId; text: string; about?: Omit<DraftAbout, 'agent'> }

const NAME = 140;
/** Words from a record, inside a sentence. An "@" would address another agent, so it is dropped. */
const plain = (s: string | null | undefined, max = 180): string => {
  const t = (s ?? '').replace(/@/g, '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1), at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s.,;:–—-]+$/, '')}…`;
};
const bare = (s: string | null | undefined, max?: number) => plain(s, max).replace(/[.;,:\s]+$/, '');
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** One of the specialist's own suggestions, asked from another page. */
export function askStarter(agent: SpecialistId, id: string, brain: BrainLike | null): PreparedAsk {
  const s = agentExperience(agent)!.starters(brain, NO_RECORDS);
  return { agent, text: (s.find((x) => x.id === id) ?? s[0]).prompt };
}

// ---------- companies ----------

export interface CompanyAsk {
  name: string;
  /** what is recorded, and whether only a source reported it */
  facts: { label: string; value: string; reported: boolean }[];
  /** requirements no evidence has settled */
  open: string[];
  verification: string;
  decision: string;
  /** a dated reason to contact them, when one is recorded */
  timing: string | null;
}

const recorded = (c: CompanyAsk) => (c.facts.length
  ? ` Recorded: ${c.facts.map((f) => `${f.label.toLowerCase()} ${bare(f.value, 80)}${f.reported ? ' (reported, not verified)' : ''}`).join('; ')}.`
  : ' No company facts are recorded.');

export function askCompany(agent: 'atlas' | 'orion', c: CompanyAsk): PreparedAsk {
  const name = bare(c.name, NAME);
  if (agent === 'orion') {
    return { agent, text: `Is ${name} worth approaching now?${recorded(c)} Decision so far: ${c.decision.toLowerCase()}. Verification: ${c.verification.toLowerCase()}${c.open.length ? `, with ${list(c.open)} still open` : ''}. Reason to contact them now: ${bare(c.timing, 160) || 'none recorded'}. Weigh this against our goals and say what is uncertain.` };
  }
  return { agent, text: c.open.length
    ? `What would it take to qualify ${name}?${recorded(c)} Not established yet: ${list(c.open)}. For each gap, say which evidence would settle it and where it would come from.`
    : `How solid is the qualification of ${name}?${recorded(c)} Decision so far: ${c.decision.toLowerCase()}. Verification: ${c.verification.toLowerCase()}. Which of our criteria rests on the weakest evidence, and what would confirm it?` };
}

export const COMPARE_MAX = 6;
export function askCompare(companies: { name: string; decision: string; open: string[] }[]): PreparedAsk {
  const rows = companies.slice(0, COMPARE_MAX).map((c) => `${bare(c.name, NAME)} (${c.decision.toLowerCase()}${c.open.length ? `; not established: ${list(c.open)}` : ''})`);
  return { agent: 'orion', text: `Compare these companies and say which we should approach first, and why: ${rows.join('; ')}. Use only what is already saved, and say what is uncertain.` };
}

// ---------- signals ----------

export interface SignalAsk { id: string; title: string; company: string | null }
const whose = (s: SignalAsk) => (s.company ? ` (${bare(s.company, NAME)})` : '');
const aboutSignal = (s: SignalAsk, metadata: Record<string, unknown> = {}, actionSource?: string): PreparedAsk['about'] =>
  ({ label: plain(s.title, 60), metadata: { ...metadata, signal_id: s.id }, ...(actionSource ? { actionSource } : {}) });

export const askSignalLisa = (s: SignalAsk): PreparedAsk => ({
  agent: 'lisa', text: `Analyse this recorded signal: “${bare(s.title)}”${whose(s)}. What is verified, what is missing, and what would confirm it?`,
  about: aboutSignal(s, { department: 'lisa', lisa_mode: 'analyze' }, 'signals_lisa'),
});
export const askSignalOrion = (s: SignalAsk): PreparedAsk => ({
  agent: 'orion', text: `How strategically relevant is this recorded signal for us: “${bare(s.title)}”${whose(s)}?`, about: aboutSignal(s),
});
/** `command` and `metadata` are the page's existing "turn into a post" request: the draft keeps its link to the signal. */
export const askSignalLyra = (s: SignalAsk, command: string, metadata: Record<string, unknown>): PreparedAsk => ({
  agent: 'lyra', text: command.replace(/@/g, ''), about: aboutSignal(s, metadata, 'signal_feed_action'),
});

// ---------- intelligence ----------

export function askStory(s: { company: string | null; headline: string; why: string | null; verified: boolean | null }, briefDate: string | null): PreparedAsk {
  const what = s.company && !s.headline.includes(s.company) ? `${bare(s.company, NAME)}: ${bare(s.headline)}` : bare(s.headline);
  return { agent: 'orion', text: `Explain this point from your brief${briefDate ? ` of ${briefDate}` : ''}: “${what}”.${s.why ? ` Your reason was: “${bare(s.why, 220)}”.` : ''}${s.verified === false ? ' The signal behind it is not verified.' : ''} What evidence supports it, what is uncertain, and what should I do first?` };
}

/** Only figures that were read: one still loading or that failed is named as unknown, never as zero. */
export function askFigures(title: string, figures: { label: string; value: string | null; note?: string | null }[], period: string | null): PreparedAsk {
  const known = figures.filter((f) => f.value !== null), unread = figures.filter((f) => f.value === null);
  const said = known.map((f) => `${f.label.toLowerCase()} ${f.value}${f.note ? ` (${bare(f.note, 60)})` : ''}`).join('; ');
  return { agent: 'orion', text: `Looking at my ${title.toLowerCase()}${period ? ` for ${period}` : ''}: ${said || 'nothing could be read'}.${unread.length ? ` Not known: ${list(unread.map((f) => f.label.toLowerCase()))}.` : ''} What stands out, and what should I do about it?` };
}

export function askBrain(gaps: string[]): PreparedAsk {
  return { agent: 'orion', text: gaps.length
    ? `Which gaps in our Company Brain matter most? Missing or incomplete: ${list(gaps.map((g) => bare(g, 60).toLowerCase()))}. Say which to fill first, and what each one would improve.`
    : 'Which parts of our Company Brain are too vague to act on, and what would make each one sharper?' };
}
