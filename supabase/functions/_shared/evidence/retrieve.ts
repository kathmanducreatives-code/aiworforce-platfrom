// UNIFIED EVIDENCE RETRIEVAL. Reads stored records only — $0, no provider calls.
//
// Authorization first: a caller passes the authenticated user, and the Company
// Brain loader's membership check decides access for the whole retrieval. A
// refusal returns nothing from any source. Service callers that authorized
// upstream pass `skipMembershipCheck` (daily-brief, schedulers), as with the loader.
//
// Every source is read in its own try: one unavailable table degrades to a
// named gap in `sources`, never a thrown request and never a silent empty.

import { LEAD_SOURCE_SIGNAL, leadSourceSignalId } from "../leadPipeline/leadSignal.ts";
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "../companyBrainContextLoader.ts";
import { WEB_EVIDENCE_TABLE } from "../webEvidenceStore.ts";
import {
  applyFreshness, classFromBrain, classFromLisa, concerns, dedupeEvidence, rankEvidence,
  type EvidenceItem, type EvidenceSourceType,
} from "./model.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EvidenceDb = { from(table: string): any };

export interface RetrieveInput {
  workspaceId: string;
  userId?: string;
  skipMembershipCheck?: boolean;
  /** Narrow to one company. Omitted: the workspace's recent evidence. */
  subject?: { name?: string | null; domain?: string | null } | null;
  now?: Date;
  limit?: number;
  /**
   * R1.2: cap EACH source at this many items instead of the whole result at
   * `limit`. Ranking puts lead inferences above unverified signals, so a global
   * cap of 50 over 61 leads + 37 signals returned no signal at all. Opt-in, so
   * other callers (daily-brief) are unchanged.
   */
  perSourceLimit?: number;
  /** Only these lead records (companyGate.ts), instead of the newest ones. */
  leadIds?: readonly string[];
}

export type SourceStatus = "ok" | "empty" | "unavailable" | "skipped";

export interface RetrieveResult {
  ok: boolean;
  refused?: "forbidden" | "not_found";
  items: EvidenceItem[];
  sources: Record<EvidenceSourceType, SourceStatus>;
  brain: SharedBrainContext | null;
  cost: { usd: 0; paid_calls: 0 };
}

type Row = Record<string, unknown>;
const o = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});
const s = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const domainOf = (u: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, "") : null; } catch { return null; } };
const squash = (v: string | null) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
/**
 * D1 · A SOURCE'S HOST IS NOT THE COMPANY'S DOMAIN. A signal read from prnewswire.com or a local
 * paper used to take that host as the company's domain, so two companies from one wire shared a
 * domain, and a follow-up ("research the second one") pointed ATLAS at the publisher. The host is
 * used only when it is the company's own site: its first label is the company's name, or the start
 * of it (≥ 4 letters: acme.com for "Acme Fabrication"). A word in common is not enough
 * (industryweek.com is not "Industry Corp").
 */
export function ownSiteDomain(url: string | null, companyName: string | null): string | null {
  const host = domainOf(url);
  const label = squash(host?.split(".")[0] ?? "");
  const name = squash(companyName);
  if (!host || !label || !name) return null;
  return label === name || (label.length >= 4 && name.startsWith(label)) ? host : null;
}
const VERDICTS = new Set(["qualified", "pending", "rejected"]);
/** Days a stored ATLAS verification stays current (its record's size-band window). */
const VERIFICATION_FRESH_DAYS = 90;

function brainItems(ctx: SharedBrainContext, now: Date): EvidenceItem[] {
  // Approved facts and decisions only — proposals never reach `facts`.
  return [...ctx.facts, ...ctx.decisions].map((m) => {
    const value = typeof m.value === "string" ? m.value : JSON.stringify(m.value);
    // Brain memory is workspace knowledge; `scope_ref` is a record id, never a company name.
    const scopeName = null;
    const retrieved = now.toISOString();
    return {
      id: `company_brain:${m.id}`, workspace_id: ctx.workspace_id, source_type: "company_brain" as const,
      source_url: m.source_url, published_at: null, retrieved_at: retrieved,
      subject: { name: scopeName, domain: null },
      content: `${m.fact_key.replace(/_/g, " ")}: ${value}`,
      verification: classFromBrain(m.verification_status, m.lifecycle_status),
      confidence: m.confidence,
      permissions: { scope: "workspace" as const, workspace_id: ctx.workspace_id },
      provenance: { table: "company_brain_memory", record_id: m.id },
    };
  });
}

function leadItem(r: Row, ws: string, now: Date): EvidenceItem {
  const acct = o(r.accounts);
  const created = s(r.created_at) ?? now.toISOString();
  const status = s(r.status) ?? "unknown";
  const reason = s(r.reason);
  // `fit_score` and, on lead_pipeline rows, `reason` are the discovery OUTREACH order (contact title,
  // phone flag, industry words): not evidence about the company, so neither is served as evidence.
  const about = s(r.lead_type) === "lead_pipeline" ? (s(acct.industry) ? `provider-reported industry ${s(acct.industry)}` : null) : reason;
  const title = s(o(r.contacts).title);
  return {
    id: `lead:${r.id}`, workspace_id: ws, source_type: "lead",
    source_url: s(acct.linkedin_url), published_at: null, retrieved_at: created,
    subject: { name: s(acct.name), domain: s(acct.domain) },
    content: `Lead ${status}${about ? ` — ${about}` : ""}`,
    // An agent's reason or a provider's label, not a sourced fact.
    verification: applyFreshness("inference", "lead", { published_at: null, retrieved_at: created }, now),
    confidence: "medium",
    permissions: { scope: "workspace", workspace_id: ws },
    provenance: { table: "lead_candidates", record_id: String(r.id) },
    d2: {
      account_id: s(r.account_id), linkedin_url: s(acct.linkedin_url), industry: s(acct.industry), location: s(acct.location),
      employee_count: acct.employee_count == null ? null : String(acct.employee_count), eligibility: s(r.d2_eligibility),
      qualification_checks: r.d2_qualification_checks ?? null, verification_checks: r.d2_verification_checks ?? null, verification_facts: r.d2_verification_facts ?? null,
      decided_by: s(r.d2_decided_by),
      verification: s(r.d2_verification_version) ? {
        version: s(r.d2_verification_version), identity: s(r.d2_verification_identity),
        website: { status: s(r.d2_website_status), quote: s(r.d2_website_quote), url: s(r.d2_website_url) },
      } : null,
    },
    ...(title || s(r.contact_id) ? { person: { title, role_verified: s(r.contact_verification) === "verified", readiness: s(r.outreach_readiness) } } : {}),
    atlas: (() => {
      const verdict = s(r.atlas_verdict);
      const at = s(r.atlas_verified_at);
      const t = at ? Date.parse(at) : NaN;
      const stale = !!verdict && (String(r.atlas_verification_stale ?? "") === "true" ||
        !Number.isFinite(t) || now.getTime() - t > VERIFICATION_FRESH_DAYS * 86_400_000);
      return { verdict: verdict && VERDICTS.has(verdict) ? verdict as "qualified" | "pending" | "rejected" : null, verified_at: at, stale, signal_id: s(r.signal_id) };
    })(),
  };
}

function signalItem(r: Row, ws: string, now: Date): EvidenceItem {
  const nv = o(r.normalized_value);
  const lisa = o(nv.lisa);
  const company = o(lisa.company);
  const ver = o(lisa.verification);
  const url = s(r.source_url) ?? s(lisa.source_url);
  // D1 · ONLY A REPORTED DATE IS AN EVENT DATE. `occurred_at` is the event date only when its basis
  // says the source reported it; a row whose basis is anything else (unknown, observed, ingested)
  // has no event date, and must never read as an event that happened when it was observed.
  const basis = s(r.occurred_at_basis);
  const published = s(lisa.event_date) ?? (basis && basis !== "source_reported" ? null : s(r.occurred_at));
  const retrieved = s(r.observed_at) ?? now.toISOString();
  const cls = classFromLisa(s(ver.level), s(r.lifecycle_status), s(r.verification_status));
  const title = s(lisa.title) ?? s(nv.title) ?? s(r.signal_type) ?? "signal";
  const desc = s(lisa.description) ?? s(nv.description);
  const conf = s(ver.confidence) ?? s(r.confidence);
  // Fixture mode (provider "fixture", *.example.test sources): synthetic, never market evidence.
  const synthetic = s(r.provider) === "fixture" || /\.example\.test\b/i.test(url ?? "");
  return {
    id: `lisa_signal:${r.id}`, workspace_id: ws, source_type: "lisa_signal",
    source_url: url, published_at: published, retrieved_at: retrieved,
    subject: { name: s(company.name) ?? s(nv.company_name) ?? s(r.subject_key), domain: s(company.domain) ?? ownSiteDomain(url, s(company.name) ?? s(nv.company_name)) },
    ...(s(lisa.category) ? { event_type: s(lisa.category)! } : {}),
    content: `${synthetic ? "TEST FIXTURE (synthetic, not market evidence): " : ""}${desc ? `${title} — ${desc}` : title}`,
    ...(synthetic ? { synthetic: true } : {}),
    verification: applyFreshness(cls, "lisa_signal", { published_at: published, retrieved_at: retrieved }, now),
    confidence: conf === "high" || conf === "low" ? conf : "medium",
    permissions: { scope: "workspace", workspace_id: ws },
    provenance: { table: "signal_events", record_id: String(r.id) },
  };
}

function pageItem(r: Row, ws: string, domain: string, now: Date): EvidenceItem {
  const fetched = s(r.fetched_at) ?? now.toISOString();
  const text = (s(r.source_text) ?? "").slice(0, 400);
  return {
    id: `web_page:${s(r.source_url)}`, workspace_id: ws, source_type: "web_page",
    source_url: s(r.source_url), published_at: null, retrieved_at: fetched,
    subject: { name: null, domain },
    content: `${s(r.page_intent) ?? "page"}: ${text}`,
    // The company's own page: one source, about itself.
    verification: applyFreshness("single_source", "web_page", { published_at: null, retrieved_at: fetched }, now),
    confidence: "medium",
    permissions: { scope: "workspace", workspace_id: ws },
    provenance: { table: WEB_EVIDENCE_TABLE, record_id: String(s(r.source_url)) },
  };
}

export async function retrieveEvidence(db: EvidenceDb, i: RetrieveInput): Promise<RetrieveResult> {
  const now = i.now ?? new Date();
  const limit = Math.min(Math.max(i.limit ?? 20, 1), 50);
  const sources: Record<EvidenceSourceType, SourceStatus> = {
    company_brain: "unavailable", lead: "unavailable", lisa_signal: "unavailable", web_page: "skipped",
  };
  const cost = { usd: 0 as const, paid_calls: 0 as const };

  // AUTHORIZATION. A refusal is final: no source is read.
  let brain: SharedBrainContext | null = null;
  try {
    const r = await loadCompanyBrainContext(db as unknown as LoaderDb, i.workspaceId,
      i.skipMembershipCheck ? { skipMembershipCheck: true, now } : { userId: i.userId, now });
    if (!r.ok) return { ok: false, refused: r.error, items: [], sources, brain: null, cost };
    brain = r.context;
  } catch {
    // The loader could not run. Without a membership answer nothing else may be read.
    if (!i.skipMembershipCheck) return { ok: false, refused: "forbidden", items: [], sources, brain: null, cost };
  }

  const items: EvidenceItem[] = [];
  if (brain) {
    const b = brainItems(brain, now);
    items.push(...b);
    sources.company_brain = b.length ? "ok" : "empty";
  }

  try {
    let leadQ = db.from("lead_candidates")
      // D1: the verification verdict and the LISA event behind a hand-off lead (never the whole raw).
      .select("id, account_id, contact_id, lead_type, status, reason, created_at, signal_id, " + LEAD_SOURCE_SIGNAL + ", plan_id, atlas_verdict:raw->agentory_pipeline->company_verification->>verdict, atlas_verified_at:raw->agentory_pipeline->company_verification->>verified_at, atlas_verification_stale:raw->agentory_pipeline->company_verification->>stale, " +
        // D2 read model: the stored checks and facts, by named path (never the whole raw).
        "d2_eligibility:raw->agentory_pipeline->statuses->>qualification, d2_qualification_checks:raw->agentory_pipeline->qualification->checks, " +
        "d2_verification_checks:raw->agentory_pipeline->company_verification->checks, d2_verification_facts:raw->agentory_pipeline->company_verification->facts, " +
        // What the D2 bridge needs to weigh a verified check (evidenceAuthority): who decided, which
        // verifier, the identity match and the website reading — named fields, never the whole record.
        "d2_decided_by:raw->agentory_pipeline->qualification->>decided_by, d2_verification_version:raw->agentory_pipeline->company_verification->>version, " +
        "d2_verification_identity:raw->agentory_pipeline->company_verification->record->>identity, " +
        "d2_website_status:raw->agentory_pipeline->company_verification->website->item->>status, d2_website_quote:raw->agentory_pipeline->company_verification->website->>quote, " +
        "d2_website_url:raw->agentory_pipeline->company_verification->website->>url, " +
        // The person on file: the title only (buyer match), never a name or a number.
        "contact_verification:raw->agentory_pipeline->contact_verification->>status, outreach_readiness:raw->agentory_pipeline->statuses->>outreachReadiness, contacts(title), " +
        "accounts(name, domain, linkedin_url, industry, employee_count, location)")
      .eq("workspace_id", i.workspaceId);
    if (i.leadIds) leadQ = leadQ.in("id", [...i.leadIds]);
    const { data, error } = await leadQ.order("created_at", { ascending: false }).limit(100);
    if (!error) {
      const rows = (data ?? []) as Row[];
      // D1 · THE LISA EVENT BEHIND A HAND-OFF LEAD. The ATLAS hand-off records the event on its
      // discovery plan (`task_plans.plan.lead_pipeline.source_signal.id`), not on the lead, so a
      // lead without `signal_id` is linked through its `plan_id` — the same resolution lead-pipeline
      // uses (lisaHeldForLeads). Read-only, this workspace only; a failed read links nothing.
      const planIds = [...new Set(rows.filter((r) => !leadSourceSignalId(r) && s(r.plan_id)).map((r) => s(r.plan_id)!))];
      const planSignal = new Map<string, string>();
      if (planIds.length) {
        try {
          const { data: plans, error: pe } = await db.from("task_plans").select("id, workspace_id, plan").eq("workspace_id", i.workspaceId).in("id", planIds.slice(0, 100));
          if (!pe) for (const p of (plans ?? []) as Row[]) {
            const sid = s(o(o(o(p.plan).lead_pipeline).source_signal).id);
            if (sid && (p.workspace_id === undefined || p.workspace_id === i.workspaceId)) planSignal.set(String(p.id), sid);
          }
        } catch { /* no link */ }
      }
      items.push(...rows.map((r) => leadItem({ ...r, signal_id: leadSourceSignalId(r) ?? (s(r.plan_id) ? planSignal.get(s(r.plan_id)!) ?? null : null) }, i.workspaceId, now)));
      sources.lead = rows.length ? "ok" : "empty";
    }
  } catch { /* stays unavailable */ }

  try {
    const { data, error } = await db.from("signal_events")
      .select("id, signal_type, lifecycle_status, verification_status, confidence, occurred_at, occurred_at_basis, observed_at, source_url, subject_key, provider, normalized_value")
      .eq("workspace_id", i.workspaceId).order("observed_at", { ascending: false }).limit(100);
    if (!error) {
      const rows = (data ?? []) as Row[];
      items.push(...rows.map((r) => signalItem(r, i.workspaceId, now)));
      sources.lisa_signal = rows.length ? "ok" : "empty";
    }
  } catch { /* stays unavailable */ }

  // Cached company pages, only for a named domain (already bought; reading is free).
  const domain = s(i.subject?.domain ?? null)?.toLowerCase().replace(/^www\./, "") ?? null;
  if (domain) {
    try {
      const { data, error } = await db.from(WEB_EVIDENCE_TABLE)
        .select("source_url, page_intent, source_text, fetched_at, status")
        .eq("workspace_id", i.workspaceId).eq("domain", domain)
        .order("fetched_at", { ascending: false }).limit(20);
      if (error) sources.web_page = "unavailable";
      else {
        const rows = ((data ?? []) as Row[]).filter((r) => r.status === "ok" && s(r.source_text));
        items.push(...rows.map((r) => pageItem(r, i.workspaceId, domain, now)));
        sources.web_page = rows.length ? "ok" : "empty";
      }
    } catch { sources.web_page = "unavailable"; }
  }

  // Workspace isolation, enforced again on the output: a row from any other
  // workspace (a misconfigured client, a join) is dropped, never served.
  const own = items.filter((x) => x.workspace_id === i.workspaceId);
  const scoped = i.subject && (i.subject.name || i.subject.domain)
    ? own.filter((x) => concerns(x, i.subject!) || (x.source_type === "company_brain" && !x.subject.name))
    : own;
  // Named leads are all returned: a second record of one company is a question asked, not a repeat.
  const ranked = rankEvidence(i.leadIds ? [...scoped.filter((x) => x.source_type === "lead"), ...dedupeEvidence(scoped.filter((x) => x.source_type !== "lead"))] : dedupeEvidence(scoped));
  if (i.perSourceLimit) {
    const cap = Math.min(Math.max(i.perSourceLimit, 1), 100);
    const seen: Record<string, number> = {};
    return { ok: true, items: ranked.filter((x) => (seen[x.source_type] = (seen[x.source_type] ?? 0) + 1) <= cap), sources, brain, cost };
  }
  return { ok: true, items: ranked.slice(0, limit), sources, brain, cost };
}
