// AGENTORY INTELLIGENCE COMPONENTS · PROPOSED FRONTEND CONTRACT (UI-1 prototype, 2026-12-19).
//
// These are the typed shapes the prototype components accept. They are a PROPOSAL for a future
// "short narrative + typed component data + evidence references" response, NOT an approved backend
// contract: no agent writes them today and nothing in the app imports this folder yet.
// Where a live shape already exists it is mirrored (the mission follows workforce/mission.ts as read by
// WorkforceMissionCard; verification follows lib/leadVerification.ts; evidence tones follow
// lib/chat/orionEvidence.ts) so integration (UI-4/UI-5) does not need a second data model.
//
// Rules the shapes encode:
//  - A company is one record keyed by `account_id` (the shared accounts identity); every block refers to
//    companies by id and reads the record from the store, so no agent can hold its own copy.
//  - Every fact carries how it is known. `null` means unknown and is shown as unknown, never guessed.
//  - A stored fit score is `basis: 'stored'` and is shown as preliminary, never as a verified assessment.
//  - Money is USD as the product's existing plans report it; credits are shown only where a plan has them.

export type AgentId = 'orion' | 'atlas' | 'lisa' | 'lyra' | 'brain';

/** How a fact is known (the evidence tones ORION already writes, plus 'planned' for future dates). */
export type Verification = 'verified' | 'corroborated' | 'single_source' | 'inference' | 'stale' | 'contradicted' | 'unverified';

/** One fact with its provenance. `null` anywhere a Fact is expected means "unknown". */
export interface Fact<T = string> { value: T; status: Verification; evidence?: string[] }

export interface EvidenceItem {
  ref: string;                    // 'E1' … stable within a conversation
  title: string;
  organization: string;
  host: string | null;
  url: string | null;             // http(s) only; null when the source has no public address
  published: string | null;       // ISO date or null (undated)
  facts: string[];                // what this source supports, in plain words
  limitation: string | null;      // what it does NOT establish
  verification: Verification;
  sourceType: 'company_site' | 'press' | 'government' | 'registry' | 'lead_record' | 'company_brain' | 'news';
}

export type Qualification = 'qualified' | 'pending' | 'rejected' | 'not_assessed';

export interface Company {
  account_id: string;
  lead_id: string | null;
  name: string;
  domain: string | null;
  description: Fact | null;
  industry: Fact | null;
  location: Fact | null;
  employees: Fact | null;         // a band as written by the source, e.g. "200–500"
  qualification: Qualification;
  score: { value: number; basis: 'stored' | 'verified'; scale: 100 } | null;
  why: string | null;             // why it matters commercially (an interpretation; shown as such)
  signal_ids: string[];
  contact_ids: string[];
  missing: string[];              // evidence still missing, in plain words
  evidence: string[];             // EvidenceItem refs about this company
  activity: { at: string; text: string; agent: AgentId }[];
}

export interface Contact {
  id: string;
  account_id: string;
  name: string | null;            // null: role known, person not identified
  role: string;
  relevance: string | null;
  verification: Verification;
  profile_url: string | null;
  email: { value: string; status: Verification } | null;   // null: not available, never invented
  phone: { value: string; status: Verification } | null;
  evidence: string[];
}

export interface Signal {
  id: string;
  account_id: string;
  type: 'expansion' | 'hiring' | 'funding' | 'leadership_change' | 'acquisition' | 'product_launch';
  title: string;
  announced: string | null;
  event_date: { value: string; kind: 'confirmed' | 'planned' | 'uncertain' } | null;
  investment_usd: Fact<number> | null;
  planned_jobs: Fact<number> | null;
  implication: string | null;     // interpretation
  confidence: 'high' | 'medium' | 'low' | null;   // only when the source pipeline assigned one
  verification: Verification;
  evidence: string[];
}

export interface TimelineEvent {
  id: string;
  date: string;                   // ISO or "2027-Q2" style for uncertain periods
  label: string;
  kind: 'confirmed' | 'planned' | 'uncertain';
  evidence?: string[];
}

export interface MissionTask {
  id: string;
  agent: Exclude<AgentId, 'brain'>;
  title: string;
  depends_on: string[];           // hard: cannot start before these finish
  soft_depends_on: string[];      // uses their output when available, never waits on them
  optional: boolean;
  status: 'planned' | 'waiting' | 'ready' | 'running' | 'executing' | 'awaiting_approval' | 'blocked' | 'completed' | 'failed' | 'cancelled' | 'skipped';
  next: string;
  blocker: string | null;
  approval: 'none' | 'required' | 'granted';
  spend: { estimated_usd: number | null; actual_usd: number | null };
  result: string | null;
  /** Extra server-derived lines (what the step carries, a spend note). Optional. */
  notes?: string[];
}

export interface CostLine { label: string; estimated_usd: number | null; cap_usd: number | null; actual_usd: number | null; note?: string }

export type Block =
  | { type: 'company_summary'; account_id: string }
  | { type: 'company_comparison'; title: string; ranked: boolean; account_ids: string[]; basis: string }
  | { type: 'contact_summary'; contact_ids: string[] }
  | { type: 'signal_summary'; signal_ids: string[] }
  | { type: 'event_timeline'; title: string; events: TimelineEvent[] }
  | { type: 'evidence_list'; refs: string[] }
  | { type: 'commercial_assessment'; account_id: string; relevance: string; trigger: { text: string; evidence: string[] } | null;
      icp: { criterion: string; met: 'yes' | 'no' | 'unknown'; evidence?: string[] }[]; facts: { text: string; evidence: string[] }[];
      interpretations: string[]; uncertainties: string[]; next: string }
  | { type: 'goal_progress'; objective: string; target: { value: number; unit: string; by: string } | null; measured: { value: number; unit: string; source: string } | null;
      leading: { label: string; value: number | null; unit: string; note?: string }[]; bottleneck: string | null }
  | { type: 'chart'; chart: ChartSpec }
  | { type: 'monitoring_plan'; plan: MonitoringPlan }
  | { type: 'verification_plan'; plan: VerificationPlanView }
  | { type: 'workforce_mission'; title: string; tasks: MissionTask[]; unknowns: string[] }
  | { type: 'cost_breakdown'; title: string; lines: CostLine[]; credits: { balance: number | null; required: number | null } | null; note: string | null }
  | { type: 'draft_preview'; draft: Draft }
  | { type: 'clarification'; question: string; options: { id: string; label: string; detail: string }[]; freeText: boolean }
  | { type: 'execution_progress'; stage: ExecutionStage; detail: string | null; since: string | null }
  | { type: 'notice'; tone: 'blocked' | 'unavailable' | 'missing' | 'credits'; title: string; body: string; action?: string };

export type ExecutionStage = 'understanding' | 'planning' | 'awaiting_approval' | 'executing' | 'reviewing' | 'completed' | 'blocked' | 'failed';

export type ChartSpec =
  | { kind: 'distribution'; title: string; unit: string; bins: { label: string; count: number }[]; note?: string }
  | { kind: 'states'; title: string; states: { label: string; count: number; tone: 'positive' | 'neutral' | 'attention' | 'muted' }[] }
  | { kind: 'activity'; title: string; unit: string; series: { label: string; value: number | null }[]; note?: string }
  | { kind: 'comparison'; title: string; unit: string; rows: { label: string; value: number | null; basis: 'stored' | 'verified' }[] }
  | { kind: 'outcomes'; title: string; rows: { label: string; completed: number; failed: number; cancelled: number }[] };

export interface MonitoringPlan {
  objective: string;
  scope: string;
  categories: string[];
  exclusions: string[];
  geography: string[];
  industry: string[];
  companySize: string | null;
  evidence: string[];
  window: string;
  frequency: string;
  limits: { searches: number; reads: number; results: number };
  cost: { estimated_usd: number; cap_usd: number; basis: string };
  state: 'draft' | 'awaiting_approval' | 'approved' | 'paused';
}

export interface VerificationPlanView {
  account_ids: string[];
  objectives: string[];
  existing: { account_id: string; facts: string[] }[];
  gaps: { account_id: string; missing: string[] }[];
  research: { step: string; detail: string }[];
  never: string[];
  cost: { estimated_usd: number; cap_usd: number; lines: string[] };
  approval: 'required' | 'granted';
  availability: { ok: boolean; reason: string | null };
}

export interface Draft {
  channel: 'email' | 'linkedin' | 'content' | 'campaign';
  account_id: string | null;
  contact_id: string | null;
  subject: string | null;
  body: string;
  evidence: string[];
  state: 'draft' | 'edited' | 'approved';
  notes: string[];
}

export interface Message {
  id: string;
  role: 'user' | 'agent';
  agent?: AgentId;
  /** Short narrative (safe Markdown subset). The most important conclusion first. */
  text?: string;
  blocks?: Block[];
  /** A legacy reply: Markdown only, rendered by the existing MarkdownText. */
  legacy?: boolean;
  followUps?: string[];
  ts: string;
}

export interface IntelligenceData {
  companies: Record<string, Company>;
  contacts: Record<string, Contact>;
  signals: Record<string, Signal>;
  evidence: Record<string, EvidenceItem>;
}
