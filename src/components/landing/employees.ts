/**
 * THE CAST. One source of truth for how the AI employees are presented on the
 * landing page.
 *
 * ROSTER (2026-09 repositioning):
 *
 *     LISA   signals    watches the outside world
 *     ATLAS  leads      finds the companies worth talking to
 *     LYRA   content    turns intelligence into content
 *     ORION  executive  synthesises everything and tells you what matters
 *
 * That order is the order work flows, and every section renders them this way
 * so the cast stays recognisable from section to section.
 *
 * NAMES: the product registry (`@/config/agentRegistry`) now uses the same four
 * departments, so every id here is the real product id.
 *
 * PORTRAITS resolve through the canonical registry keyed on `id`, sharing
 * the same optimized assets as the product.
 */

import { PUBLIC_AGENTS, type PublicAgentId } from '@/config/agentRegistry';
import pilotPortrait from '@/assets/agents/pilot.webp';

function portraitFor(id: PublicAgentId): string | null {
  return PUBLIC_AGENTS[id]?.avatar ?? null;
}

export type EmployeeId = Extract<PublicAgentId, 'lyra' | 'atlas' | 'lisa' | 'orion' | 'pilot'>;

/** The kind of work an employee owns. Drives accent colour and grouping. */
export type EmployeeDiscipline = 'signals' | 'leads' | 'content' | 'executive' | 'coordination';

export interface Employee {
  id: EmployeeId;
  /** Public name. */
  name: string;
  discipline: EmployeeDiscipline;
  /** The business function, in words a founder recognises. */
  function: string;
  /** Short uppercase tag used in tight spaces. */
  tag: string;
  /** One line: what this employee actually does. */
  specialty: string;
  /** Present-tense live status, e.g. "Reading the news". */
  status: string;
  /** A sharper one-liner for headline slots: "Lisa found a change worth knowing." */
  headlineClaim: string;
  /** Capability chips shown in the agent sequence. */
  capabilities: readonly string[];
  /** Who this employee typically hands work to. */
  handsOffTo: EmployeeId | 'you';
  /** Accent hex. */
  accent: string;
  /** Portrait URL, or null when the asset is not on disk yet. */
  portrait: string | null;
  /** Single letter drawn when the portrait is missing. */
  initial: string;
}

export const EMPLOYEES: Employee[] = [
  {
    // Pilot is the coordinator, not a specialist: it takes the request, opens
    // the mission and hands work out. It is deliberately not in SPECIALISTS.
    id: 'pilot',
    name: PUBLIC_AGENTS.pilot.name,
    discipline: 'coordination',
    function: 'Workflow coordinator',
    tag: 'PILOT',
    specialty: 'Turns a request into a mission, delegates it, and brings the result back for review.',
    status: 'Coordinating',
    headlineClaim: 'Orion turned your request into a live workflow.',
    capabilities: ['DELEGATION', 'MISSION SETUP', 'PROGRESS', 'FOUNDER REVIEW'],
    handsOffTo: 'atlas',
    accent: PUBLIC_AGENTS.pilot.accentHex,
    portrait: pilotPortrait,
    initial: 'P',
  },
  {
    id: 'lisa',
    name: 'Lisa',
    discipline: 'signals',
    function: 'Signal Intelligence',
    tag: 'SIGNALS',
    specialty: 'Reads business news for plant openings, expansions and leadership changes, and shows the source and date.',
    status: 'Reading the news',
    headlineClaim: 'Lisa found a change worth knowing.',
    capabilities: ['PLANT OPENINGS', 'EXPANSIONS', 'LEADERSHIP CHANGES', 'SOURCES', 'DATES'],
    handsOffTo: 'atlas',
    accent: PUBLIC_AGENTS.lisa.accentHex,
    portrait: portraitFor('lisa'),
    initial: 'L',
  },
  {
    id: 'atlas',
    name: PUBLIC_AGENTS.atlas.name,
    discipline: 'leads',
    function: 'Lead Intelligence',
    tag: 'LEADS',
    specialty: 'Checks a company against your rules, and shows what it could and could not prove.',
    status: 'Checking companies',
    headlineClaim: 'Atlas checked a company against your rules.',
    capabilities: ['COMPANY SIZE', 'WHO THEY SELL TO', 'YOUR EXCLUSIONS', 'THEIR WEBSITE', 'REASONS'],
    handsOffTo: 'lyra',
    accent: PUBLIC_AGENTS.atlas.accentHex,
    portrait: portraitFor('atlas'),
    initial: 'A',
  },
  {
    id: 'lyra',
    name: PUBLIC_AGENTS.lyra.name,
    discipline: 'content',
    function: 'Content Intelligence',
    tag: 'CONTENT',
    specialty: 'Drafts posts and replies from your company context and the sources you choose.',
    status: 'Drafting',
    headlineClaim: 'Lyra drafted a post for you to finish.',
    capabilities: ['POST DRAFTS', 'REPLIES', 'YOUR VOICE', 'SOURCES', 'FACT FLAGS'],
    handsOffTo: 'orion',
    accent: PUBLIC_AGENTS.lyra.accentHex,
    portrait: portraitFor('lyra'),
    initial: 'L',
  },
  {
    id: 'orion',
    name: PUBLIC_AGENTS.orion.name,
    discipline: 'executive',
    function: 'Executive Intelligence',
    tag: 'EXECUTIVE',
    specialty: 'Puts what the team found in order, and shows the evidence behind each suggestion.',
    status: 'Setting priorities',
    headlineClaim: 'Orion suggested where to look first.',
    capabilities: ['PRIORITIES', 'NEXT STEPS', 'EVIDENCE', 'OPEN QUESTIONS'],
    handsOffTo: 'you',
    accent: PUBLIC_AGENTS.orion.accentHex,
    portrait: portraitFor('orion'),
    initial: 'O',
  },
];

export const EMPLOYEE_BY_ID: Record<EmployeeId, Employee> = EMPLOYEES.reduce(
  (acc, e) => ({ ...acc, [e.id]: e }),
  {} as Record<EmployeeId, Employee>,
);

/**
 * The employees who do the jobs. Pilot coordinates the work rather than owning
 * a discipline, so it is not one of them — sections that present "the team"
 * should use this, not EMPLOYEES, or Pilot turns up as a fifth face in layouts
 * built for four.
 */
export const WORKFORCE = EMPLOYEES.filter((e) => e.discipline !== 'coordination');

/** The three specialists that report into Orion. */
export const SPECIALISTS = EMPLOYEES.filter(
  (e) => e.discipline !== 'executive' && e.discipline !== 'coordination',
);
export const ORION = EMPLOYEE_BY_ID.orion;

/** Resolve by public name, for sections that carry a name string. */
export function employeeByName(name: string): Employee | undefined {
  return EMPLOYEES.find((e) => e.name.toLowerCase() === name.toLowerCase());
}
