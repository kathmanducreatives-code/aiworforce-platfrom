/**
 * Workforce module registry — legacy IDs preserved for the workforce dock
 * typing (Record<AgentId, AgentState> is used across useWorkforceState and
 * the dock components). Display names / roles / blurbs MIRROR the canonical
 * public identities in `@/config/agentRegistry` (LEGACY_TO_PUBLIC):
 *
 *   pilot  → Orion (Executive Intelligence)
 *   scout  → Atlas (sourcing)      aria → Atlas (qualification)
 *   hawk   → Atlas (research)      — excluded from AGENT_ORDER (one Atlas card)
 *   penn   → Lyra (outreach drafts) scribe → Lyra (content)
 *
 * Lisa (signals) has no legacy slug, so she is not representable here; the
 * dashboard renders the canonical roster from the registry instead.
 * tests/frontend/premiumDashboardModel.test.ts pins these names to the registry.
 */

export type AgentId = 'pilot' | 'scout' | 'aria' | 'penn' | 'hawk' | 'scribe';

export type AgentStatusKind =
  | 'idle'
  | 'working'
  | 'awaiting'
  | 'blocked'
  | 'monitoring'
  | 'drafting';

export interface AgentMeta {
  id: AgentId;
  name: string;
  role: string;
  /** Tailwind hue used for status ring + accents */
  accent: 'emerald' | 'teal' | 'amber' | 'cyan' | 'blue' | 'purple' | 'violet';
  /** 1–2 letter mark drawn in the avatar */
  initial: string;
  /** Short bio for hover cards / drawer */
  blurb: string;
}

export const AGENTS: Record<AgentId, AgentMeta> = {
  pilot: {
    id: 'pilot',
    name: 'Orion',
    role: 'Executive Intelligence',
    accent: 'purple',
    initial: 'O',
    blurb: 'Briefs you on what matters most across signals, leads, drafts and approvals, and coordinates the team.',
  },
  scout: {
    id: 'scout',
    name: 'Atlas',
    role: 'Sales & Lead Intelligence',
    accent: 'amber',
    initial: 'A',
    blurb: 'Finds and researches companies that match your Company Brain.',
  },
  aria: {
    id: 'aria',
    name: 'Atlas',
    role: 'Sales & Lead Intelligence',
    accent: 'amber',
    initial: 'A',
    blurb: 'Researches accounts, qualifies them, and ranks the strongest opportunities.',
  },
  penn: {
    id: 'penn',
    name: 'Lyra',
    role: 'Content & Marketing',
    accent: 'emerald',
    initial: 'L',
    blurb: 'Turns research into outreach drafts prepared for your approval.',
  },
  hawk: {
    // Publicly represented by Atlas — kept as an internal alias so historical
    // lookups (agent_slug='hawk') still resolve to the Atlas presentation.
    id: 'hawk',
    name: 'Atlas',
    role: 'Sales & Lead Intelligence',
    accent: 'amber',
    initial: 'A',
    blurb: 'Researches accounts, qualifies them, and ranks the strongest opportunities.',
  },
  scribe: {
    id: 'scribe',
    name: 'Lyra',
    role: 'Content & Marketing',
    accent: 'emerald',
    initial: 'L',
    blurb: 'Writes posts and drafts in your brand voice, citing approved evidence.',
  },
};

// Hawk is intentionally excluded — Atlas already appears via 'aria'.
export const AGENT_ORDER: AgentId[] = ['pilot', 'scout', 'aria', 'penn', 'scribe'];

export const accentClasses = {
  emerald: { ring: 'ring-emerald-400/60', glow: 'shadow-[0_0_24px_rgba(16,185,129,0.35)]', text: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/30', stroke: '#10b981' },
  teal:    { ring: 'ring-teal-400/60',    glow: 'shadow-[0_0_24px_rgba(45,212,191,0.30)]', text: 'text-teal-400',    bg: 'bg-teal-500/10',    border: 'border-teal-500/30',    stroke: '#2dd4bf' },
  amber:   { ring: 'ring-amber-400/60',   glow: 'shadow-[0_0_24px_rgba(251,191,36,0.30)]', text: 'text-amber-400',   bg: 'bg-amber-500/10',   border: 'border-amber-500/30',   stroke: '#fbbf24' },
  cyan:    { ring: 'ring-cyan-400/60',    glow: 'shadow-[0_0_24px_rgba(34,211,238,0.30)]', text: 'text-cyan-400',    bg: 'bg-cyan-500/10',    border: 'border-cyan-500/30',    stroke: '#22d3ee' },
  blue:    { ring: 'ring-blue-400/60',    glow: 'shadow-[0_0_24px_rgba(96,165,250,0.30)]', text: 'text-blue-400',    bg: 'bg-blue-500/10',    border: 'border-blue-500/30',    stroke: '#60a5fa' },
  purple:  { ring: 'ring-purple-400/60',  glow: 'shadow-[0_0_24px_rgba(168,85,247,0.30)]', text: 'text-purple-400',  bg: 'bg-purple-500/10',  border: 'border-purple-500/30',  stroke: '#a855f7' },
  violet:  { ring: 'ring-violet-400/60',  glow: 'shadow-[0_0_24px_rgba(139,92,246,0.30)]', text: 'text-violet-400',  bg: 'bg-violet-500/10',  border: 'border-violet-500/30',  stroke: '#8b5cf6' },
} as const;

export const statusLabel: Record<AgentStatusKind, string> = {
  idle: 'Idle',
  working: 'Working',
  awaiting: 'Awaiting approval',
  blocked: 'Blocked',
  monitoring: 'Monitoring',
  drafting: 'Drafting',
};

export const statusDot: Record<AgentStatusKind, string> = {
  idle: 'bg-neutral-500',
  working: 'bg-emerald-400',
  awaiting: 'bg-amber-400',
  blocked: 'bg-rose-400',
  monitoring: 'bg-blue-400',
  drafting: 'bg-purple-400',
};
