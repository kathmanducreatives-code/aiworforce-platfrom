// AUTHORIZED COMPANY RESEARCH — the spending rules around the onboarding reads.
//
// The website reader (Firecrawl) and the LinkedIn reader (Apify) already exist;
// this decides whether one may run, and what it may cost:
//
//   1. nothing runs without the person's authorization, which names a credit limit;
//   2. a completed read of the same address in the last 30 days is reused, free;
//   3. a run is claimed BEFORE it is paid for. Its id is derived from workspace +
//      source + authorization, so a double click, a second tab or a reload meets
//      the same row instead of buying the read again;
//   4. credits are reserved through the shared ledger and settled for what was
//      actually read. A start nobody answered is held, never refunded on a guess;
//   5. a failed read is never retried here. Trying again takes a new authorization.
//
// Pure apart from the injected store, ledger and readers, so all of it is tested
// without a provider.

import {
  authorizeProviderCall, creditSettlementFor, settleProviderCall,
  type CreditDb, type CreditEnforcementMode,
} from "../creditAuthorization.ts";
import { normalizeCompanyLinkedInUrl, sanitizeUrl } from "../structuredCompanyEnrichment.ts";
import type { CompanyLinkedInResult } from "./companyLinkedIn.ts";
import type { CompanyWebsiteResult } from "./companyWebsite.ts";

export type ResearchSource = "website" | "linkedin";
export const RESEARCH_SOURCES: readonly ResearchSource[] = ["website", "linkedin"];

/** Pages one authorized website read may fetch. */
export const AUTHORIZED_PAGES = 8;
export const PAGE_CONCURRENCY = 3;
/** The most each source can cost, in credits: the site map and its pages; one company profile. */
export const SOURCE_MAX_CREDITS: Readonly<Record<ResearchSource, number>> = { website: AUTHORIZED_PAGES + 1, linkedin: 1 };
export const REUSE_DAYS = 30;
/** A claimed run with no result after this long was interrupted. */
export const STALE_PENDING_MS = 5 * 60_000;

export interface ResearchAuthorization { id: string; accepted_at: string; max_credits: number }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseResearchAuthorization(v: unknown): ResearchAuthorization | null {
  const o = v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
  if (!o || typeof o.id !== "string" || !UUID.test(o.id)) return null;
  if (typeof o.accepted_at !== "string" || !Number.isFinite(Date.parse(o.accepted_at))) return null;
  if (typeof o.max_credits !== "number" || !Number.isInteger(o.max_credits) || o.max_credits < 1) return null;
  return { id: o.id.toLowerCase(), accepted_at: new Date(Date.parse(o.accepted_at)).toISOString(), max_credits: o.max_credits };
}

/** The sources a request names, or null when it names none or anything unknown. */
export function parseResearchSources(v: unknown): ResearchSource[] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const out = RESEARCH_SOURCES.filter((s) => v.includes(s));
  return v.every((x) => (RESEARCH_SOURCES as readonly unknown[]).includes(x)) ? out : null;
}

/**
 * The address a read is recorded and reused under. Null when it is not a public
 * page of the right kind: a private, local or numeric host is never sent to a reader.
 */
export function canonicalResearchUrl(source: ResearchSource, raw: string): string | null {
  if (source === "linkedin") return normalizeCompanyLinkedInUrl(raw);
  const clean = sanitizeUrl(raw);
  if (!clean) return null;
  const u = new URL(clean);
  const host = u.hostname.toLowerCase();
  if (u.port || !/\.[a-z][a-z0-9-]*[a-z0-9]$/.test(host) || /\.(local|localhost|internal|lan|home|arpa)$/.test(host)) return null;
  if (/(^|\.)linkedin\.com$/.test(host)) return null;
  return `${u.protocol}//${host}${u.pathname.replace(/\/+$/, "")}`;
}

/** Same workspace, source and authorization → the same run id. */
export async function researchRunId(workspaceId: string, source: ResearchSource, authorizationId: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`onboarding-research:${workspaceId}:${source}:${authorizationId}`)));
  d[6] = (d[6] & 0x0f) | 0x80; // version 8: a name-derived id
  d[8] = (d[8] & 0x3f) | 0x80;
  const h = [...d.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface ResearchRunRow {
  id: string;
  source_type: string;
  status: string;
  source_url: string | null;
  input: Record<string, unknown> | null;
  output: Record<string, unknown> | null;
  error_message: string | null;
  created_at: string;
}

/** This workspace's research runs. Every method is already scoped to it. */
export interface ResearchRunStore {
  /** Insert a pending run. False when the id is taken. Throws when it cannot be written. */
  claim(run: { id: string; source: ResearchSource; url: string; input: Record<string, unknown> }): Promise<boolean>;
  get(id: string): Promise<ResearchRunRow | null>;
  latestCompleted(source: ResearchSource, url: string, sinceIso: string, providerMode: string): Promise<ResearchRunRow | null>;
  finish(id: string, r: { status: "completed" | "failed"; output: unknown; evidence: unknown; input: Record<string, unknown>; error: string | null }): Promise<void>;
}

export type SourceOutcome = {
  source: ResearchSource;
  status: "completed" | "failed" | "in_progress" | "refused";
  run_id: string | null;
  research: Record<string, unknown> | null;
  pages_fetched: number | null;
  /** Machine-readable; null on success. */
  reason: string | null;
  /** May the person usefully authorize another try? */
  retryable: boolean;
  reused: boolean;
  /** Credits charged for this read; null when still held. */
  credits: number | null;
};

export interface ProviderReceiptNote { apify_run_id?: string; usd?: number | null }

export interface AuthorizedResearchDeps {
  store: ResearchRunStore;
  credits: CreditDb;
  creditMode: CreditEnforcementMode;
  providerMode: string;
  /** Null when the provider is not configured. */
  readWebsite: ((url: string) => Promise<CompanyWebsiteResult>) | null;
  readLinkedIn: ((url: string, note: (n: ProviderReceiptNote) => void) => Promise<CompanyLinkedInResult>) | null;
  now?: () => number;
}

const outcome = (source: ResearchSource, o: Partial<SourceOutcome> & Pick<SourceOutcome, "status">): SourceOutcome =>
  ({ source, run_id: null, research: null, pages_fetched: null, reason: null, retryable: false, reused: false, credits: 0, ...o });

/** A stored run as the caller sees it: paid for already, so it costs nothing now. */
function fromStored(source: ResearchSource, row: ResearchRunRow, now: number): SourceOutcome {
  const pages = Number((row.input ?? {}).pages_fetched);
  const base = { run_id: row.id, pages_fetched: Number.isFinite(pages) && pages > 0 ? pages : null, reused: true };
  if (row.status === "completed") return outcome(source, { ...base, status: "completed", research: row.output });
  if (row.status === "failed") return outcome(source, { ...base, status: "failed", reason: row.error_message ?? "failed", retryable: true });
  if (now - Date.parse(row.created_at) > STALE_PENDING_MS) return outcome(source, { ...base, status: "failed", reason: "interrupted", retryable: true });
  return outcome(source, { ...base, status: "in_progress", reason: "already_running" });
}

export async function runAuthorizedSource(i: {
  workspaceId: string; source: ResearchSource; url: string; authorization: ResearchAuthorization | null;
}, d: AuthorizedResearchDeps): Promise<SourceOutcome> {
  const { source } = i;
  const now = d.now ?? Date.now;
  const refuse = (reason: string, retryable = false) => outcome(source, { status: "refused", reason, retryable });

  const url = canonicalResearchUrl(source, i.url);
  if (!url) return refuse(source === "website" ? "invalid_website_url" : "invalid_linkedin_company_url");
  if (!i.authorization) return refuse("authorization_required");
  const auth = i.authorization;

  // The same authorization again: its own run answers, whatever became of it.
  const id = await researchRunId(i.workspaceId, source, auth.id);
  const mine = await d.store.get(id);
  if (mine) return mine.source_url === url ? fromStored(source, mine, now()) : refuse("authorization_used", true);

  const recent = await d.store.latestCompleted(source, url, new Date(now() - REUSE_DAYS * 86_400_000).toISOString(), d.providerMode);
  if (recent) return fromStored(source, recent, now());

  const read = source === "website" ? d.readWebsite : d.readLinkedIn;
  if (!read) return refuse(source === "website" ? "firecrawl_not_configured" : "apify_not_configured");
  const max = SOURCE_MAX_CREDITS[source];
  if (max > auth.max_credits) return refuse("over_authorized_limit");

  const input = {
    url, provider_mode: d.providerMode,
    authorization: { id: auth.id, accepted_at: auth.accepted_at, max_credits: auth.max_credits },
  };
  let claimed: boolean;
  try { claimed = await d.store.claim({ id, source, url, input }); } catch { return refuse("research_not_recorded", true); }
  if (!claimed) {
    const other = await d.store.get(id);
    return other ? fromStored(source, other, now()) : refuse("research_not_recorded", true);
  }

  // Fixtures cost nothing, so they reserve nothing.
  const free = d.providerMode === "mock";
  const reservation = free ? null : await authorizeProviderCall({
    db: d.credits, workspace_id: i.workspaceId, logical_call_key: `onboarding-research:${id}`,
    capability: "company_brain_research", mode: d.creditMode, amount: max,
  });
  if (reservation && !reservation.allowed) {
    await d.store.finish(id, { status: "failed", output: {}, evidence: {}, input, error: reservation.reason });
    return { ...refuse(reservation.reason, true), run_id: id };
  }

  const receipt: ProviderReceiptNote = {};
  let ok = false, research: Record<string, unknown> | null = null, error: string | null = null;
  let used = 0, pages: number | null = null, evidence: Record<string, unknown> = {};
  try {
    if (source === "website") {
      const w = await d.readWebsite!(url);
      ok = w.ok; research = w.research as unknown as Record<string, unknown> | null;
      error = w.ok ? null : (w.error ?? w.reason ?? "failed");
      pages = w.pages_fetched;
      used = Math.min(max, w.pages_fetched + ((w.pages_mapped ?? 0) > 0 ? 1 : 0));
      evidence = { source_pages: w.research?.source_pages ?? [] };
    } else {
      const l = await d.readLinkedIn!(url, (n) => Object.assign(receipt, n));
      ok = l.ok; research = l.research as unknown as Record<string, unknown> | null;
      error = l.ok ? null : (l.error ?? l.reason ?? "failed");
      used = l.research || receipt.apify_run_id ? 1 : 0;
      evidence = { linkedin_url: url };
    }
  } catch (e) { error = e instanceof Error ? e.message : String(e); }

  let credits: number | null = free ? 0 : used;
  if (reservation?.transaction_id) {
    const s = creditSettlementFor({ ok: used > 0, error: error ?? undefined, data: receipt.apify_run_id ? { run_id: receipt.apify_run_id } : null });
    if (s.action === "hold") credits = null;
    else await settleProviderCall({ db: d.credits, transaction_id: reservation.transaction_id, started: used > 0, amount: used, reason: error?.slice(0, 80) ?? null });
  }
  await d.store.finish(id, {
    status: ok ? "completed" : "failed", output: research ?? {}, evidence, error: error?.slice(0, 300) ?? null,
    input: { ...input, pages_fetched: pages, credits, ...(receipt.apify_run_id ? { apify_run_id: receipt.apify_run_id, usd: receipt.usd ?? null } : {}) },
  });
  return outcome(source, { status: ok ? "completed" : "failed", run_id: id, research: ok ? research : null, pages_fetched: pages, reason: error, retryable: !ok, credits });
}
