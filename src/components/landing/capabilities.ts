import type { EmployeeId } from './employees';

/**
 * What the product can do, and how far each part is. The home page and /features
 * both read this list, so they cannot say different things. Move a line to
 * another status only when the product a customer signs in to has changed.
 */
export type Status = 'working' | 'beta' | 'planned';

export const STATUS: Record<Status, { label: string; meaning: string; chip: string }> = {
  working: { label: 'Works today', meaning: 'Tested, and part of every demo.', chip: 'text-emerald-300 border-emerald-400/40 bg-emerald-400/10' },
  beta: { label: 'Beta', meaning: 'Built, and still being tested. Some of it is not switched on yet, and it can be wrong, so we check the results with you.', chip: 'text-amber-200 border-amber-300/40 bg-amber-300/10' },
  planned: { label: 'Planned', meaning: 'Not available. Please do not choose Agentory for it today.', chip: 'text-white/70 border-white/25 bg-white/[0.04]' },
};

export const STATUSES = Object.keys(STATUS) as Status[];

export interface Area {
  /** An AI employee, or null for a part that belongs to the whole product. */
  employee: EmployeeId | null;
  title: string;
  subtitle: string;
  items: Partial<Record<Status, string[]>>;
  /** What the visitor should know before relying on it. */
  limit: string;
}

export const AREAS: Area[] = [
  {
    employee: null,
    title: 'Company Brain',
    subtitle: 'What your AI employees know about you',
    items: {
      working: ['Describe your company, your customers and your rules once, in your Company Brain', 'Change your Company Brain whenever you like'],
      planned: ['Filling in your Company Brain from your website'],
    },
    limit: 'We fill it in with you. The better it is, the better the rest works.',
  },
  {
    employee: 'lisa',
    title: 'Lisa',
    subtitle: 'Signals',
    items: {
      beta: ['Scans business news for plant openings, expansions and leadership changes', 'Shows the source and the date of every signal', 'Marks a story that only one source reports'],
      planned: ['Scans on a schedule', 'Funding, hiring and price changes'],
    },
    limit: 'Lisa looks when a scan is started. Many signals are true but not useful to you, so a person reads them first.',
  },
  {
    employee: 'atlas',
    title: 'Atlas',
    subtitle: 'Company checks',
    items: {
      beta: ['Checks a company you name, or one from a signal', 'Reads its company profile and its own website', 'Answers qualified, rejected, or not enough proof, with reasons'],
      planned: ['Finding new companies from a description', 'Finding personal contact details', 'Companies outside the United States'],
    },
    limit: 'Today “qualified” means a real company of the right size that is not on your excluded list. Who it sells to is shown for you to judge.',
  },
  {
    employee: 'orion',
    title: 'Orion',
    subtitle: 'Priorities',
    items: {
      beta: ['Puts checked companies in order', 'Shows the evidence behind each suggestion, and what is still unknown'],
      planned: ['Judging how well your product fits a company'],
    },
    limit: 'Orion suggests. You decide.',
  },
  {
    employee: 'lyra',
    title: 'Lyra',
    subtitle: 'Content',
    items: {
      beta: ['Drafts posts, and replies to a post you paste', 'Uses your company context and the sources you choose', 'Marks figures and quotes that have no source'],
      planned: ['Creating images', 'Posting for you'],
    },
    limit: 'Lyra writes a first draft. You finish it and post it yourself.',
  },
  {
    employee: null,
    title: 'You stay in control',
    subtitle: 'Approvals and your account',
    items: {
      working: ['A paid company search starts only after you approve it', 'Nothing is sent or posted for you'],
      planned: ['Sending emails or messages for you', 'More than one person per company', 'Buying a plan'],
    },
    limit: 'Early access is free. There is nothing to buy yet.',
  },
];
