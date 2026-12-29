// Stored rows as lines in the records sheet.
import { approvalState, stageReached, taskOutcome, time, type AnalyticsAccount, type AnalyticsApproval, type AnalyticsSignal, type AnalyticsTask, type Bucket, type FitState, type FunnelStage, type ReviewState, type TaskOutcome } from '@/lib/analytics/analyticsModel';
import { planState, WORKFLOW_STATE_LABEL, type PlanLike, type WorkflowState } from '@/lib/dashboard/premiumDashboardModel';
import { lookupPublicAgent } from '@/config/agentRegistry';
import { safeSourceUrl } from '@/lib/orion/executiveBrief';
import type { RecordItem } from './RecordsSheet';
import type { Tone } from './charts';

export const FIT_LABEL: Record<FitState, string> = { qualified: 'Qualified', undecided: 'Not decided yet', watch: 'Partial match', rejected: 'Rejected', archived: 'Archived' };
export const STAGE_LABEL: Record<FunnelStage, string> = { found: 'Accounts found', qualified: 'Qualified', buyer: 'Buyer verified', drafted: 'Message drafted', sent: 'Outreach sent' };
export const REVIEW_LABEL: Record<ReviewState, string> = { actioned: 'Acted on', saved: 'Saved', reviewed: 'Reviewed', ignored: 'Ignored', new: 'Not reviewed yet' };
export const OUTCOME_LABEL: Record<TaskOutcome, string> = { completed: 'Completed', partial: 'Partly completed', failed: 'Failed', stopped: 'Stopped or skipped', stalled: 'Stalled', waiting: 'Waiting for approval', open: 'In progress or queued', other: 'Other' };
export const OUTCOME_TONE: Record<TaskOutcome, Tone> = { completed: 'teal', partial: 'plain', failed: 'red', stopped: 'soft', stalled: 'amber', waiting: 'amber', open: 'faint', other: 'faint' };
export const WORKFLOW_TONE: Record<WorkflowState, Tone> = { completed: 'teal', partial: 'plain', running: 'soft', planned: 'faint', awaiting_approval: 'amber', stalled: 'amber', refused: 'soft', failed: 'red' };

export const day = (iso: string | null | undefined) => (Number.isFinite(time(iso)) ? new Date(time(iso)).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : null);
export const agentName = (id: string | null) => (id && lookupPublicAgent(id)?.name) || 'Not attributed';
export const inBucket = (b: Bucket, iso: string | null | undefined) => { const t = time(iso); return t >= b.start && t < b.end; };

export const signalRecord = (s: AnalyticsSignal): RecordItem => ({ id: s.id, title: s.company && !s.title.includes(s.company) ? `${s.company}: ${s.title}` : s.title, meta: [s.type, day(s.at)], state: s.verified ? { label: 'Verified', tone: 'teal' } : { label: 'Not verified' }, href: safeSourceUrl(s.url) });
export const accountRecord = (a: AnalyticsAccount): RecordItem => ({
  id: a.id, title: a.name, to: `/leads?lead=${encodeURIComponent(a.id)}`, state: { label: FIT_LABEL[a.fit], tone: a.fit === 'qualified' ? 'teal' : undefined },
  meta: [a.detail, a.fit === 'qualified' ? ['Next: find the buyer', 'Next: verify the buyer', 'Next: draft a message', 'Message drafted', 'Outreach sent'][stageReached(a)] : null, a.at && `Added ${day(a.at)}`],
});
export const planRecord = (p: PlanLike, now: number): RecordItem => { const s = planState(p, now); return { id: p.id, title: (p.user_instruction || p.plan_summary || 'Workflow').trim(), to: `/plans/${p.id}`, state: { label: WORKFLOW_STATE_LABEL[s], tone: tone(WORKFLOW_TONE[s]) }, meta: [day(p.created_at)] }; };
export const taskRecord = (t: AnalyticsTask, now: number, instruction?: string | null): RecordItem => { const o = taskOutcome(t, now); return { id: t.id, title: instruction?.trim() || `${agentName(t.agent)}’s task`, to: t.planId ? `/plans/${t.planId}` : undefined, state: { label: OUTCOME_LABEL[o], tone: tone(OUTCOME_TONE[o]) }, meta: [agentName(t.agent), day(t.at)] }; };
export const approvalRecord = (a: AnalyticsApproval): RecordItem => { const s = approvalState(a); return { id: a.id, title: a.title || 'Approval request', to: s === 'waiting' ? '/awaiting-you' : a.planId ? `/plans/${a.planId}` : undefined, state: { label: { waiting: 'Waiting for you', approved: 'Approved', rejected: 'Rejected', other: a.status || 'Unknown' }[s], tone: s === 'waiting' ? 'amber' : s === 'approved' ? 'teal' : undefined }, meta: [a.agent && agentName(a.agent), day(a.at)] }; };
const tone = (t: Tone) => (t === 'teal' || t === 'amber' || t === 'red' ? t : undefined);
