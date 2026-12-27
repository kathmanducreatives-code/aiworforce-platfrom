// ORION — EXECUTIVE INTELLIGENCE, V1: THE READ.
//
// Assembles the normalized `ExecutiveContext` that `executiveBrief.ts`
// synthesizes, from tables other agents already write:
//
//   signal_events   (LISA's monitoring / radar)        → market changes
//   lead_candidates (ATLAS)  + accounts for names       → opportunities
//   content_item    (content drafts)                    → pending review
//   approvals       (any agent)                         → pending decisions
//   task_plans / tasks                                  → in flight / failed
//   company_brain                                       → relevance + goals
//
// ── THE RULES ───────────────────────────────────────────────────────────────
//
//   STRICT WORKSPACE SCOPE. Every query carries `.eq("workspace_id", id)`,
//   including the accounts lookup (an account id from a lead is not trusted to
//   belong to the workspace by itself). The caller has already checked the
//   user's membership; this module never widens the scope.
//   BOUNDED. Every query has a `.limit()` and a time window where the table
//   grows without bound. No query reads `raw` provider payloads.
//   NO PROVIDER CALLS. Reads only; nothing here can spend.
//   A FAILED READ IS REPORTED, NOT HIDDEN. It lands in `unavailable_sources`
//   and the section is empty, so the brief can say what it could not see.

import { LEAD_SOURCE_SIGNAL, leadSourceSignalId } from "./leadPipeline/leadSignal.ts";
import { canonicalRows } from "./lisa/canonical.ts";
import { isFixtureRow } from "./signalHandoff.ts";
import { isStale } from "./lisa/verify.ts";
import {
  brainCompanyName, brainCompetitors, brainDescription, brainICP, brainMissingFields, hasUsableBrain,
} from "./companyBrainContext.ts";
import { normalizeCompanyBrain } from "./normalizeCompanyBrain.ts";
import type { BrainSnapshot, ExecItem, ExecutiveContext, MemoryInfluence } from "./executiveBrief.ts";
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "./companyBrainContextLoader.ts";
import { orionView, type OrionBrainView } from "./companyBrainAgentViews.ts";
import { companyRuleMatch } from "./atlasExclusionScreen.ts";
import { loadTeamRejections, teamRejectionText } from "./teamRejections.ts";
import { canonicalDomain, matchExclusion } from "./brainMemoryModel.ts";

/** The slice of supabase-js this module uses. A fake implements it in tests. */
export interface BriefQuery extends PromiseLike<{ data: unknown; error: unknown }> {
  select(columns: string): BriefQuery;
  eq(column: string, value: unknown): BriefQuery;
  in(column: string, values: unknown[]): BriefQuery;
  gte(column: string, value: string): BriefQuery;
  order(column: string, opts: { ascending: boolean }): BriefQuery;
  limit(n: number): BriefQuery;
}
export type BriefDb = { from(table: string): BriefQuery };

export const BRIEF_LIMITS = {
  signals: 30,
  leads: 40,
  content: 15,
  approvals: 20,
  plans: 10,
  failed_tasks: 15,
  accounts: 60,
  /** Company Brain memory items (preferences, exclusions, decisions, facts). */
  memory: 200,
  revisions: 20,
  proposals: 50,
} as const;

export const DEFAULT_WINDOW_DAYS = 7;

// Lead statuses that are already decided and are not opportunities any more.
/** ATLAS discovery-lead verification, from the lead's stored verdict (verifyExisting.ts). Null for other leads. */
export function atlasVerification(r: Record<string, unknown>): { verification: "verified" | "pending"; verified_at: string | null } | null {
  if (r.lead_type !== "lead_pipeline") return null;
  const verdict = typeof r.atlas_verdict === "string" ? r.atlas_verdict : null;
  const q = typeof r.atlas_qualification === "string" ? r.atlas_qualification : null;
  const verified = verdict === "qualified" || (verdict === null && q === "eligible" && r.status === "qualified");
  return { verification: verified ? "verified" : "pending", verified_at: typeof r.atlas_verified_at === "string" ? r.atlas_verified_at : null };
}

const CLOSED_LEAD = /reject|disqualif|archiv|dismiss|lost|won|closed|duplicate|excluded/i;
const IN_FLIGHT_PLAN = ["running", "active", "pending", "in_progress", "awaiting_approval", "resumable"];

// Plain labels for `signal_events.signal_type` (the CHECK constraint's values,
// migration 20260824130000) and, as a fallback, `evidence_category`.
const SIGNAL_LABEL: Record<string, string> = {
  recent_funding: "Funding announced",
  employee_growth: "Headcount growing",
  market_expansion: "Entering a new market",
  geographic_expansion: "Expanding to a new region",
  sales_hiring: "Hiring salespeople",
  revops_hiring: "Hiring revenue operations",
  growth_hiring: "Hiring for growth",
  new_revenue_leader: "New revenue leader",
  outbound_initiative: "Starting outbound",
  positioning_change: "Positioning changed",
  product_launch: "Product launch",
  major_release: "Major release",
  new_integration: "New integration",
  category_expansion: "Expanding into a new category",
  founder_pipeline_post: "Founder posted about pipeline",
  founder_outbound_post: "Founder posted about outbound",
  founder_customer_acquisition_post: "Founder posted about customer acquisition",
  founder_hiring_post: "Founder posted about hiring",
  founder_problem_statement: "Founder described a problem",
  person_left_company: "Contact left the company",
  company_outside_icp: "Company no longer fits your ICP",
  role_changed: "Contact changed role",
  company_inactive: "Company looks inactive",
  signal_became_stale: "Earlier signal went stale",
  competitor_activity: "Competitor activity",
  market_problem_discussion: "Market discussing a problem",
  job_signal: "Hiring activity",
  funding_signal: "Funding announced",
  launch_signal: "Product launch",
  expansion_signal: "Expansion",
  founder_activity_signal: "Founder activity",
  gtm_signal: "Go-to-market change",
};

type Row = Record<string, unknown>;

function s(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
function n(v: unknown): number | null {
  const x = typeof v === "string" ? Number(v) : v;
  return typeof x === "number" && Number.isFinite(x) ? x : null;
}
function obj(v: unknown): Row {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {};
}
function clip(t: string | null, max = 160): string | null {
  if (!t) return null;
  const one = t.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}
function daysBetween(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, (now - t) / 86_400_000) : null;
}
function clamp(x: number): number {
  return Math.max(0, Math.min(100, Math.round(x)));
}

async function read(
  label: string,
  q: PromiseLike<{ data: unknown; error: unknown }>,
  unavailable: string[],
): Promise<Row[]> {
  try {
    const { data, error } = await q;
    if (error) { unavailable.push(label); return []; }
    return Array.isArray(data) ? (data as Row[]) : [];
  } catch {
    unavailable.push(label);
    return [];
  }
}

export function brainSnapshot(profile: Row | null, onboardingCompleted: boolean, shared: SharedBrainContext | null = null): BrainSnapshot {
  const p = profile ?? {};
  const structured = normalizeCompanyBrain(p);
  const goals = obj(p.goals);
  const founder = obj(p.founder);
  const goal = s(founder.first_help_goal) ?? s(goals.primary) ?? s(goals.this_quarter) ?? s(goals.main) ??
    (Array.isArray(goals.list) ? s(goals.list[0]) : null);
  return {
    usable: hasUsableBrain(p, onboardingCompleted),
    company: brainCompanyName(p),
    description: clip(brainDescription(p), 240),
    icp: clip(brainICP(p), 240),
    industries: structured.target_customer.industries.slice(0, 6),
    competitors: (shared
      ? [...new Map([...shared.competitors.map((c) => c.name), ...brainCompetitors(p)]
        .filter((c) => !shared.retracted_competitors.includes(c.trim().toLowerCase()))
        .map((c) => [c.trim().toLowerCase(), c])).values()]
      : brainCompetitors(p)).slice(0, 8),
    goal: clip(goal, 160),
    missing: brainMissingFields(p),
    goals: (shared?.goals ?? []).map((g) => clip(g.text, 160)!).slice(0, 6),
    competitor_domains: (shared?.competitors ?? []).map((c) => c.domain).filter((d): d is string => !!d),
    memory_status: shared ? (shared.warnings.includes("memory_unavailable") ? "unavailable" : "used") : "unavailable",
  };
}

function industryMatch(industry: string | null, brain: BrainSnapshot): boolean {
  if (!industry || !brain.usable || !brain.industries.length) return false;
  const i = industry.toLowerCase();
  return brain.industries.some((b) => {
    const x = b.toLowerCase();
    return x.length > 2 && (i.includes(x) || x.includes(i));
  });
}

/** "Rivalco Inc." and "rivalco" are one company; legal suffixes and punctuation are not identity. */
function companyKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(inc|incorporated|ltd|limited|llc|plc|gmbh|ab|as|oy|bv|sa|corp|corporation|co|company)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}

function competitorMatch(name: string | null, brain: BrainSnapshot, domains: string[] = []): boolean {
  if (domains.length && brain.competitor_domains?.length) {
    if (domains.some((d) => brain.competitor_domains!.includes(d))) return true;
  }
  if (!name || !brain.competitors.length) return false;
  const k = companyKey(name);
  return !!k && brain.competitors.some((c) => companyKey(c) === k);
}

// Words that carry no intent: a goal and a signal sharing "the" are not related.
const GOAL_STOP = new Set(["with", "this", "that", "from", "into", "more", "less", "than", "have", "will", "your",
  "their", "about", "over", "under", "each", "quarter", "month", "year", "week", "customers", "customer", "companies",
  "company", "clients", "client", "leads", "lead", "win", "land", "grow", "new", "get", "our", "the", "and", "for"]);
function goalTokens(text: string): string[] {
  return [...new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !GOAL_STOP.has(w)))];
}
/** The first goal an item's text shares a meaningful word with, or null. Deterministic. */
function goalMatch(text: string, goals: Array<{ text: string; tokens: string[] }>): string | null {
  if (!goals.length) return null;
  const words = new Set(text.toLowerCase().split(/[^a-z0-9]+/));
  for (const g of goals) if (g.tokens.some((t) => words.has(t) || words.has(t.replace(/s$/, "")))) return g.text;
  return null;
}

export interface CollectOptions {
  now?: Date;
  windowDays?: number;
}

/** Read and normalize everything Orion needs for one workspace. */
export async function collectExecutiveContext(
  db: BriefDb,
  workspaceId: string,
  opts: CollectOptions = {},
): Promise<ExecutiveContext> {
  if (!workspaceId) throw new Error("workspace_id required");
  const nowDate = opts.now ?? new Date();
  const now = nowDate.getTime();
  const windowDays = opts.windowDays ?? DEFAULT_WINDOW_DAYS;
  const since = new Date(now - windowDays * 86_400_000).toISOString();
  const unavailable: string[] = [];

  // One statement per query (the db-contract schema test parses each
  // `.from(…)…;` statement on its own), then read concurrently.
  // THE COMPANY BRAIN, THROUGH THE SHARED LOADER (profile + approved memory).
  // The caller (daily-brief) has already checked membership.
  const brainLoad = loadCompanyBrainContext(db as unknown as LoaderDb, workspaceId, {
    skipMembershipCheck: true, now: nowDate,
    limits: { memory: BRIEF_LIMITS.memory, revisions: BRIEF_LIMITS.revisions, proposals: BRIEF_LIMITS.proposals },
  })
    .catch(() => null);
  const signalQ = db.from("signal_events")
    .select("id, account_id, lead_candidate_id, signal_type, signal_category, evidence_category, subject_type, subject_key, occurred_at, observed_at, confidence, freshness, verification_status, lifecycle_status, normalized_value, dedupe_key, source_url, provider, created_at")
    .eq("workspace_id", workspaceId).eq("lifecycle_status", "active").gte("created_at", since)
    .order("created_at", { ascending: false }).limit(BRIEF_LIMITS.signals);
  const leadQ = db.from("lead_candidates")
    // ATLAS discovery leads: only the verification verdict/qualification is read (never the whole raw).
    .select("id, account_id, signal_id, plan_id, status, fit_score, priority, reason, next_action, created_at, updated_at, lead_type, atlas_verdict:raw->agentory_pipeline->company_verification->>verdict, atlas_verified_at:raw->agentory_pipeline->company_verification->>verified_at, atlas_qualification:raw->agentory_pipeline->statuses->>qualification, " + LEAD_SOURCE_SIGNAL)
    .eq("workspace_id", workspaceId).gte("updated_at", since)
    .order("updated_at", { ascending: false }).limit(BRIEF_LIMITS.leads);
  const contentQ = db.from("content_item")
    .select("id, title, status, format, source_signal_id, created_at, updated_at")
    .eq("workspace_id", workspaceId).in("status", ["draft", "in_review"])
    .order("updated_at", { ascending: false }).limit(BRIEF_LIMITS.content);
  const approvalQ = db.from("approvals")
    .select("id, title, description, summary, status, created_at, plan_id, task_id, agent_slug, type")
    .eq("workspace_id", workspaceId).eq("status", "pending")
    .order("created_at", { ascending: true }).limit(BRIEF_LIMITS.approvals);
  const planQ = db.from("task_plans")
    .select("id, goal, plan_summary, user_instruction, status, created_at, updated_at")
    .eq("workspace_id", workspaceId).in("status", [...IN_FLIGHT_PLAN, "failed"]).gte("created_at", since)
    .order("created_at", { ascending: false }).limit(BRIEF_LIMITS.plans);
  const failedTaskQ = db.from("tasks")
    .select("id, plan_id, agent_slug, status, description, error_message, created_at, updated_at")
    .eq("workspace_id", workspaceId).eq("status", "failed").gte("created_at", since)
    .order("created_at", { ascending: false }).limit(BRIEF_LIMITS.failed_tasks);

  const [loaded, rawSignalRows, leadRows, contentRows, approvalRows, planRows, failedTaskRows] = await Promise.all([
    brainLoad,
    read("signal_events", signalQ, unavailable),
    read("lead_candidates", leadQ, unavailable),
    read("content_item", contentQ, unavailable),
    read("approvals", approvalQ, unavailable),
    read("task_plans", planQ, unavailable),
    read("tasks", failedTaskQ, unavailable),
  ]);

  // One real-world event = one brief item and one count (V2.2 read-time canonicalisation, canonical.ts).
  const signalRows = canonicalRows(rawSignalRows as Array<typeof rawSignalRows[number] & { id: string }>);
  const shared: SharedBrainContext | null = loaded && loaded.ok ? loaded.context : null;
  if (!shared || shared.warnings.includes("brain_unavailable")) unavailable.push("company_brain");
  const memory: OrionBrainView | null = shared ? orionView(shared, nowDate) : null;
  // A company a person rejected ("Not a fit") is left out of the brief, whatever an agent concluded.
  const team = await loadTeamRejections(db, workspaceId, shared?.decisions ?? [], BRIEF_LIMITS.memory);
  if (!team.readable) unavailable.push("team_decisions");
  const brain = brainSnapshot(shared && shared.status !== "missing" ? shared.effective_profile : null,
    shared?.onboarding_completed === true, shared);
  const goals = (memory?.goals ?? []).map((g) => ({ text: g.text, tokens: goalTokens(g.text) })).filter((g) => g.tokens.length);
  // What the Brain's memory did to this brief, so ORION can explain it.
  const influences = new Map<string, MemoryInfluence>();
  const influence = (fact: string, source: string, effect: string, ref: string) => {
    const k = `${fact}|${effect}`;
    const cur = influences.get(k) ?? { fact, source, effect, items: [] };
    if (!cur.items.includes(ref) && cur.items.length < 10) cur.items.push(ref);
    influences.set(k, cur);
  };

  // Account names and industries, same workspace only.
  const accountIds = [...new Set([
    ...signalRows.map((r) => s(r.account_id)), ...leadRows.map((r) => s(r.account_id)),
  ].filter((x): x is string => !!x))].slice(0, BRIEF_LIMITS.accounts);
  const accountRows = accountIds.length
    ? await read("accounts", db.from("accounts").select("id, name, domain, industry")
      .eq("workspace_id", workspaceId).in("id", accountIds).limit(BRIEF_LIMITS.accounts), unavailable)
    : [];
  const accounts = new Map(accountRows.map((a) => [String(a.id), a]));
  const accountName = (id: string | null, fallback: string | null = null) =>
    (id && (s(accounts.get(id)?.name) ?? s(accounts.get(id)?.domain))) ?? fallback;
  const accountIndustry = (id: string | null) => (id ? s(accounts.get(id)?.industry) : null);

  // ── signals ──
  const seenDedupe = new Set<string>();
  const signals: ExecItem[] = [];
  for (const r of signalRows) {
    const id = s(r.id);
    if (!id) continue;
    if (memory?.dismissed_signal_refs.has(id)) {
      influence("You dismissed this signal", "decision", "left out of the brief", `signal_events:${id}`);
      continue;
    }
    const dk = s(r.dedupe_key);
    if (dk) { if (seenDedupe.has(dk)) continue; seenDedupe.add(dk); }
    const nv = obj(r.normalized_value);
    const accountId = s(r.account_id);
    const name = accountName(accountId, s(nv.company_name));
    const type = s(r.signal_type) ?? "signal";
    const evidenceCategory = s(r.evidence_category);
    const typeLabel = SIGNAL_LABEL[type] ?? (evidenceCategory ? SIGNAL_LABEL[evidenceCategory] : undefined) ??
      type.replace(/_/g, " ");
    const title = clip(s(nv.title) ?? (typeof nv.signal === "string" ? s(nv.signal) : null) ?? typeLabel, 120)!;
    const when = s(r.occurred_at) ?? s(r.observed_at) ?? s(r.created_at);
    const age = daysBetween(when, now);
    const conf = (["high", "medium", "low"] as const).find((c) => c === r.confidence) ?? null;
    const reasons: string[] = [];
    let score = conf === "high" ? 30 : conf === "medium" ? 20 : conf === "low" ? 8 : 15;
    if (age !== null && age <= 2) { score += 25; reasons.push("happened in the last 2 days"); }
    else if (age !== null && age <= 7) { score += 15; reasons.push("happened this week"); }
    else score += 5;
    // LISA V2 rows carry a COUNTED verification level; trust that over the
    // column (whose `provider_verified` is a compatibility projection there).
    const lisa = obj(nv.lisa);
    const lisaVer = obj(lisa.verification);
    const lisaLevel = s(lisaVer.level);
    let lisaElevatable = true;
    if (lisaLevel) {
      const indep = n(lisaVer.independent_sources) ?? 0;
      const cat = s(lisa.category);
      const ev = s(lisa.event_date);
      const stale = !!(cat && ev && ["funding", "hiring", "expansion", "product_launch"].includes(cat) &&
        isStale(cat as "funding", ev, new Date(now)));
      if (lisaLevel === "corroborated") { score += 10; reasons.push(`corroborated by ${indep} independent sources`); }
      else if (lisaLevel === "self_reported") { score += 5; reasons.push("announced by the company itself"); }
      else if (lisaLevel === "single_source") { score -= 10; reasons.push("only one source so far (unverified)"); lisaElevatable = false; }
      else { score -= 40; reasons.push("sources contradict each other"); lisaElevatable = false; }
      if (stale) { score -= 15; reasons.push("the event is past its freshness window"); lisaElevatable = false; }
      if (!/^https?:\/\//.test(s(r.source_url) ?? "")) lisaElevatable = false;
    } else if (r.verification_status === "provider_verified") { score += 10; reasons.push("verified by the data provider"); }
    if (r.freshness === "stale") { score -= 15; reasons.push("source marks it stale"); }
    if (industryMatch(accountIndustry(accountId), brain)) { score += 15; reasons.push("in an industry you target"); }
    const domains = [
      canonicalDomain(s(accounts.get(accountId ?? "")?.domain)), canonicalDomain(s(nv.subject_identifier)),
      canonicalDomain(s(nv.company_domain)), canonicalDomain(s(r.subject_key)?.replace(/-(?=[a-z]+$)/, ".") ?? null),
    ].filter((x): x is string => !!x);
    if (competitorMatch(name, brain, domains)) { score += 12; reasons.push("a competitor you track"); }
    if (s(r.lead_candidate_id)) { score += 5; reasons.push("linked to a lead"); }
    const excluded = memory ? matchExclusion(memory.exclusions, {
      name, domain: domains[0] ?? null, industry: accountIndustry(accountId), location: s(nv.company_location),
    }) : null;
    if (excluded) {
      score -= 30; reasons.push(`matches an exclusion you set (${excluded})`);
      influence(`Exclusion: ${excluded}`, "your preference", "ranked lower", `signal_events:${id}`);
    }
    const goal = goalMatch(`${title} ${s(nv.description) ?? ""} ${name ?? ""} ${typeLabel}`, goals);
    if (goal && !excluded) {
      score += 8; reasons.push(`supports your goal: ${clip(goal, 60)}`);
      influence(`Goal: ${clip(goal, 80)}`, "Company Brain goals", "ranked higher", `signal_events:${id}`);
    }
    const rel = obj(lisa.relevance);
    // Fixture mode: synthetic test data. Kept in the brief (it is what the workspace recorded) but
    // labelled in the title itself, so no renderer can drop it, and never elevated.
    const synthetic = isFixtureRow({ id, workspace_id: workspaceId, signal_type: type, provider: s(r.provider),
      source_url: s(r.source_url), normalized_value: nv });
    if (synthetic) { lisaElevatable = false; reasons.push("SYNTHETIC test fixture — not market evidence"); }
    signals.push({
      kind: "signal", table: "signal_events", id, title: synthetic ? `[TEST FIXTURE] ${title}` : title,
      ...(synthetic ? { synthetic: true } : {}),
      occurred_at: when, route: "/signals",
      detail: clip(s(nv.description) ?? s(lisa.description), 160) ?? typeLabel,
      account_id: accountId, account_name: name, score: clamp(score), reasons,
      // An unsupported LISA claim can never read as high-confidence.
      source_confidence: lisaLevel && !lisaElevatable ? "low" : conf, category: type,
      ...(lisaLevel ? {
        source_url: /^https?:\/\//.test(s(r.source_url) ?? "") ? s(r.source_url) : null,
        lisa: {
          verification: lisaLevel, independent_sources: n(lisaVer.independent_sources) ?? 0,
          lifecycle: s(r.lifecycle_status) ?? "active", elevatable: lisaElevatable,
          why_now: s(rel.why_now), why_it_matters: s(rel.why_it_matters), suggested_action: s(rel.suggested_action),
          relevance_score: n(rel.score),
          brain_influence: (Array.isArray(rel.reasons) ? rel.reasons : []).filter((x): x is string =>
            typeof x === "string" && /Company Brain|target industry|target geography|your goal|competitor in your/i.test(x)),
        },
      } : {}),
    });
  }

  // ── leads ──
  const leads: ExecItem[] = [];
  for (const r of leadRows) {
    const id = s(r.id);
    if (!id) continue;
    if (CLOSED_LEAD.test(String(r.status ?? ""))) continue;
    const accountId = s(r.account_id);
    if ((memory && (memory.rejected_lead_refs.has(id) || (accountId && memory.rejected_lead_refs.has(accountId)))) ||
      teamRejectionText(team, { lead_ids: [id], account_ids: [accountId], domain: s(accountId ? accounts.get(accountId)?.domain : null) })) {
      influence("You rejected this lead", "decision", "left out of the brief", `lead_candidates:${id}`);
      continue;
    }
    // On a discovery lead `fit_score` is the outreach order (contact title, phone flag), not company fit.
    let fit = s(r.lead_type) === "lead_pipeline" ? null : n(r.fit_score);
    if (fit !== null && fit <= 1) fit = fit * 100;
    const pr = String(r.priority ?? "").toLowerCase();
    const reasons: string[] = [];
    let score = fit !== null ? fit * 0.6 : 30;
    if (fit !== null) reasons.push(`fit ${Math.round(fit)}/100`);
    if (pr === "high" || pr === "hot") { score += 20; reasons.push("marked high priority"); }
    else if (pr === "medium") score += 10;
    if (leadSourceSignalId(r)) { score += 10; reasons.push("backed by a buying signal"); }
    const age = daysBetween(s(r.updated_at) ?? s(r.created_at), now);
    if (age !== null && age <= 2) score += 10;
    // ATLAS discovery leads are VERIFIED only when ATLAS verified them; until then their company
    // facts are provider-reported and ORION never presents them as qualified or verified.
    const atlas = atlasVerification(r);
    if (atlas?.verification === "pending") { score -= 10; reasons.push("not verified yet: its company facts are provider-reported"); }
    if (atlas?.verification === "verified") { score += 10; reasons.push("verified by ATLAS against your criteria"); }
    if (industryMatch(accountIndustry(accountId), brain)) {
      if (atlas?.verification === "pending") { score += 5; reasons.push("provider-reported industry matches a target industry"); }
      else { score += 10; reasons.push("in an industry you target"); }
    }
    const leadAccount = accountId ? accounts.get(accountId) : undefined;
    // A company the Company Brain names itself is out of the brief; an industry label only ranks it lower.
    const named = memory ? companyRuleMatch(memory.exclusions.companies, { name: s(leadAccount?.name), domain: s(leadAccount?.domain) }) : null;
    if (named?.basis === "stated") { influence(`Exclusion: company ${named.value}`, "your preference", "left out of the brief", `lead_candidates:${id}`); continue; }
    const leadExcluded = memory ? matchExclusion(memory.exclusions, {
      name: s(leadAccount?.name), domain: canonicalDomain(s(leadAccount?.domain)), industry: accountIndustry(accountId),
    }) : null;
    if (leadExcluded) {
      score -= 30; reasons.push(`may match an exclusion you set (${leadExcluded})`);
      influence(`Exclusion: ${leadExcluded}`, "your preference", "ranked lower", `lead_candidates:${id}`);
    }
    const leadGoal = goalMatch(`${s(r.reason) ?? ""} ${s(leadAccount?.name) ?? ""} ${accountIndustry(accountId) ?? ""}`, goals);
    if (leadGoal && !leadExcluded) {
      score += 8; reasons.push(`supports your goal: ${clip(leadGoal, 60)}`);
      influence(`Goal: ${clip(leadGoal, 80)}`, "Company Brain goals", "ranked higher", `lead_candidates:${id}`);
    }
    const reasonText = s(r.lead_type) === "lead_pipeline" ? null : clip(s(r.reason), 140);
    if (reasonText) reasons.unshift(reasonText);
    const name = accountName(accountId);
    const next = atlas?.verification === "pending" ? "ask ATLAS to plan a verification (the plan is free)" : clip(s(r.next_action), 80);
    leads.push({
      kind: "lead", table: "lead_candidates", id,
      title: name ?? "Unnamed lead",
      occurred_at: s(r.updated_at) ?? s(r.created_at),
      route: `/leads?lead=${encodeURIComponent(accountId ?? id)}`,
      detail: next ? `Next: ${next}` : null,
      account_id: accountId, account_name: name, score: clamp(score), reasons,
      source_confidence: atlas?.verification === "pending" ? "low" : null, category: pr || null,
      ...(atlas ? { atlas } : {}),
    });
  }

  // ── content drafts ──
  const content: ExecItem[] = contentRows.filter((r) => s(r.id)).map((r) => {
    const age = daysBetween(s(r.updated_at) ?? s(r.created_at), now) ?? 0;
    return {
      kind: "content" as const, table: "content_item", id: String(r.id),
      title: clip(s(r.title), 100) ?? "Untitled draft",
      occurred_at: s(r.updated_at) ?? s(r.created_at),
      route: `/content?item=${encodeURIComponent(String(r.id))}`,
      detail: r.status === "in_review" ? "In review" : "Draft",
      account_id: null, account_name: null,
      score: clamp(40 + (r.status === "in_review" ? 15 : 0) + Math.min(20, age * 4)),
      reasons: [], source_confidence: null, category: s(r.status),
    };
  });

  // ── approvals: the older, the more urgent ──
  const approvals: ExecItem[] = approvalRows.filter((r) => s(r.id)).map((r) => {
    const age = daysBetween(s(r.created_at), now) ?? 0;
    return {
      kind: "approval" as const, table: "approvals", id: String(r.id),
      title: clip(s(r.title), 100) ?? "Approval needed",
      occurred_at: s(r.created_at),
      route: "/awaiting-you",
      detail: clip(s(r.description) ?? s(r.summary), 140),
      account_id: null, account_name: null,
      score: clamp(age * 10), reasons: [], source_confidence: null, category: s(r.type),
    };
  });

  // ── plans in flight, and failed work (one item per failed plan) ──
  const planTitle = (r: Row) => clip(s(r.goal) ?? s(r.plan_summary) ?? s(r.user_instruction), 100) ?? "Untitled run";
  const plans_in_flight: ExecItem[] = planRows.filter((r) => s(r.id) && IN_FLIGHT_PLAN.includes(String(r.status)))
    .map((r) => ({
      kind: "plan" as const, table: "task_plans", id: String(r.id), title: planTitle(r),
      occurred_at: s(r.created_at), route: `/plans/${encodeURIComponent(String(r.id))}`,
      detail: String(r.status), account_id: null, account_name: null, score: 30, reasons: [],
      source_confidence: null, category: s(r.status),
    }));

  const failedByPlan = new Map<string, ExecItem>();
  for (const r of planRows.filter((r) => s(r.id) && r.status === "failed")) {
    failedByPlan.set(String(r.id), {
      kind: "plan", table: "task_plans", id: String(r.id), title: planTitle(r),
      occurred_at: s(r.updated_at) ?? s(r.created_at), route: `/plans/${encodeURIComponent(String(r.id))}`,
      detail: null, account_id: null, account_name: null, score: 60, reasons: [],
      source_confidence: null, category: "failed",
    });
  }
  for (const r of failedTaskRows) {
    const id = s(r.id);
    if (!id) continue;
    const planId = s(r.plan_id);
    const err = clip(s(r.error_message), 140);
    if (planId && failedByPlan.has(planId)) {
      const p = failedByPlan.get(planId)!;
      if (!p.detail && err) p.detail = err;
      continue;
    }
    const key = planId ?? `task:${id}`;
    if (failedByPlan.has(key)) continue;
    failedByPlan.set(key, {
      kind: "task", table: "tasks", id,
      title: clip(s(r.description), 100) ?? `${s(r.agent_slug) ?? "Agent"} step failed`,
      occurred_at: s(r.updated_at) ?? s(r.created_at),
      route: planId ? `/plans/${encodeURIComponent(planId)}` : "/dashboard",
      detail: err, account_id: null, account_name: null, score: 55, reasons: [],
      source_confidence: null, category: "failed",
    });
  }

  return {
    workspace_id: workspaceId,
    generated_at: nowDate.toISOString(),
    window_days: windowDays,
    brain,
    signals,
    leads,
    content,
    approvals,
    plans_in_flight,
    failed_work: [...failedByPlan.values()],
    unavailable_sources: unavailable,
    memory_influences: [...influences.values()],
    shared_brain: shared,
  };
}
