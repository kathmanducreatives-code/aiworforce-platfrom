// One line of real work under each agent's name on the Overview. Pure. A source that could not be read says so.
import type { AgentStatus } from '../agent3d/agentStatus.ts';
import type { PublicAgentId } from '../../config/agentRegistry.ts';

export interface TeamFacts {
  briefDate: string | null; briefsRead: boolean;
  funnel: { discovered: number; qualified: number } | null;
  signals: { total: number; verified: number; capped: boolean } | null;
  drafts: number | null;
}
const UNREAD = 'Records could not be read';
const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;

export function teamLine(id: PublicAgentId, status: AgentStatus | null, f: TeamFacts): string {
  // Live work, or something in its way, comes before what is on record.
  if (status && !['ready', 'unknown'].includes(status.tone)) return status.reason;
  switch (id) {
    case 'orion': return !f.briefsRead ? UNREAD : f.briefDate ? `Last brief ${f.briefDate}` : 'No brief yet';
    case 'atlas': return !f.funnel ? UNREAD : f.funnel.discovered ? `${n(f.funnel.discovered, 'company', 'companies')}, ${f.funnel.qualified} qualified` : 'No companies yet';
    case 'lisa': return !f.signals ? UNREAD : f.signals.total ? `${n(f.signals.total, 'signal', 'signals').replace(' ', f.signals.capped ? '+ ' : ' ')}, ${f.signals.verified} verified` : 'No signals yet';
    case 'lyra': return f.drafts === null ? UNREAD : f.drafts ? n(f.drafts, 'draft', 'drafts') : 'No drafts yet';
    default: return '';
  }
}
