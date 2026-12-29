import { lookupPublicAgent } from '@/config/agentRegistry';
import type { ProfiledAgentId } from '@/config/agentProfiles';
import { usePremiumDashboardData } from '@/components/dashboard/v2/usePremiumDashboardData';

type Stat = { label: string; value: string };
const LOADING = '…';
const UNREAD = '—';

/**
 * Three live numbers from the records the Overview already reads. Mounted only while a profile is open; it only
 * reads, and never starts work. A source that is loading or could not be read says so instead of showing zero.
 */
export default function AgentProfileStats({ id, recordIds }: { id: ProfiledAgentId; recordIds: readonly string[] }) {
  const data = usePremiumDashboardData();
  const mine = data.approvals.filter((a) => {
    if (id === 'orion') return true; // Orion gathers every decision for the person
    if (a.agent_id) return recordIds.includes(a.agent_id);
    return lookupPublicAgent(a.title?.split(/[\s:,]/)[0])?.id === id; // older rows only name the agent in the title
  });
  const waiting: Stat = { label: 'Waiting on you', value: data.approvalsLoading ? LOADING : data.approvalsError ? UNREAD : String(mine.length) };
  const lead = (n: number | undefined) => (data.leads.isError ? UNREAD : n === undefined ? LOADING : String(n));
  const signal = (n: number | undefined, capped = false) => (data.signalFeed.loading ? LOADING : n === undefined ? UNREAD : `${n}${capped ? '+' : ''}`);

  const stats: Record<ProfiledAgentId, Stat[]> = {
    orion: [
      waiting,
      { label: 'Active workflows', value: data.plansLoading ? LOADING : data.plansError ? UNREAD : String(data.workflows.active) },
      { label: 'Latest brief', value: data.briefs.isError ? UNREAD : data.briefs.isLoading ? LOADING : !data.latestBrief ? 'None yet' : data.brief === 'current' ? 'Current' : 'Out of date' },
    ],
    atlas: [{ label: 'Companies found', value: lead(data.funnel?.discovered) }, { label: 'Qualified', value: lead(data.funnel?.qualified) }, waiting],
    lisa: [
      { label: 'Signals recorded', value: signal(data.signals?.total, data.signals?.capped) },
      { label: 'Verified', value: signal(data.signals?.verified, data.signals?.capped) },
      waiting,
    ],
    lyra: [
      { label: 'Outreach drafts', value: signal(data.signals ? data.signalFeed.drafts?.length ?? 0 : undefined) },
      { label: 'Content drafts', value: signal(data.signals ? (data.signalFeed.savedOutputs ?? []).filter((o: { type?: string | null }) => /content|post/i.test(o.type ?? '')).length : undefined) },
      waiting,
    ],
  };
  return (
    <dl className="agent-profile__stats">
      {stats[id].map((s) => <div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}
    </dl>
  );
}
