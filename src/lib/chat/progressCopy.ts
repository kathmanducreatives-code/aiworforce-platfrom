/**
 * Human, workforce-flavoured progress strings shown under the active
 * execution card. Rotating copy keeps the UI feeling alive while waiting
 * on backend work, but the rotation is always scoped to a known workflow
 * stage — never invented progress.
 */

export type WorkflowStageKey =
  | 'general'
  | 'lead_sourcing'
  | 'decision_makers'
  | 'enrichment'
  | 'outreach'
  | 'content'
  | 'long_running';

export const PROGRESS_COPY: Record<WorkflowStageKey, string[]> = {
  general: [
    'Orion is preparing the workflow…',
    'Orion is assigning the right agents…',
    'Checking your Company Brain…',
    'Building the execution plan…',
  ],
  lead_sourcing: [
    'Atlas is turning your request into a search strategy…',
    'Atlas is preparing the Apify input…',
    'Atlas is checking hiring signals…',
    'Atlas is reviewing raw results…',
    'Atlas is rejecting weak matches…',
    'Atlas is ranking accepted accounts…',
    'Orion is preparing the Workbench view…',
  ],
  decision_makers: [
    'Atlas is checking company context…',
    'Atlas is searching for verified decision-makers…',
    'Atlas is matching contacts back to accounts…',
    'Atlas is rejecting low-confidence contacts…',
    'Orion is updating contact status…',
  ],
  enrichment: [
    'Atlas is checking available company domains…',
    'Atlas is reading company websites…',
    'Atlas is extracting positioning and pain points…',
    'Atlas is prioritizing useful context…',
    'Lyra is preparing the summary…',
  ],
  outreach: [
    'Lyra is preparing draft-only outreach…',
    'Lyra is matching the message to your brand voice…',
    'Lyra is checking approval rules…',
    'Orion is sending drafts to Awaiting You…',
  ],
  content: [
    'Lyra is shaping the first draft…',
    'Lyra is matching your founder voice…',
    'Lyra is turning signals into a post angle…',
    'Orion is preparing the draft for review…',
  ],
  long_running: [
    'Still working — this can take a little longer when external tools are involved.',
  ],
};

/** Infer the workflow stage from a task description and/or agent slug. */
export function inferStage(input: {
  agentSlug?: string | null;
  description?: string | null;
  toolName?: string | null;
}): WorkflowStageKey {
  const desc = (input.description ?? '').toLowerCase();
  const tool = (input.toolName ?? '').toLowerCase();
  const slug = (input.agentSlug ?? '').toLowerCase();

  if (slug === 'penn' || /outreach|draft|email/.test(desc)) return 'outreach';
  if (slug === 'scribe' || /post|content|article/.test(desc)) return 'content';
  if (slug === 'hawk' || /enrich|website|firecrawl|scrape/.test(desc) || /firecrawl|scrape/.test(tool)) return 'enrichment';
  if (/decision[- ]?maker|contact/.test(desc)) return 'decision_makers';
  if (slug === 'scout' || /lead|account|company|apify/.test(desc) || /apify|search/.test(tool)) return 'lead_sourcing';
  if (slug === 'aria' || /rank|score/.test(desc)) return 'lead_sourcing';
  return 'general';
}

/** Pick the rotating line for a given stage and rotation tick. */
export function pickProgressLine(stage: WorkflowStageKey, tick: number): string {
  const lines = PROGRESS_COPY[stage] ?? PROGRESS_COPY.general;
  if (lines.length === 0) return PROGRESS_COPY.general[0];
  const i = ((tick % lines.length) + lines.length) % lines.length;
  return lines[i];
}
