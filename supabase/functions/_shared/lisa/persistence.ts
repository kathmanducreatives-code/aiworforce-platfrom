// LISA V2 — PERSISTENCE: a LisaSignal → one lisa_record_signal call.
//
// The row is an ordinary signal_events row so every existing reader keeps
// working; the V2 fields ride under normalized_value.lisa. The RPC does the
// insert-or-find, the evidence rows and the verification RECOUNT over all
// stored evidence in ONE transaction, so the database — not this pass — is the
// authority on how well an event is corroborated.
//
// PURE except `rpcSignalStore`, which takes an injected rpc client.

import { evidenceFingerprint, FRESH_DAYS } from "./verify.ts";
import type { SignalStore, StoreOutcome } from "./pipeline.ts";
import type { LisaSignal } from "./types.ts";
import { companyHeadcount, type EventFactsV1 } from "./eventFacts.ts";

export const LISA_SCHEMA_VERSION = "lisa-v2.2";

// ── NO PERSONAL CONTACT DATA — field by field (V2.2) ─────────────────────────
// Source text (titles, excerpts) can quote a press contact's email or phone. It is REDACTED in the
// TEXT fields before storage; URLs, dates, ids and numbers are never run through the text redactor.
//
// THE V2.1 DEFECT (Brain TEST): the phone pattern was "any 9+ digits with separators", applied to the
// whole serialised event. A legitimate article URL (".../2026-10-02-1234567") and a milestone list
// ("2026 2031 2034") matched, and the WHOLE event was refused (`sanitization_rejected`). Now:
//   * a phone must LOOK like one: grouped digits (area/exchange/line) or a leading "+", 9–15 digits,
//     and not a run of years;
//   * URLs inside text are left intact (they are checked as URLs, below);
//   * URLs keep their path; query parameters that can carry identity or secrets are removed and an
//     email in the path is redacted (safeUrl);
//   * nothing rejects a whole event: each field is cleaned on its own.
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?<![\w/=.#-])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]\d{3,5}(?![\w/-])|(?<![\w/=.#-])\+\d{9,14}\b|\b(?:tel|phone|call|mobile|fax)\b[:.]?\s*\d{9,15}\b/gi;
const EMAIL_ONE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const URL_IN_TEXT = /\bhttps?:\/\/[^\s)\]>"']+/gi;
const YEAR_RUN = /^(?:(?:19|20)\d{2}[\s.,/-]*)+$/;
function redactPhones(t: string): string {
  return t.replace(PHONE, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) return m;
    const bare = m.replace(/^\D+/, "");
    if (YEAR_RUN.test(bare.trim())) return m;
    return m.replace(/[+(]?\d[\d\s().-]*\d/, "[redacted]");
  });
}
/** Redact emails and phone numbers in free text; URLs inside the text are left for safeUrl. */
export function redactContactData(text: string): string {
  let out = "", last = 0;
  for (const m of text.matchAll(URL_IN_TEXT)) {
    out += redactPhones(text.slice(last, m.index).replace(EMAIL, "[redacted]")) + (safeUrl(m[0]) ?? "[redacted-url]");
    last = m.index! + m[0].length;
  }
  return out + redactPhones(text.slice(last).replace(EMAIL, "[redacted]"));
}
const clean = (t: string | null | undefined) => (typeof t === "string" ? redactContactData(t) : t ?? null);
/** Query parameters that can carry a person's identity or a secret. */
const SENSITIVE_PARAM = /^(e-?mail|email_?address|token|access_?token|id_?token|auth|authorization|key|api_?key|apikey|sig|signature|secret|password|pwd|pass|session|sessionid|sid|code|otp|phone|tel|mobile|user|username|login|jwt)$/i;
/** A URL safe to store: http(s), no credentials, no sensitive query parameters, no email in the path. */
export function safeUrl(u: string | null | undefined): string | null {
  if (typeof u !== "string" || !u.trim()) return null;
  let url: URL;
  try { url = new URL(u.trim()); } catch { return null; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.username = ""; url.password = "";
  for (const k of [...url.searchParams.keys()]) if (SENSITIVE_PARAM.test(k) || EMAIL_ONE.test(url.searchParams.get(k) ?? "")) url.searchParams.delete(k);
  url.pathname = url.pathname.replace(/[^/]*%40[^/]*|[^/]*@[^/]*/g, "redacted");
  return url.toString();
}
/** True when an email or phone number survives in any TEXT value (URL-valued keys are checked by safeUrl). */
export function containsContactData(v: unknown): boolean {
  const walk = (x: unknown, key: string): boolean => {
    if (typeof x === "string") return /url$/i.test(key) ? safeUrl(x) !== x && safeUrl(x) !== null : redactContactData(x) !== x;
    if (Array.isArray(x)) return x.some((y) => walk(y, key));
    if (x && typeof x === "object") return Object.entries(x as Record<string, unknown>).some(([k, y]) => walk(y, k));
    return false;
  };
  return walk(v ?? null, "");
}

/** Facts as stored: text redacted, URLs made safe, everything else as validated. */
function storedFacts(f: EventFactsV1 | null | undefined): Record<string, unknown> | null {
  if (!f) return null;
  return {
    ...f,
    source_url: safeUrl(f.source_url) ?? f.source_domain,
    facts: f.facts.map((x) => ({ ...x, value: typeof x.value === "string" && x.field !== "company_domain" && !/_date$|milestone/.test(x.field) ? clean(x.value) : x.value,
      what: clean(x.what), entity: clean(x.entity), excerpt: clean(x.excerpt), source_url: safeUrl(x.source_url) ?? null })),
    ...(f.conflicts?.length ? { conflicts: f.conflicts.map((c) => ({ ...c, statements: c.statements.map((st) => ({
      value: typeof st.value === "string" && !/_date$|milestone|_start$/.test(c.field) ? clean(st.value) : st.value,
      excerpt: clean(st.excerpt), source_url: safeUrl(st.source_url) ?? null })) })) } : {}),
  };
}

const EVIDENCE_CATEGORY: Record<LisaSignal["category"], string> = {
  funding: "funding_signal", hiring: "job_signal", expansion: "expansion_signal", product_launch: "launch_signal",
  // Existing vocabulary (signal_events CHECK): leadership and technology are go-to-market signals.
  leadership_change: "gtm_signal", technology: "gtm_signal",
};

/** Which signal_events.origin a LISA pass writes under (existing vocabulary). */
export function originFor(s: Pick<LisaSignal, "watch_origin" | "subject_type" | "collection_method">): string {
  if (s.subject_type === "competitor") return "competitor_monitor";
  if (s.watch_origin === "watchlist") return "tracked_company";
  return s.collection_method === "lisa_v2_on_demand" ? "manual_scan" : "scheduled_monitor";
}

/**
 * D1 · The date the ORIGINAL SOURCE supplied, or null. A date stated in the source text, read from
 * the page, or published as an exact date is source-reported. A date Agentory computed from a
 * relative phrase ("3 months ago") and the retrieval time is not: it is kept only as
 * `lisa.approximate_date` and never becomes `occurred_at` or `lisa.event_date`, which ORION, the
 * Signals card and the hand-off read as the event date.
 */
export function sourceEventDate(s: Pick<LisaSignal, "event_date" | "date_precision">): string | null {
  if (!s.event_date || s.date_precision === "approximate") return null;
  return /^\d{4}-\d{2}-\d{2}/.test(s.event_date) ? s.event_date.slice(0, 10) : null;
}

/** The `normalized_value.lisa` block — everything a downstream agent needs. */
export function lisaBlock(s: LisaSignal): Record<string, unknown> {
  return {
    schema: LISA_SCHEMA_VERSION,
    category: s.category,
    company: {
      name: s.company_name, domain: s.company_domain,
      // V2.2: only the subject company's OWN headcount (company/global scope) — never a site's or a partner's.
      ...(companyHeadcount(s.facts, s.company_name) ? { employee_count: Number(companyHeadcount(s.facts, s.company_name)!.value),
        employee_count_qualifier: companyHeadcount(s.facts, s.company_name)!.qualifier } : {}),
    },
    title: clean(s.title),
    description: clean(s.description),
    event_date: sourceEventDate(s),
    ...(s.event_date && !sourceEventDate(s) ? { approximate_date: s.event_date } : {}),
    ...(s.date_precision !== undefined ? { date_precision: s.date_precision } : {}),
    date_basis: sourceEventDate(s) ? "source_reported" : "unknown",
    discovered_at: s.discovered_at,
    event_instance: s.event_instance,
    source_url: safeUrl(s.source_url) ?? s.source_url,
    source_type: s.source_type,
    collection_method: s.collection_method,
    watch_origin: s.watch_origin,
    verification: s.verification,
    relevance: s.relevance,
    // ── V2.2 (additive; absent on V2.1 rows) ──
    ...(s.facts !== undefined ? { facts: storedFacts(s.facts) } : {}),
    ...(s.assessment ? { assessment: { ...s.assessment, summary: clean(s.assessment.summary) } } : {}),
    ...(s.window !== undefined ? { window: s.window } : {}),
    ...(s.supersedes_keys?.length ? { supersedes_keys: s.supersedes_keys } : {}),
  };
}

/** The p_event / p_evidence arguments for lisa_record_signal. */
export async function recordArgs(s: LisaSignal): Promise<{ p_workspace_id: string; p_event: Record<string, unknown>; p_evidence: Array<Record<string, unknown>> }> {
  const expires = s.event_date ? new Date(Date.parse(s.event_date) + FRESH_DAYS[s.category] * 86_400_000).toISOString() : null;
  const normalized_value = {
    // Feed payload keys the existing Signals feed already reads.
    title: clean(s.title), summary: clean(s.description), company_name: s.company_name, company_domain: s.company_domain,
    lisa: lisaBlock(s),
  };
  const p_evidence = await Promise.all(s.evidence.map(async (e) => ({
    fingerprint: await evidenceFingerprint(e.url),
    source_url: safeUrl(e.url) ?? e.url,
    observed_at: e.observed_at,
    normalized_value: {
      domain: e.domain, source_type: e.source_type, excerpt: clean(e.excerpt.slice(0, 400)), negation: e.negation,
      attributes: Object.fromEntries(Object.entries(e.attributes ?? {}).map(([k, v]) => [k, typeof v === "string" ? clean(v) : v])),
    },
  })));
  return {
    p_workspace_id: s.workspace_id,
    p_event: {
      origin: originFor(s), signal_type: s.signal_type, signal_category: s.signal_category,
      evidence_category: EVIDENCE_CATEGORY[s.category], subject_type: s.subject_type, subject_key: s.subject_key,
      // source_reported ONLY when the original source supplied the date (sourceEventDate).
      occurred_at: sourceEventDate(s) ? `${sourceEventDate(s)}T00:00:00Z` : null,
      occurred_at_basis: sourceEventDate(s) ? "source_reported" : "unknown",
      observed_at: s.discovered_at, expires_at: expires, dedupe_key: s.dedupe_key,
      provider: s.provider, source_url: safeUrl(s.source_url) ?? s.source_url, normalized_value,
    },
    p_evidence,
  };
}

export type RpcClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  // deno-lint-ignore no-explicit-any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from?: (t: string) => any;
};

/** The production store: one RPC per event. A refusal is a failure, never a success. */
export function rpcSignalStore(db: RpcClient): SignalStore {
  return {
    async record(s: LisaSignal): Promise<StoreOutcome> {
      // An event stored under the PREVIOUS key format keeps receiving evidence (verify.ts
      // legacyDedupeKey): the new identity never forks it into a second canonical event.
      if (s.legacy_dedupe_key && s.legacy_dedupe_key !== s.dedupe_key && db.from) {
        try {
          const { data } = await db.from("signal_events").select("id, dedupe_key")
            .eq("workspace_id", s.workspace_id).eq("dedupe_key", s.legacy_dedupe_key).limit(1);
          if (Array.isArray(data) && data.length) s = { ...s, dedupe_key: s.legacy_dedupe_key };
        } catch { /* the lookup is a compatibility aid; the new key is still correct */ }
      }
      // V2.2: every text field was redacted and every URL made safe in recordArgs; no whole-event refusal.
      const args = await recordArgs(s);
      try {
        const { data, error } = await db.rpc("lisa_record_signal", args);
        if (error) return { status: "failed", event_id: null, error: "database_rejected" };
        const d = (data ?? {}) as Record<string, unknown>;
        const status = d.status;
        if (status !== "new" && status !== "updated" && status !== "duplicate") {
          return { status: "failed", event_id: null, error: "unexpected_response" };
        }
        return { status, event_id: typeof d.event_id === "string" ? d.event_id : null,
          verification_level: (d.verification_level as string) ?? null, lifecycle_status: (d.lifecycle_status as string) ?? null };
      } catch {
        return { status: "failed", event_id: null, error: "store_threw" };
      }
    },
  };
}
