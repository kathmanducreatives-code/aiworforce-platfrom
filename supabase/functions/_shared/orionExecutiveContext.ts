// PHASE O1 · ORION EXECUTIVE CONTEXT. Pure rendering plus one read-only loader.
//
// ── WHAT THE HOSTED SCENARIOS SHOWED (Brain TEST, Northwind, 2026-12-12) ────
//
//   S1  "What should we focus on this week to reach our 90-day customer goal?"
//       → 0 evidence items (the question named no pipeline word), and no
//       progress-to-goal numbers anywhere in context.
//   S2  "Which of our 10 existing leads best match our ICP?" → 8 of 10 ranked:
//       the digest was capped at 8 records although the workspace holds 10.
//   S12 "How many credits do we have left and what would verifying 10 leads
//       cost?" → routed to the daily brief; the credits question went unanswered
//       because ORION had no balance and no pricing in context.
//   All: good-fit / bad-fit examples and signal preferences, which the Company
//       Brain stores, were never shown to ORION.
//
// This module adds three facts ORION may cite — GOAL PROGRESS, CREDITS AND
// PRICING, and COMPANY BRAIN EXAMPLES AND SIGNAL PREFERENCES — and the
// deterministic predicates the router and the evidence selector use. Reads
// only, $0, for ONE workspace whose membership the caller already verified.
//
// Feature-flagged: AGENTORY_ORION_EXECUTIVE_CONTEXT=true (off by default), and
// only on top of the evidence context (AGENTORY_ORION_EVIDENCE_CONTEXT=true).

import { workspaceFact, type GroundedFact } from "./groundedFacts.ts";
import { UNLOCK_PRICES } from "./creditPricing.ts";
/**
 * The verification caps ORION quotes. Mirrors VERIFY_PROPOSED_CAPS / VERIFY_HARD_CEILINGS in
 * leadPipeline/verifyExisting.ts, copied rather than imported so ORION's router does not load the
 * provider adapters; orionExecutiveContext.test.ts fails if the two ever differ.
 */
export const ORION_VERIFY_PROPOSED_CAPS = Object.freeze({ apifyUsd: 0.25, modelUsd: 0.10 });
export const ORION_VERIFY_HARD_CEILINGS = Object.freeze({ apifyUsd: 1, modelUsd: 0.5 });
const VERIFY_PROPOSED_CAPS = ORION_VERIFY_PROPOSED_CAPS;
const VERIFY_HARD_CEILINGS = ORION_VERIFY_HARD_CEILINGS;
import type { WorkspaceTotals } from "./orionWorkspaceFacts.ts";

export const ORION_EXECUTIVE_CONTEXT_VERSION = "orion-executive-context-v1" as const;
export const ORION_EXECUTIVE_FLAG = "AGENTORY_ORION_EXECUTIVE_CONTEXT";
/** Optional pilot scope: when set, only these workspace ids get the executive context. */
export const ORION_EXECUTIVE_WORKSPACES = "AGENTORY_ORION_EXECUTIVE_WORKSPACES";

type Row = Record<string, unknown>;
/** One read's outcome: rows (or one row) and an error, as the Supabase client returns them. */
export interface ExecReadResult { data: unknown; error: unknown }
/** The narrow, read-only query surface the loader uses (select → eq → limit | maybeSingle). */
export interface ExecQuery {
  select(columns: string): ExecQuery;
  eq(column: string, value: string): ExecQuery;
  limit(count: number): PromiseLike<ExecReadResult>;
  maybeSingle(): PromiseLike<ExecReadResult>;
}
export interface ExecDb { from(table: string): ExecQuery }

const defaultRead = (k: string): string | undefined => {
  try { return (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k); } catch { return undefined; }
};

const inScope = (workspaceId: string, raw: string | undefined): boolean => {
  const scope = String(raw ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !scope.length || scope.includes(String(workspaceId).toLowerCase());
};

/**
 * On only when, for THIS workspace, the evidence context is on (flag and its own
 * AGENTORY_ORION_EVIDENCE_WORKSPACES scope) AND the executive flag is on (and
 * its scope includes the workspace). The executive facts ride on the evidence
 * digest, so they can never be on where the evidence context is off.
 */
export function orionExecutiveEnabledFor(workspaceId: string, read: (k: string) => string | undefined = defaultRead): boolean {
  if (read("AGENTORY_ORION_EVIDENCE_CONTEXT") !== "true" || !inScope(workspaceId, read("AGENTORY_ORION_EVIDENCE_WORKSPACES"))) return false;
  if (read(ORION_EXECUTIVE_FLAG) !== "true") return false;
  return inScope(workspaceId, read(ORION_EXECUTIVE_WORKSPACES));
}

export { CREDITS_QUESTION_RE, EXECUTIVE_QUESTION_RE, isCreditsQuestion, isExecutiveQuestion } from "./orionExecutiveIntent.ts";

// ── GOAL PROGRESS ──────────────────────────────────────────────────────────

export interface GoalProgressInputs {
  totals: WorkspaceTotals | null;
  /**
   * Accounts whose free-text stage says customer / won, or null when the read
   * failed. Agentory has no won-deal stage of its own, so 0 is NOT "no
   * customers": it is rendered as not tracked.
   */
  customers: number | null;
}

const s = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});
const okVal = (c: { status: string; value?: number } | undefined): number | null =>
  c && c.status === "ok" && typeof c.value === "number" ? c.value : null;

/** The goals the Brain stores, as [label, text] — an object of strings or a list of strings/objects. */
export function brainGoals(profile: Row | null | undefined): Array<[string, string]> {
  const g = obj(profile).goals;
  if (Array.isArray(g)) {
    return g.map((x, n) => {
      const text = s(x) ?? s(obj(x).goal) ?? s(obj(x).text) ?? s(obj(x).description);
      return text ? [s(obj(x).type) ?? `goal ${n + 1}`, text] as [string, string] : null;
    }).filter((x): x is [string, string] => !!x);
  }
  return Object.entries(obj(g)).map(([k, v]) => [k, s(v)] as const).filter((x): x is [string, string] => !!x[1]);
}

/** One measured line per goal: what Agentory records against it, or that it is not tracked here. */
export function goalProgressLine(text: string, i: GoalProgressInputs): string {
  const t = text.toLowerCase();
  const target = (re: RegExp) => { const m = t.match(re); return m ? Number(m[1]) : null; };
  const qualified = okVal(i.totals?.leads_qualified);
  const accountsQualified = okVal(i.totals?.accounts_qualified);
  const leads = okVal(i.totals?.leads);
  const parts: string[] = [];
  if (/\bqualified (?:sales )?(?:opportunit|leads?)/.test(t)) {
    const n = target(/(\d+)\s+qualified/);
    parts.push(qualified == null
      ? "qualified leads: COULD NOT BE READ"
      : `${qualified}${n ? ` / ${n}` : ""} qualified (leads with status qualified${accountsQualified != null ? `; ${accountsQualified} accounts at stage qualified` : ""}; ${leads ?? "?"} lead candidates in total)`);
  }
  if (/\b(?:customers?|clients?)\b/.test(t)) {
    const n = target(/(\d+)\s+(?:new\s+)?(?:b2b\s+)?(?:customers?|clients?)/);
    parts.push(i.customers == null
      ? "customers won: COULD NOT BE READ (not zero)"
      : i.customers === 0
      ? `customers won: NOT TRACKED in Agentory${n ? ` (target ${n})` : ""} — Agentory records no won deals or customer stage, so the current number is unknown, not 0; ask the user for it`
      : `${i.customers}${n ? ` / ${n}` : ""} accounts marked customer/won in Agentory (deals recorded only elsewhere are not counted)`);
  }
  if (/\bmeetings?\b/.test(t)) parts.push("meetings booked: NOT TRACKED in Agentory");
  if (/\bposts?\b/.test(t)) parts.push("posts published: NOT TRACKED in this context");
  if (/\bhire|hiring\b/.test(t)) parts.push("hiring progress: NOT TRACKED in Agentory");
  if (/\bmonitor/.test(t)) {
    const on = okVal(i.totals?.monitoring_enabled);
    parts.push(on == null ? "monitoring: COULD NOT BE READ" : `${on} monitoring subjects enabled`);
  }
  const window = t.match(/\bwithin (?:the next )?(\d+)\s*(days?|weeks?|months?)\b|\bper (week|month)\b/);
  const when = window ? (window[3] ? ` (a per-${window[3]} target)` : ` (window: ${window[1]} ${window[2]}; NO START DATE is recorded, so time elapsed or remaining cannot be computed)`) : "";
  return parts.length ? `${parts.join("; ")}${when}` : `no Agentory measure for this goal${when}`;
}

export function goalProgressFact(profile: Row | null | undefined, i: GoalProgressInputs): GroundedFact[] {
  const goals = brainGoals(profile);
  if (!goals.length) return [workspaceFact("GOAL PROGRESS: the Company Brain records no goals.", "orion_executive.goal_progress")];
  return [workspaceFact([
    "GOAL PROGRESS — each Company Brain goal against what Agentory records for this workspace now. Use these numbers when the user asks about priorities, focus or progress; 'NOT TRACKED' is missing data, never zero progress.",
    ...goals.map(([k, text]) => `  - ${k}: "${text.slice(0, 160)}" → ${goalProgressLine(text, i)}`),
  ].join("\n"), "orion_executive.goal_progress")];
}

// ── CREDITS AND PRICING ────────────────────────────────────────────────────

export interface CreditState {
  balance: { status: "ok"; balance: number; reserved: number } | { status: "missing" } | { status: "failed" };
  /** Settled spend by transaction kind (credits), when the ledger could be read. */
  spentByKind: Record<string, number> | null;
  granted: number | null;
  /** Adjustment rows (direction not recorded) and still-open reservations, when the ledger was read. */
  adjustments?: number;
  open?: number;
}

/**
 * Credit-ledger kinds (credit_transactions_kind_check). Spend is the settled
 * `actual_credits` of the spending kinds; an open reservation is not spend
 * (the balance row already holds it as reserved). `adjustment` carries no
 * direction (credits are stored as values >= 0), so it is counted, not summed.
 */
const SPEND_KINDS = new Set(["provider_call", "monitoring_call", "founder_unlock", "contact_unlock"]);
export function summarizeCreditTransactions(rows: readonly Row[]): { spentByKind: Record<string, number>; granted: number; adjustments: number; open: number } {
  const spentByKind: Record<string, number> = {};
  let granted = 0, adjustments = 0, open = 0;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  for (const r of rows) {
    const kind = s(r.kind) ?? "unknown";
    const status = s(r.status) ?? "";
    if (kind === "grant") { granted += n(r.actual_credits); continue; }
    if (kind === "adjustment") { adjustments++; continue; }
    if (status === "reserved") { open++; continue; }
    if (SPEND_KINDS.has(kind) || kind === "unknown") spentByKind[kind] = (spentByKind[kind] ?? 0) + n(r.actual_credits);
  }
  return { spentByKind, granted, adjustments, open };
}

export function creditsFact(c: CreditState): GroundedFact[] {
  const bal = c.balance.status === "ok"
    ? `Balance: ${c.balance.balance} credits available${c.balance.reserved ? ` (${c.balance.reserved} reserved for work in progress)` : ""}.`
    : c.balance.status === "missing"
    ? "Balance: no credit balance is recorded for this workspace."
    : "Balance: COULD NOT BE READ (retrieval failed — this is not zero).";
  const spent = c.spentByKind
    ? Object.entries(c.spentByKind).filter(([, v]) => v > 0).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(", ") || "none"
    : "could not be read";
  const prices = Object.entries(UNLOCK_PRICES).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(", ");
  return [workspaceFact([
    "CREDITS AND PRICING — read from this workspace's credit ledger just now, and Agentory's price list. Answer credit and cost questions from this; never invent a price.",
    `  - ${bal}${c.granted != null ? ` Credits granted so far: ${c.granted}.` : ""} Credits spent so far (settled), by kind: ${spent}.` +
      (c.adjustments ? ` ${c.adjustments} manual adjustment(s) are recorded; their direction is not shown here.` : "") +
      (c.open ? ` ${c.open} reservation(s) are still open (held, not yet spent).` : ""),
    `  - Credit prices per item: ${prices}. A LISA monitoring plan states its own credit estimate per scan on its plan card.`,
    `  - Verifying EXISTING leads (ATLAS) is not priced in credits: it runs under provider-dollar caps the owner approves on the verification card — the plan proposes its own worst case, at most $${VERIFY_PROPOSED_CAPS.apifyUsd.toFixed(2)} provider + $${VERIFY_PROPOSED_CAPS.modelUsd.toFixed(2)} model per run unless the owner sets another limit; hard ceilings $${VERIFY_HARD_CEILINGS.apifyUsd.toFixed(2)} + $${VERIFY_HARD_CEILINGS.modelUsd.toFixed(2)}. The exact worst case for a given set of leads is shown on that card; give the caps, not a made-up per-lead figure.`,
    "  - Chat answers and drafts are model calls recorded in dollars, not charged as credits.",
    "  - Nothing is spent without the user's approval; say which card approves it.",
  ].join("\n"), "orion_executive.credits")];
}

// ── COMPANY BRAIN EXAMPLES AND SIGNAL PREFERENCES ──────────────────────────

const list = (v: unknown): string[] => (Array.isArray(v) ? v : []).map((x) => {
  if (typeof x === "string") return x.trim();
  const o = obj(x);
  const name = s(o.name) ?? s(o.company) ?? s(o.domain);
  const why = s(o.reason) ?? s(o.why) ?? s(o.notes);
  return name ? (why ? `${name} (${why})` : name) : "";
}).filter(Boolean).slice(0, 12);

/**
 * The canonical Company Brain fields this fact uses (SharedBrainContext.canonical):
 * compiled from the EFFECTIVE profile, so approved memory is folded in.
 */
export interface CanonicalBrainSlice {
  positive_examples: readonly string[];
  negative_examples: readonly string[];
  disqualifiers?: { industries_explicit?: readonly string[]; company_types?: readonly string[] } | null;
}

/**
 * Fit examples and stated disqualifiers come from the CANONICAL Brain when it is
 * given (the same object ATLAS and LISA read); signal preferences — which the
 * canonical object compiles into targeting rather than keeping as a block —
 * come from the effective profile it was compiled from.
 */
export function brainExamplesFact(profile: Row | null | undefined, canonical: CanonicalBrainSlice | null = null): GroundedFact[] {
  const p = obj(profile);
  const pos = canonical ? list([...canonical.positive_examples]) : list(p.positive_examples);
  const neg = canonical ? list([...canonical.negative_examples]) : list(p.negative_examples);
  const stated = canonical?.disqualifiers
    ? [...(canonical.disqualifiers.industries_explicit ?? []), ...(canonical.disqualifiers.company_types ?? [])].filter(Boolean)
    : [];
  const sp = obj(p.signal_preferences);
  const prefLines = Object.entries(sp)
    .map(([k, v]) => [k.replace(/_/g, " "), Array.isArray(v) ? v.map(String).filter(Boolean).join(", ") : s(v)] as const)
    .filter(([, v]) => !!v)
    .map(([k, v]) => `    · ${k}: ${v}`);
  return [workspaceFact([
    "COMPANY BRAIN — FIT EXAMPLES AND SIGNAL PREFERENCES (the owner's own judgement; use them to rank and to explain fit):",
    `  - Good-fit examples: ${pos.length ? pos.join("; ") : "none recorded"}.`,
    `  - Bad-fit examples: ${neg.length ? neg.join("; ") : "none recorded"}.`,
    ...(stated.length ? [`  - Stated disqualifiers (canonical Brain, including approved exclusions): ${[...new Set(stated)].slice(0, 20).join(", ")}.`] : []),
    prefLines.length ? "  - Signal preferences (what makes a signal relevant; disqualifiers rule a signal out):" : "  - Signal preferences: none recorded.",
    ...prefLines,
    "  - A signal about a company outside the Brain's target size or matching a disqualifier is NOT a priority, however large the event; say why.",
  ].join("\n"), "orion_executive.brain_examples")];
}

// ── LOADER ─────────────────────────────────────────────────────────────────

const CUSTOMER_STAGE_RE = /^(?:customer|client|won|closed[_ ]?won)$/i;

/**
 * Read the credit ledger and customer stages for ONE workspace whose membership
 * the caller has verified, and render the three executive facts. Never throws:
 * a failed read becomes "could not be read", never zero.
 */
export async function loadExecutiveFacts(db: ExecDb, i: {
  workspaceId: string; profile: Row | null | undefined; totals: WorkspaceTotals | null;
  /** The canonical Brain (SharedBrainContext.canonical), when loaded. */
  canonical?: CanonicalBrainSlice | null;
}): Promise<GroundedFact[]> {
  const ws = i.workspaceId;
  const safe = async <T>(f: () => Promise<T>): Promise<T | null> => { try { return await f(); } catch { return null; } };
  const [bal, tx, accounts] = await Promise.all([
    safe(async () => await db.from("workspace_credit_balances").select("workspace_id, balance_credits, reserved_credits").eq("workspace_id", ws).maybeSingle()),
    safe(async () => await db.from("credit_transactions").select("workspace_id, kind, status, reserved_credits, actual_credits").eq("workspace_id", ws).limit(5000)),
    safe(async () => await db.from("accounts").select("workspace_id, stage").eq("workspace_id", ws).limit(5000)),
  ]);
  const balRow = bal && !bal.error ? (bal.data as Row | null) : undefined;
  const balance: CreditState["balance"] = balRow === undefined ? { status: "failed" }
    : !balRow || (balRow.workspace_id !== undefined && balRow.workspace_id !== ws) ? { status: "missing" }
    : { status: "ok", balance: Number(balRow.balance_credits ?? 0), reserved: Number(balRow.reserved_credits ?? 0) };
  const txRows = tx && !tx.error ? ((tx.data ?? []) as Row[]).filter((r) => r.workspace_id === undefined || r.workspace_id === ws) : null;
  const summary = txRows ? summarizeCreditTransactions(txRows) : null;
  const accRows = accounts && !accounts.error ? ((accounts.data ?? []) as Row[]).filter((r) => r.workspace_id === undefined || r.workspace_id === ws) : null;
  const customers = accRows ? accRows.filter((r) => CUSTOMER_STAGE_RE.test(String(r.stage ?? "").trim())).length : null;
  return [
    ...goalProgressFact(i.profile, { totals: i.totals, customers }),
    ...creditsFact({ balance, spentByKind: summary?.spentByKind ?? null, granted: summary ? summary.granted : null,
      adjustments: summary?.adjustments, open: summary?.open }),
    ...brainExamplesFact(i.profile, i.canonical ?? null),
  ];
}
