// ONE STATUS LANGUAGE FOR AN AGENT, everywhere it is shown.
//
//   AgentVisualState (what the backend proves)  +  whether the live read worked  →  AgentStatus
//
// "Ready" is a claim: the live read succeeded and nothing is running, waiting or blocked. When the read
// failed, the honest answer is "Unknown" — never a green dot. Nothing here invents availability:
// there is no presence/heartbeat source for agents, so there is no "Offline" derived from silence.
// PURE — no React, no network.

import type { AgentVisualState } from './visualState';

export type AgentStatusTone = 'ready' | 'working' | 'attention' | 'done' | 'failed' | 'blocked' | 'unknown' | 'offline';

export interface AgentStatus {
  tone: AgentStatusTone;
  label: string;
  /** plain-language reason for a tooltip / screen reader */
  reason: string;
}

export const AGENT_STATUS_LABEL: Readonly<Record<AgentStatusTone, string>> = {
  ready: 'Ready',
  working: 'Working',
  attention: 'Needs you',
  done: 'Completed',
  failed: 'Failed',
  blocked: 'Blocked',
  unknown: 'Unknown',
  offline: 'Unavailable',
};

/**
 * @param live  'loading' while the first read is in flight, 'failed' when it failed, 'ok' once it succeeded.
 */
export function agentStatusOf(state: AgentVisualState | null | undefined, live: 'loading' | 'ok' | 'failed'): AgentStatus | null {
  if (live === 'loading') return null;
  if (live === 'failed' || !state) return { tone: 'unknown', label: AGENT_STATUS_LABEL.unknown, reason: 'Live status could not be read' };
  switch (state.base) {
    case 'working': return { tone: 'working', label: AGENT_STATUS_LABEL.working, reason: state.reason };
    case 'thinking': return { tone: 'working', label: 'Thinking', reason: state.reason };
    case 'awaiting': return { tone: 'attention', label: AGENT_STATUS_LABEL.attention, reason: state.reason };
    case 'blocked': return { tone: 'blocked', label: AGENT_STATUS_LABEL.blocked, reason: state.reason };
    default: break;
  }
  // idle: a just-finished run is worth saying for its short event window
  if (state.event?.kind === 'completed') return { tone: 'done', label: AGENT_STATUS_LABEL.done, reason: 'Finished a task just now' };
  if (state.event?.kind === 'failed') return { tone: 'failed', label: AGENT_STATUS_LABEL.failed, reason: 'Its last task failed' };
  return { tone: 'ready', label: AGENT_STATUS_LABEL.ready, reason: 'No live work — available' };
}

/** The tone for a status word produced by `agentStatusOf` (for callers that only carry the label). */
export function agentStatusToneOfLabel(label: string): AgentStatusTone {
  if (label === 'Thinking') return 'working';
  const hit = (Object.keys(AGENT_STATUS_LABEL) as AgentStatusTone[]).find((t) => AGENT_STATUS_LABEL[t] === label);
  return hit ?? 'unknown';
}
