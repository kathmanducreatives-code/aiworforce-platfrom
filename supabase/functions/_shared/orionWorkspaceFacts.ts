// R1.1 · AUTHORITATIVE WORKSPACE TOTALS AND NAMED-ACCOUNT LOOKUP FOR ORION.
//
// ── WHAT THE LIVE TESTS SHOWED ─────────────────────────────────────────────
//
// ORION was handed at most eight evidence items and no counts. It then said
// "the supplied workspace records identify eight lead candidates" in a
// workspace holding 145 accounts and 61 leads, and "Laminar: no record
// provided" about a company sitting in `accounts`. The model was not wrong
// about what it was shown; it was shown a sample and no census.
//
// This module counts, for the ONE authenticated workspace, what the Lead
// Library and LISA hold — accounts, lead candidates (by status, scored,
// qualified), saved contacts, signals (by type, hiring, age) and monitoring
// subjects — and looks up any company the question NAMES in `accounts`, not
// only in `lead_candidates`.
//
// ── ZERO, MISSING AND FAILED ARE THREE DIFFERENT ANSWERS ───────────────────
//
// A count that was read and is 0 is "0". A count whose query failed is
// "could not be read" — never 0. A field that exists on no record ("no fit
// score is stored") is a gap in the data, not a zero result. Each total
// carries its status so the prompt can say which is which.
//
// ── ISOLATION ──────────────────────────────────────────────────────────────
//
// The caller passes a workspace whose membership has ALREADY been verified for
// the authenticated user (orionEvidenceContext → evidence/retrieve.ts). Every
// query filters `workspace_id`, and every returned row is checked against it
// again, so a misconfigured client or join can never contribute another
// workspace's row. Reads only; $0; no provider is reachable from here.

import { LEAD_SOURCE_SIGNAL, leadSourceSignalId } from "./leadPipeline/leadSignal.ts";
import { canonicalRows } from "./lisa/canonical.ts";
import { isFixtureRow } from "./signalHandoff.ts";
import { workspaceFact, type GroundedFact } from "./groundedFacts.ts";
import { companyNameKey } from "./missionContract/namedCompanies.ts";

export const ORION_WORKSPACE_FACTS_VERSION = "orion-workspace-facts-v1" as const;

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FactsDb = { from(table: string): any };
type Row = Record<string, unknown>;

/** A count that was read, or a statement that it could not be. Never a silent 0. */
export type Count = { status: "ok"; value: number; truncated?: boolean } | { status: "failed" };

export interface WorkspaceTotals {
  accounts: Count;
  accounts_qualified: Count;
  leads: Count;
  lead_statuses: Record<string, number> | null;
  leads_scored: Count;
  leads_qualified: Count;
  leads_with_contact: Count;
  contacts: Count;
  signals: Count;
  signal_types: Record<string, number> | null;
  hiring_signals: Count;
  hiring_signals_older_than_30d: Count;
  signals_without_event_date: Count;
  newest_signal_observed: string | null;
  oldest_signal_observed: string | null;
  monitoring_subjects: Count;
  monitoring_enabled: Count;
}

export interface NamedAccount {
  name: string;
  domain: string | null;
  stage: string | null;
  industry: string | null;
  location: string | null;
  employee_count: string | null;
  indexed_on: string | null;
  is_lead: boolean;
  lead_status: string | null;
  /**
   * The run's eligibility word (`statuses.qualification`): eligible / pending / ineligible. A lead
   * `status` of "qualified" is ATLAS's COMPANY verdict on the mandatory rules, not a sales
   * qualification (gap 1); this keeps the two apart.
   */
  eligibility: string | null;
  fit_score: number | null;
  /** What the stored number means (gap 2): the discovery outreach order, never company fit; 0 with no factor is "not ranked". */
  fit_note: string | null;
  next_action: string | null;
  contacts: number | null;
  signals: number | null;
  /** How the signals were matched (gap 3/6): the lead's own signal_id, the domain, or the company name. */
  signals_matched_by: string[];
  /** Where a size came from when accounts.employee_count is empty (gap 4). */
  employee_count_basis: string | null;
}

export interface WorkspaceFacts {
  version: typeof ORION_WORKSPACE_FACTS_VERSION;
  totals: WorkspaceTotals;
  named: NamedAccount[];
  facts: GroundedFact[];
  /** R1.2: ids of the signal-table rows in [S#] order (traceability), when the table was sent. */
  signal_table_ids?: string[];
}

// ── R1.2 · THE BOUNDED ROW-LEVEL LISA TABLE ────────────────────────────────
//
// Live: asked to "retrieve the 37 stored LISA signals", ORION could only say it
// saw totals and eight lead records. When a question is about signals, every
// stored signal of THIS workspace (up to SIGNAL_TABLE_MAX rows) is listed with
// what each record actually holds — and a field the record does not store says
// so ("not recorded", "not stored"), which is different from a failed read.
export const SIGNAL_TABLE_MAX = 60;
export const ABOUT_SIGNALS_RE = /\b(?:signals?|lisa)\b/i;
const o2 = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});

export function renderSignalTable(rows: readonly Row[], total: number, now: Date): { fact: GroundedFact; ids: string[] } {
  const sorted = [...rows].sort((a, b) => String(b.observed_at ?? "").localeCompare(String(a.observed_at ?? "")));
  const shown = sorted.slice(0, SIGNAL_TABLE_MAX);
  const lines = shown.map((r, n) => {
    const nv = o2(r.normalized_value), lisa = o2(nv.lisa);
    const company = s(o2(lisa.company).name) ?? s(nv.company_name);
    const who = company ? `company: ${company}` : `topic (not a company): ${s(r.subject_key) ?? "not recorded"}`;
    const obs = s(r.observed_at);
    const obsAge = calendarDaysBetween(obs, now);
    const ev = s(o2(lisa).event_date) ?? s(r.occurred_at);
    const url = s(r.source_url) ?? s(lisa.source_url);
    const level = s(o2(lisa.verification).level);
    const title = s(lisa.title) ?? s(nv.title);
    // V2.2: prospect status and timing are separate from verification; pending is never a confirmed fit.
    const a = o2(lisa.assessment);
    const prospect = s(a.prospect_status);
    const timing = s(o2(a.timing).status);
    const fixture = isFixtureRow({ id: String(r.id ?? ""), workspace_id: "", signal_type: String(r.signal_type ?? ""),
      provider: s(r.provider), source_url: url, normalized_value: nv });
    return `  [S${n + 1}] ${fixture ? "TEST FIXTURE (synthetic, not market evidence) · " : ""}${s(r.signal_type) ?? "unknown type"} · ${who}` +
      ` · observed ${obs ? `${obs.slice(0, 10)} (${obsAge} day${obsAge === 1 ? "" : "s"} ago)` : "not recorded"}` +
      ` · event date: ${ev ? ev.slice(0, 10) : "not recorded"}` +
      ` · source URL: ${url ?? "not stored"}` +
      ` · verification: ${level ?? "none recorded"} (status ${s(r.verification_status) ?? "not recorded"})` +
      (prospect ? ` · prospect: ${prospect === "not_a_prospect" ? "NOT a prospect (confirmed ICP mismatch)" : prospect === "qualified" ? "qualified" : "unqualified (ICP fit pending — not a confirmed fit)"}` : "") +
      (timing && timing !== "no_window" ? ` · timing: ${timing.replace(/_/g, " ")}` : "") +
      (title ? ` · title: ${title.slice(0, 90)}` : "");
  });
  const header = `LISA SIGNAL TABLE — ${shown.length} of ${total} stored signals for this workspace` +
    (total > shown.length ? ` (bounded to ${SIGNAL_TABLE_MAX} rows; ${total - shown.length} not listed)` : "") +
    ", newest observation first. Cite rows as [S#]. 'not recorded' / 'not stored' means the stored record has no such field — it is absent data, not a retrieval failure." +
    " A missing event date is NOT the observation date: never treat a missing event date as the observation date — an undated event is at least as old as its observation, so it can be shown to be OLDER than N days but never YOUNGER.";
  return { fact: workspaceFact([header, ...lines].join("\n"), "orion_workspace_facts.signal_table"), ids: shown.map((r) => String(r.id)) };
}

const PAGE = 5000;
const DAY = 86_400_000;

/**
 * R1.2 · AGE IN CALENDAR DAYS (UTC dates), not elapsed 24-hour periods: a
 * signal observed at 23:50 yesterday is "1 day ago" at 00:30 today. Null when
 * the timestamp is missing or unreadable.
 */
export function calendarDaysBetween(iso: string | null | undefined, now: Date): number | null {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  const a = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const b = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(0, Math.round((b - a) / DAY));
}
const s = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const json = (v: unknown): unknown => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return v; } };

/**
 * Signals about one account (gaps 3 and 6). A hand-off lead's own `signal_id` is the strongest link;
 * then the domain inside the subject key; then the company named by the event, compared by its
 * canonical name (legal suffixes and casing ignored) — so an account with no domain still finds the
 * events about it. Never a substring of a different name.
 */
function signalsFor(rows: Row[] | null, a: { domain: string | null; name: string | null; signalId: string | null }): { signals: number | null; signals_matched_by: string[] } {
  if (!rows) return { signals: null, signals_matched_by: [] };
  const key = a.name ? companyNameKey(a.name) : null;
  const by = new Set<string>();
  const hits = rows.filter((g) => {
    if (a.signalId && String(g.id) === a.signalId) { by.add("the lead's signal_id"); return true; }
    const nv = json(g.normalized_value) as Row | null;
    const lisaCo = ((nv?.lisa as Row | undefined)?.company as Row | undefined) ?? {};
    if (a.domain) {
      // LISA keys a subject by a slug of its domain ("acme-example" for acme.example); the stored
      // company domain is compared exactly; the raw key is kept for older rows.
      const key = String(g.subject_key ?? "").toLowerCase();
      const slug = a.domain.replace(/[^a-z0-9]+/g, "-");
      const stored = [s(lisaCo.domain), s(nv?.company_domain)].filter(Boolean).map((d) => d!.toLowerCase().replace(/^www\./, ""));
      if (stored.includes(a.domain) || key.includes(a.domain) || key === slug || key.endsWith(`|${slug}`) || key.includes(`|${slug}|`)) { by.add("domain"); return true; }
    }
    const company = s(lisaCo.name);
    if (key && company && companyNameKey(company) === key) { by.add("company name"); return true; }
    return false;
  });
  return { signals: hits.length, signals_matched_by: [...by] };
}
/** Gap 2: the discovery rank is not a fit assessment; 0 with no factor means nothing was ranked. */
function fitNote(lead: Row): string | null {
  if (typeof lead.fit_score !== "number") return null;
  const factors = json(lead.rank_factors);
  // Each factor is listed even when it gave nothing ("unknown: …, not a negative").
  const none = Array.isArray(factors) ? factors.every((f) => !(Number((f as Row)?.points) > 0)) : factors == null;
  return lead.fit_score === 0 && none ? "discovery rank 0: no ranking factor fired (its inputs were unknown, which is not a negative; not a fit assessment)" : `outreach rank ${lead.fit_score} (discovery order by contact title, phone and industry words; not company fit)`;
}
/** Gap 4: the account's size, else ATLAS's verified company-size fact, else the run's size check. */
function sizeFor(a: Row, lead: Row | null): { employee_count: string | null; employee_count_basis: string | null } {
  if (a.employee_count != null && String(a.employee_count).trim()) return { employee_count: String(a.employee_count), employee_count_basis: null };
  const f = json(lead?.verified_size) as Row | null;
  if (f && f.value != null && (f.status === "verified" || f.status === "provider_reported")) {
    return { employee_count: typeof f.value === "object" ? JSON.stringify(f.value) : String(f.value), employee_count_basis: f.status === "verified" ? "verified on the company record by ATLAS" : "provider-reported" };
  }
  const checks = json(lead?.qualification_checks);
  const c = Array.isArray(checks) ? (checks as Row[]).find((x) => x?.dimension === "company_size" && x.result === "pass") : null;
  if (c && s(c.reason)) return { employee_count: s(c.reason), employee_count_basis: `from the run's size check${c.actor === "apify_linkedin_company_details" ? " on the company record" : " (provider-reported)"}` };
  return { employee_count: null, employee_count_basis: null };
}
export const HIRING_RE = /\bhir(?:e|es|ing)\b|_hiring\b|\bjob (?:post|opening)|\bopen roles?\b|\brecruit/i;
const norm = (x: string | null | undefined) => String(x ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

async function readAll(db: FactsDb, table: string, columns: string, workspaceId: string):
  Promise<{ ok: true; rows: Row[]; count: number } | { ok: false }> {
  try {
    const { data, error, count } = await db.from(table).select(columns, { count: "exact" })
      .eq("workspace_id", workspaceId).limit(PAGE);
    if (error) return { ok: false };
    const rows = ((data ?? []) as Row[]).filter((r) => r.workspace_id === undefined || r.workspace_id === workspaceId);
    return { ok: true, rows, count: typeof count === "number" ? count : rows.length };
  } catch {
    return { ok: false };
  }
}

/** Collapse duplicate stored rows of one event; the exact count drops by the rows folded away. */
export function canonicalSignalRead(r: { ok: true; rows: Row[]; count: number } | { ok: false }):
  { ok: true; rows: Row[]; count: number } | { ok: false } {
  if (!r.ok) return r;
  const rows = canonicalRows(r.rows as unknown as Array<Row & { id: string }>) as unknown as Row[];
  return { ok: true, rows, count: Math.max(rows.length, r.count - (r.rows.length - rows.length)) };
}

const ok = (value: number, truncated = false): Count => (truncated ? { status: "ok", value, truncated } : { status: "ok", value });
const FAILED: Count = { status: "failed" };

/** Pure: totals from rows already read (or failures). Exported for tests. */
export function computeTotals(i: {
  accounts: { ok: true; rows: Row[]; count: number } | { ok: false };
  leads: { ok: true; rows: Row[]; count: number } | { ok: false };
  contacts: { ok: true; rows: Row[]; count: number } | { ok: false };
  signals: { ok: true; rows: Row[]; count: number } | { ok: false };
  monitoring: { ok: true; rows: Row[]; count: number } | { ok: false };
  now: Date;
}): WorkspaceTotals {
  const t = (r: { ok: true; rows: Row[]; count: number }) => r.count > r.rows.length;
  let lead_statuses: Record<string, number> | null = null, signal_types: Record<string, number> | null = null;
  let newest: string | null = null, oldest: string | null = null;
  const out: WorkspaceTotals = {
    accounts: FAILED, accounts_qualified: FAILED, leads: FAILED, lead_statuses: null, leads_scored: FAILED,
    leads_qualified: FAILED, leads_with_contact: FAILED, contacts: FAILED, signals: FAILED, signal_types: null,
    hiring_signals: FAILED, hiring_signals_older_than_30d: FAILED, signals_without_event_date: FAILED,
    newest_signal_observed: null, oldest_signal_observed: null, monitoring_subjects: FAILED, monitoring_enabled: FAILED,
  };
  if (i.accounts.ok) {
    const a = i.accounts;
    out.accounts = ok(a.count);
    out.accounts_qualified = ok(a.rows.filter((r) => norm(s(r.stage)) === "qualified").length, t(a));
  }
  if (i.leads.ok) {
    const l = i.leads;
    out.leads = ok(l.count);
    lead_statuses = {};
    for (const r of l.rows) { const k = s(r.status) ?? "unknown"; lead_statuses[k] = (lead_statuses[k] ?? 0) + 1; }
    out.lead_statuses = lead_statuses;
    out.leads_scored = ok(l.rows.filter((r) => typeof r.fit_score === "number").length, t(l));
    out.leads_qualified = ok(l.rows.filter((r) => s(r.status) === "qualified").length, t(l));
    out.leads_with_contact = ok(l.rows.filter((r) => !!s(r.contact_id)).length, t(l));
  }
  if (i.contacts.ok) out.contacts = ok(i.contacts.count);
  if (i.signals.ok) {
    const g = i.signals;
    out.signals = ok(g.count);
    signal_types = {};
    let hiring = 0, oldHiring = 0, noEvent = 0;
    for (const r of g.rows) {
      const type = s(r.signal_type) ?? "unknown";
      signal_types[type] = (signal_types[type] ?? 0) + 1;
      const observed = s(r.observed_at);
      const when = s(r.occurred_at) ?? observed;
      if (!s(r.occurred_at)) noEvent++;
      if (observed) {
        if (!newest || observed > newest) newest = observed;
        if (!oldest || observed < oldest) oldest = observed;
      }
      if (HIRING_RE.test(type)) {
        hiring++;
        // An undated event is at least as old as its observation, so "older than
        // 30 days" may use the observed date; "younger than" may not.
        const age = calendarDaysBetween(when, i.now);
        if (age != null && age > 30) oldHiring++;
      }
    }
    out.signal_types = signal_types;
    out.hiring_signals = ok(hiring, t(g));
    out.hiring_signals_older_than_30d = ok(oldHiring, t(g));
    out.signals_without_event_date = ok(noEvent, t(g));
    out.newest_signal_observed = newest;
    out.oldest_signal_observed = oldest;
  }
  if (i.monitoring.ok) {
    out.monitoring_subjects = ok(i.monitoring.count);
    out.monitoring_enabled = ok(i.monitoring.rows.filter((r) => r.enabled === true).length, t(i.monitoring));
  }
  return out;
}

/** Pure: which accounts the question names. Whole-word name match, or the domain's first label. */
export function matchNamedAccounts(accounts: readonly Row[], message: string): Row[] {
  const m = ` ${norm(message)} `;
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const a of accounts) {
    const name = norm(s(a.name));
    const stem = norm((s(a.domain) ?? "").replace(/^www\./, "").split(".")[0]);
    const hit = (name.length >= 3 && m.includes(` ${name} `)) || (stem.length >= 4 && m.includes(` ${stem} `));
    const key = name || stem;
    if (hit && key && !seen.has(key)) { seen.add(key); out.push(a); }
  }
  return out.slice(0, 12);
}

const fmtCount = (c: Count, what: string): string =>
  c.status === "failed" ? `${what}: COULD NOT BE READ (retrieval failed — this is not zero)`
    : `${what}: ${c.value}${c.truncated ? " (counted from the rows one read returns — the full total may be higher)" : ""}`;
const dist = (d: Record<string, number> | null) =>
  d ? Object.entries(d).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ") : "unavailable";

/** Pure: the facts block. Exported for tests. */
export function renderWorkspaceFacts(totals: WorkspaceTotals, named: readonly NamedAccount[], askedAboutNames: boolean): GroundedFact[] {
  const t = totals;
  const lines = [
    "WORKSPACE TOTALS — counted from the database for this workspace just now. These are authoritative: use them for every count, and never present the number of [E#] evidence items as a total.",
    `  - ${fmtCount(t.accounts, "Accounts indexed (company records; the Lead Library's \"accounts indexed\")")}`,
    `  - ${fmtCount(t.leads, "Lead candidates (accounts ATLAS proposed as leads)")}; by status: ${dist(t.lead_statuses)}`,
    t.accounts.status === "ok" && t.leads.status === "ok"
      ? `  - An account is a company record; a lead candidate is an account ATLAS proposed as a lead. ${Math.max(0, t.accounts.value - t.leads.value)} indexed accounts have no lead candidate.`
      : "  - Accounts vs leads: cannot be compared (one of the counts could not be read).",
    `  - ${fmtCount(t.leads_scored, "Leads with a stored outreach rank (contact title, phone, industry words; not company fit)")}`,
    `  - ${fmtCount(t.leads_qualified, "Leads with status qualified")}; ${fmtCount(t.accounts_qualified, "accounts with stage qualified")}`,
    `  - ${fmtCount(t.contacts, "Saved decision-maker contacts")}; ${fmtCount(t.leads_with_contact, "leads linked to a contact")}`,
    `  - ${fmtCount(t.signals, "Stored LISA signals")}; by type: ${dist(t.signal_types)}`,
    `  - ${fmtCount(t.hiring_signals, "Hiring signals")}; ${fmtCount(t.hiring_signals_older_than_30d, "of which older than 30 days (HISTORICAL — not proof of an open role today)")}`,
    `  - ${fmtCount(t.signals_without_event_date, "Signals with no event date recorded (their observed date is when Agentory stored them)")}` +
      (t.newest_signal_observed ? `; signals observed between ${t.oldest_signal_observed?.slice(0, 10)} and ${t.newest_signal_observed.slice(0, 10)}` : ""),
    `  - ${fmtCount(t.monitoring_subjects, "Monitoring subjects")}; ${fmtCount(t.monitoring_enabled, "currently enabled")}`,
  ];
  const facts: GroundedFact[] = [workspaceFact(lines.join("\n"), "orion_workspace_facts.totals")];
  if (named.length) {
    const rows = named.map((a) => {
      const bits = [
        `indexed in accounts${a.indexed_on ? ` on ${a.indexed_on.slice(0, 10)}` : ""}`,
        a.stage ? `stage ${a.stage}` : null, a.industry ? `industry ${a.industry}` : null,
        a.location ? `location ${a.location}` : null, a.employee_count ? `employees ${a.employee_count}${a.employee_count_basis ? ` (${a.employee_count_basis})` : ""}` : null,
        a.is_lead ? `lead candidate (status ${a.lead_status ?? "unknown"}${a.lead_status === "qualified" ? " = ATLAS's company verdict on the mandatory rules (eligibility), NOT a sales qualification" : ""}` +
            `${a.eligibility ? `; eligibility ${a.eligibility}` : ""}${a.fit_score == null ? ", no outreach rank" : `, ${a.fit_note ?? "outreach rank stored (not company fit)"}`}${a.next_action ? `, next action: ${a.next_action}` : ""})`
          : "NOT a lead candidate",
        a.contacts == null ? "saved contacts: could not be read" : `saved contacts: ${a.contacts}`,
        a.signals == null ? "stored signals about it: could not be read" : `stored signals about it: ${a.signals}${a.signals && a.signals_matched_by.length ? ` (matched by ${a.signals_matched_by.join(", ")})` : ""}`,
      ].filter(Boolean);
      return `  - ${a.name}${a.domain ? ` (${a.domain})` : ""}: ${bits.join("; ")}.`;
    });
    facts.push(workspaceFact(
      ["COMPANIES NAMED IN THE QUESTION, looked up in accounts (every account name in this workspace was checked):", ...rows,
        "  A named company not listed here was not found among this workspace's account names."].join("\n"),
      "orion_workspace_facts.named_accounts"));
  } else if (askedAboutNames) {
    facts.push(workspaceFact("No company named in the question matched an account in this workspace (every account name was checked).",
      "orion_workspace_facts.named_accounts"));
  }
  return facts;
}

const PROPER_NAME_RE = /\b[A-Z][a-zA-Z0-9]{2,}(?:\s+[A-Z][a-zA-Z0-9]+)?\b/g;
const COMMON = new Set(["Company", "Brain", "ORION", "ATLAS", "LISA", "LYRA", "TEAM", "Lead", "Library", "Use", "List", "For", "The",
  "Compare", "Rank", "Draft", "Explain", "Tell", "Identify", "Produce", "Assume", "Should", "Remember", "Break", "From", "Using",
  "Which", "What", "Create", "Keep", "Include", "Answer", "Then", "LinkedIn", "Do", "Act", "Book", "Before", "If", "Recommend"]);

/**
 * Load totals and named accounts for ONE workspace whose membership the caller
 * has already verified. Never throws: a failed table becomes a "could not be
 * read" count.
 */
export async function loadWorkspaceFacts(db: FactsDb, i: { workspaceId: string; message: string; now?: Date }): Promise<WorkspaceFacts> {
  const now = i.now ?? new Date();
  const ws = i.workspaceId;
  const [accounts, leads, contacts, rawSignals, monitoring] = await Promise.all([
    readAll(db, "accounts", "id, workspace_id, name, domain, stage, industry, location, employee_count, created_at", ws),
    readAll(db, "lead_candidates", "id, workspace_id, account_id, contact_id, status, fit_score, next_action, signal_id, " + LEAD_SOURCE_SIGNAL + ", " +
      // Named JSON paths only (never the whole raw): eligibility word, rank factors, stored size evidence.
      "eligibility:raw->agentory_pipeline->statuses->>qualification, rank_factors:raw->agentory_pipeline->rank->factors, " +
      "verified_size:raw->agentory_pipeline->company_verification->facts->company_size, qualification_checks:raw->agentory_pipeline->qualification->checks", ws),
    readAll(db, "contacts", "id, workspace_id, account_id", ws),
    readAll(db, "signal_events", "id, workspace_id, signal_type, subject_type, dedupe_key, observed_at, occurred_at, subject_key, source_url, provider, verification_status, lifecycle_status, normalized_value", ws),
    readAll(db, "monitoring_subjects", "id, workspace_id, enabled", ws),
  ]);
  // One real-world event = one signal (V2.2 read-time canonicalisation): ORION never counts, lists or
  // analyses a V2.1 duplicate or a superseded key as a separate opportunity.
  const signals = canonicalSignalRead(rawSignals);
  const totals = computeTotals({ accounts, leads, contacts, signals, monitoring, now });

  const named: NamedAccount[] = [];
  if (accounts.ok) {
    for (const a of matchNamedAccounts(accounts.rows, i.message)) {
      const lead = leads.ok ? leads.rows.find((l) => l.account_id === a.id) ?? null : null;
      const domain = s(a.domain)?.toLowerCase().replace(/^www\./, "") ?? null;
      named.push({
        name: s(a.name) ?? domain ?? "unnamed account", domain,
        stage: s(a.stage), industry: s(a.industry), location: s(a.location),
        indexed_on: s(a.created_at),
        is_lead: !!lead, lead_status: lead ? s(lead.status) : null,
        eligibility: lead ? s(lead.eligibility) : null,
        fit_score: lead && typeof lead.fit_score === "number" ? lead.fit_score : null,
        fit_note: lead ? fitNote(lead) : null,
        next_action: lead ? s(lead.next_action) : null,
        contacts: contacts.ok ? contacts.rows.filter((c) => c.account_id === a.id).length : null,
        ...signalsFor(signals.ok ? signals.rows : null, { domain, name: s(a.name), signalId: lead ? leadSourceSignalId(lead) : null }),
        ...sizeFor(a, lead),
      });
    }
  }
  const askedAboutNames = (i.message.match(PROPER_NAME_RE) ?? []).some((w) => !COMMON.has(w.split(/\s+/)[0]));
  // Named companies in the order the QUESTION names them, so "the second one" means the second one asked about.
  const at = (n: NamedAccount) => { const k = i.message.toLowerCase().indexOf(n.name.toLowerCase()); return k < 0 ? Number.MAX_SAFE_INTEGER : k; };
  named.sort((a, b) => at(a) - at(b));
  const facts = renderWorkspaceFacts(totals, named, askedAboutNames);
  let signal_table_ids: string[] | undefined;
  if (signals.ok && ABOUT_SIGNALS_RE.test(i.message)) {
    const t = renderSignalTable(signals.rows, signals.count, now);
    facts.push(t.fact);
    signal_table_ids = t.ids;
  } else if (!signals.ok && ABOUT_SIGNALS_RE.test(i.message)) {
    facts.push(workspaceFact("LISA SIGNAL TABLE: COULD NOT BE READ (retrieval failed — this is not zero signals).", "orion_workspace_facts.signal_table"));
  }
  return { version: ORION_WORKSPACE_FACTS_VERSION, totals, named, facts, ...(signal_table_ids ? { signal_table_ids } : {}) };
}

// ── COMPANY BRAIN DATA CHECKS ──────────────────────────────────────────────
//
// Live test 1 quoted "2–2 employees" as the ICP — a stored range of exactly two
// whose label says "5". The model repeated it because nothing said it was odd.
// These checks are deterministic and only FLAG values; the Brain is never
// changed from here (corrections need the owner's approval).
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? v as Row : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : null);

export function brainDataWarnings(profile: Record<string, unknown> | null | undefined): string[] {
  const p = obj(profile);
  const out: string[] = [];
  const size = obj(obj(p.target_customer).company_size);
  const min = num(size.min), max = num(size.max), label = s(size.label);
  if (min != null && max != null) {
    if (min === max) out.push(`target company size is stored as exactly ${min}–${max} employees`);
    if (min > max) out.push(`target company size has min ${min} above max ${max}`);
    const labelNums = (label ?? "").match(/\d+/g)?.map(Number) ?? [];
    if (labelNums.length && !labelNums.every((n) => n >= min && n <= max)) out.push(`the size label "${label}" disagrees with the stored range ${min}–${max}`);
  }
  const icpSize = s(obj(p.icp).company_size);
  if (icpSize && min != null && max != null && /^\d+$/.test(icpSize) && (Number(icpSize) < min || Number(icpSize) > max)) {
    out.push(`the ICP block's company size "${icpSize}" disagrees with the target range ${min}–${max}`);
  }
  const positioning = obj(p.positioning);
  const emptyPos = ["offer", "promise", "proof_points", "differentiators"].filter((k) => {
    const v = positioning[k];
    return v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0);
  });
  if (emptyPos.length === 4) out.push("positioning (offer, promise, proof points, differentiators) is empty");
  return out;
}

/** The warnings as one fact, or none. */
export function brainWarningFact(profile: Record<string, unknown> | null | undefined): GroundedFact[] {
  const w = brainDataWarnings(profile);
  return w.length
    ? [workspaceFact(`COMPANY BRAIN DATA CHECK (flag these when you rely on them; do not present them as reliable, and do not change them): ${w.join("; ")}.`,
      "orion_workspace_facts.brain_checks")]
    : [];
}
