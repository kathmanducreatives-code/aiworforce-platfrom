import type { PublicAgentId } from './agentRegistry';

/**
 * What an agent's profile says in plain words: what they do, what they never do on their own, and the pages
 * their work lands on. Presentation only. Identity stays in agentRegistry; permissions, approvals and spending
 * limits are enforced by the backend, and nothing here grants or changes any of them.
 */
export interface AgentProfileCopy {
  does: readonly string[];
  never: readonly string[];
  pages: readonly { label: string; path: string }[];
}

export type ProfiledAgentId = Extract<PublicAgentId, 'orion' | 'atlas' | 'lisa' | 'lyra'>;

export const AGENT_PROFILES: Readonly<Record<ProfiledAgentId, AgentProfileCopy>> = {
  orion: {
    does: ['Answers questions about your business', 'Briefs you on what matters most', 'Hands work to Atlas, Lisa and Lyra'],
    never: ['Takes a consequential step without your approval'],
    pages: [{ label: 'Overview', path: '/dashboard' }, { label: 'Awaiting You', path: '/awaiting-you' }],
  },
  atlas: {
    does: ['Finds companies that fit your customer profile', 'Researches accounts and decision-makers', 'Explains why each one qualifies or not'],
    never: ['Contacts anyone', 'Starts paid discovery without your approval'],
    pages: [{ label: 'Lead Library', path: '/leads' }],
  },
  lisa: {
    does: ['Watches competitors and markets for change', 'Checks reports against independent sources', 'Scores how relevant each signal is to you'],
    never: ['Presents an unverified report as fact', 'Starts a paid scan without your approval'],
    pages: [{ label: 'Signals', path: '/signals' }],
  },
  lyra: {
    does: ['Writes LinkedIn posts in your brand voice', 'Drafts personalised outreach', 'Suggests campaign ideas from your evidence'],
    never: ['Publishes or sends anything without your approval'],
    pages: [{ label: 'Content', path: '/content' }, { label: 'Sequences', path: '/email-sequences' }],
  },
};

export function profileCopyOf(id: string): AgentProfileCopy | null {
  return Object.prototype.hasOwnProperty.call(AGENT_PROFILES, id) ? AGENT_PROFILES[id as ProfiledAgentId] : null;
}
