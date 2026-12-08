// EXISTING COMPANIES, RESOLVED SERVER-SIDE (2026-12-08).
//
// "the ten companies from my previous discovery", "the companies we found earlier", "my existing
// pending leads", "those manufacturers", "the companies LISA identified" — each names companies the
// workspace ALREADY holds. They resolve here, against the recorded ATLAS batches (workforceIntelligence
// `lead_batches`) and LISA's recorded events, to ONE canonical selection the native verification
// accepts (one discovery at a time: each discovery has its own criteria). Never from the transcript,
// never by asking the user to paste names that exist.
//
// Clarification only when the reference genuinely matches more than one batch. PURE.
import type { LeadBatch } from "../workforceIntelligence.ts";
import type { ReferenceOrigin } from "./route.ts";

export interface LeadReferenceInput {
  batches: readonly LeadBatch[] | null;
  /** Where the user's words point (route.referenceOrigin): LISA's signals, ATLAS's leads, a name. */
  origin: ReferenceOrigin;
  /** The count the user stated ("the ten companies"), if any. */
  requestedCount: number | null;
  /** The user's own words for the reference (RequestV1 reference values), for "previous" / "pending". */
  referenceText: string;
  /** Canonical account ids on LISA's recorded events (signal_events.account_id), this workspace only. */
  lisaAccountIds?: readonly string[];
  /** LISA's recorded events that name a company (whether or not resolved to an account). */
  lisaCompanyEvents?: number;
  /** The discovery THIS conversation last showed (its leads' plan id), when there is one. */
  conversationPlanId?: string | null;
}

export type LeadReference =
  | { kind: "batch"; batch: LeadBatch; selection: { plan_id: string } | { account_ids: string[] }; companies: number;
      basis: "only_batch" | "latest" | "count_match" | "pending" | "lisa_accounts" | "conversation"; note: string | null }
  | { kind: "ambiguous"; candidates: LeadBatch[]; question: string }
  | { kind: "none"; reason: "no_batches" | "unreadable" | "lisa_unresolved"; message: string };

const LATEST = /\b(previous|prior|last|latest|recent|earlier|most recent|just found|you found|we found|from before)\b/i;
const PENDING = /\b(pending|unverified|not (?:yet )?verified|unqualified|not (?:yet )?qualified|still open)\b/i;

const day = (b: LeadBatch) => b.newest_at?.slice(0, 10) ?? "an unknown date";
const describe = (b: LeadBatch) => `${b.companies} compan${b.companies === 1 ? "y" : "ies"} from ${day(b)} (${b.pending} not verified yet)`;

export function resolveLeadReference(i: LeadReferenceInput): LeadReference {
  if (i.batches === null) {
    return { kind: "none", reason: "unreadable", message: "I could not read the saved companies just now, so I have not prepared anything. Nothing was run. Try again in a moment." };
  }
  // LISA's companies: the recorded events' accounts, if ATLAS already holds them.
  if (i.origin === "signals") {
    const ids = new Set(i.lisaAccountIds ?? []);
    const holding = i.batches.map((b) => ({ b, ids: b.account_ids.filter((a) => ids.has(a)) })).filter((x) => x.ids.length);
    if (holding.length === 1) {
      const { b, ids: acc } = holding[0];
      return { kind: "batch", batch: b, selection: { account_ids: acc }, companies: acc.length, basis: "lisa_accounts", note: null };
    }
    if (holding.length > 1) {
      return { kind: "ambiguous", candidates: holding.map((x) => x.b),
        question: `LISA's companies are in ${holding.length} different ATLAS discoveries, and each is verified against its own criteria. Which one first: ${holding.map((x, n) => `(${n + 1}) ${describe(x.b)}`).join("; ")}?` };
    }
    const n = i.lisaCompanyEvents ?? 0;
    return { kind: "none", reason: "lisa_unresolved",
      message: n
        ? `LISA has ${n} recorded event${n === 1 ? "" : "s"} naming companies, but none of those companies is resolved to a company record ATLAS can verify yet. That step is ATLAS identity resolution, which needs a company-data provider. Nothing was run or bought.`
        : "LISA has not recorded any market event that names a company yet, so there is nothing of LISA's to verify. Nothing was run or bought." };
  }
  if (!i.batches.length) {
    return { kind: "none", reason: "no_batches", message: "There are no saved ATLAS discovery companies in this workspace yet, so there is nothing to verify. Run a discovery first, or select companies in the Lead Library. Nothing was run or bought." };
  }
  const pick = (b: LeadBatch, basis: Extract<LeadReference, { kind: "batch" }>["basis"], note: string | null = null): LeadReference =>
    ({ kind: "batch", batch: b, selection: { plan_id: b.plan_id }, companies: b.companies, basis, note });

  const wantsPending = PENDING.test(i.referenceText);
  const pool = wantsPending ? i.batches.filter((b) => b.pending > 0) : [...i.batches];
  if (wantsPending && !pool.length) {
    return { kind: "none", reason: "no_batches", message: `Every saved ATLAS company has already been verified or rejected; none is pending. Nothing was run or bought.` };
  }
  const size = (b: LeadBatch) => (wantsPending ? b.pending : b.companies);
  if (pool.length === 1) {
    const b = pool[0];
    const note = i.requestedCount && i.requestedCount !== size(b) ? `You mentioned ${i.requestedCount}; that discovery has ${size(b)}.` : null;
    return pick(b, wantsPending ? "pending" : "only_batch", note);
  }
  const latestWords = LATEST.test(i.referenceText);
  // "those manufacturers" in a conversation that just showed a discovery means THAT discovery.
  const shown = i.conversationPlanId ? pool.find((b) => b.plan_id === i.conversationPlanId) : undefined;
  if (shown && (!i.requestedCount || size(shown) === i.requestedCount)) return pick(shown, "conversation");
  if (i.requestedCount) {
    const match = pool.filter((b) => size(b) === i.requestedCount);
    if (match.length === 1) return pick(match[0], "count_match");
    if (match.length > 1 && latestWords) return pick(match[0], "latest");
    if (match.length > 1) {
      return { kind: "ambiguous", candidates: match,
        question: `${match.length} saved discoveries have ${i.requestedCount} companies. Which one should I verify: ${match.map((b, n) => `(${n + 1}) ${describe(b)}`).join("; ")}?` };
    }
    if (latestWords) return pick(pool[0], "latest", `You mentioned ${i.requestedCount}; your latest discovery has ${size(pool[0])}.`);
    return { kind: "ambiguous", candidates: pool.slice(0, 4),
      question: `No saved discovery has exactly ${i.requestedCount} companies. Which one do you mean: ${pool.slice(0, 4).map((b, n) => `(${n + 1}) ${describe(b)}`).join("; ")}?` };
  }
  if (latestWords || wantsPending) return pick(pool[0], wantsPending ? "pending" : "latest");
  // "those manufacturers", "the companies" with several discoveries and nothing to tell them apart.
  return { kind: "ambiguous", candidates: pool.slice(0, 4),
    question: `There are ${pool.length} saved discoveries, each verified against its own criteria. Which one: ${pool.slice(0, 4).map((b, n) => `(${n + 1}) ${describe(b)}`).join("; ")}?` };
}
