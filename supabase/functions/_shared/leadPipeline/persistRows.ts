// PERSISTING PIPELINE LEADS — idempotent per company, never a second row for one company
// (MRLE Phase 0, audit 2026-11-07 X3 / X8).
//
// The previous `persist()` inserted sequentially with no lookups beyond an account's domain:
//   * a second run for the same company inserted a second `lead_candidates` row;
//   * `accounts (workspace_id, name)` is UNIQUE, so a same-named company with another domain
//     threw mid-loop — after the provider spend, leaving earlier rows written;
//   * `contacts (workspace_id, linkedin_url)` is UNIQUE, so a person seen before threw too.
//
// Now, per row:
//   account  by canonical domain; else by exact name when that account has no domain or the
//            same one (it gains the domain); else inserted — under a disambiguated name when
//            the name belongs to a different company ("Acme (acme.io)")
//   contact  by LinkedIn URL when there is one (reused, attribution added); else inserted
//   lead     the existing Lead (history match) or this workspace's pipeline lead for the
//            account keeps its id, status and stage — only `raw.agentory_pipeline` is replaced;
//            otherwise inserted. A unique-violation on insert (a concurrent writer, or the held
//            index 20261108120000) is answered by reading the winner and updating it.
//
// One row's failure never stops the others: each result is reported. With the held migration
// applied, `transactional` writes each row in ONE database transaction (RPC
// `lead_pipeline_persist_lead`). The store is injected, so this is testable offline.

import type { PipelineRow } from "./projection.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { canonicalDomain } from "./identity.ts";
import { statusForVerdict, storedVerification, VERIFY_FRESHNESS_DAYS, verdictOf, type CompanyVerification, type LeadOutcome, type VerifyLead } from "./verifyExisting.ts";
import { attributionSignalId, withSourceSignal } from "./leadSignal.ts";
import { DISCOVERY_LEAD_KEYS, patchWithRetry, supabasePipelineStore, type PipelineStore } from "../pipelineStore.ts";

export type Inserted = { id: string } | { conflict: true };

export interface LeadStore {
  findAccountByDomain(workspaceId: string, domain: string): Promise<{ id: string; raw: Record<string, unknown> | null } | null>;
  findAccountByName(workspaceId: string, name: string): Promise<{ id: string; domain: string | null; raw: Record<string, unknown> | null } | null>;
  insertAccount(row: Record<string, unknown>): Promise<Inserted>;
  updateAccount(id: string, patch: Record<string, unknown>): Promise<void>;
  findContactByLinkedin(workspaceId: string, linkedinUrl: string): Promise<{ id: string; raw: Record<string, unknown> | null } | null>;
  insertContact(row: Record<string, unknown>): Promise<Inserted>;
  updateContact(id: string, patch: Record<string, unknown>): Promise<void>;
  findLeadById(workspaceId: string, id: string): Promise<{ id: string; raw: Record<string, unknown> | null; status?: string | null } | null>;
  findPipelineLeadForAccount(workspaceId: string, accountId: string, leadType: string): Promise<{ id: string; raw: Record<string, unknown> | null; status?: string | null } | null>;
  insertLead(row: Record<string, unknown>): Promise<Inserted>;
  updateLead(id: string, patch: Record<string, unknown>): Promise<void>;
  /** One transaction per row (held migration). Absent = the idempotent step-by-step path. */
  persistLeadTx?(row: PipelineRow): Promise<{ accountId: string; contactId: string | null; leadId: string; created: boolean }>;
  /**
   * The atomic per-key writer (M-1, pipelineStore.ts). Present = every update of an existing
   * account's or lead's raw.agentory_pipeline goes through pipeline_patch, computed from the
   * CURRENT row and version-checked; keys this writer does not own are never touched.
   */
  pipeline?: PipelineStore;
}

export interface PersistResult {
  written: number; updated: number; failed: number;
  rows: { name: string | null; accountId: string | null; leadId: string | null; action: "inserted" | "updated" | "failed"; error?: string }[];
}

export async function persistRows(store: LeadStore, rows: readonly PipelineRow[], now: () => Date = () => new Date()): Promise<PersistResult> {
  const out: PersistResult = { written: 0, updated: 0, failed: 0, rows: [] };
  for (const projected of rows) {
    const r = storedRow(projected);
    try {
      // The held transactional RPC replaces raw.agentory_pipeline wholesale, so it is never used
      // together with the atomic writer.
      if (store.persistLeadTx && !store.pipeline) {
        const t = await store.persistLeadTx(r);
        out[t.created ? "written" : "updated"]++;
        out.rows.push({ name: r.account.name, accountId: t.accountId, leadId: t.leadId, action: t.created ? "inserted" : "updated" });
        continue;
      }
      const at = now().toISOString();
      const accountId = await upsertAccount(store, r, at);
      const contactId = r.contact ? await upsertContact(store, r, accountId, at) : null;
      const existing = r.existingLeadId ? await store.findLeadById(r.lead_candidate.workspace_id, r.existingLeadId)
        : await store.findPipelineLeadForAccount(r.lead_candidate.workspace_id, accountId, r.lead_candidate.lead_type);
      if (existing) {
        // An existing Lead keeps its id and stage. Its attribution is MERGED (never a wholesale
        // replace that would erase verified evidence), and its status follows the effective verdict.
        await updateExistingLead(store, r.lead_candidate.workspace_id, existing, r.lead_candidate.raw.agentory_pipeline as Record<string, unknown>, now, at);
        out.updated++; out.rows.push({ name: r.account.name, accountId, leadId: existing.id, action: "updated" });
        continue;
      }
      const ins = await store.insertLead({ ...r.lead_candidate, account_id: accountId, contact_id: contactId });
      if ("conflict" in ins) {
        const winner = await store.findPipelineLeadForAccount(r.lead_candidate.workspace_id, accountId, r.lead_candidate.lead_type);
        if (!winner) throw new Error("lead insert conflicted and no existing lead was found");
        await updateExistingLead(store, r.lead_candidate.workspace_id, winner, r.lead_candidate.raw.agentory_pipeline as Record<string, unknown>, now, at);
        out.updated++; out.rows.push({ name: r.account.name, accountId, leadId: winner.id, action: "updated" });
        continue;
      }
      out.written++; out.rows.push({ name: r.account.name, accountId, leadId: ins.id, action: "inserted" });
    } catch (e) {
      out.failed++; out.rows.push({ name: r.account.name, accountId: null, leadId: null, action: "failed", error: String((e as Error)?.message ?? e).slice(0, 200) });
    }
  }
  return out;
}

/**
 * The row as the database takes it. A projected lead names its hand-off signal in `signal_id`, a
 * `signal_events` id, but that column references the legacy `signals` table (leadSignal.ts): the id
 * is stored in the lead's provenance and the column is never written here.
 */
function storedRow(r: PipelineRow): PipelineRow {
  const { signal_id, ...lead } = r.lead_candidate;
  if (!signal_id) return { ...r, lead_candidate: lead };
  const ap = (lead.raw.agentory_pipeline ?? {}) as Record<string, unknown>;
  return { ...r, lead_candidate: { ...lead, raw: { ...lead.raw, agentory_pipeline: withSourceSignal(ap, signal_id) } } };
}

async function upsertAccount(store: LeadStore, r: PipelineRow, at: string): Promise<string> {
  const ws = r.account.workspace_id;
  const domain = canonicalDomain(r.account.domain);
  const incoming = r.account.raw.agentory_pipeline as Record<string, unknown>;
  const attributionFor = (prev: Record<string, unknown> | null) => ({ agentory_pipeline: mergeAccountAttribution(prev, incoming) });
  const writeAttribution = async (found: { id: string; raw: Record<string, unknown> | null }, setDomain: string | null) => {
    if (store.pipeline) {
      // Computed from the CURRENT row: the incoming attribution keys, and company facts merged fact
      // by fact with whatever is stored now (version-checked, recomputed on a conflict).
      const w = await patchWithRetry(store.pipeline, "accounts", ws, found.id, {
        owner: "atlas_discovery", reads: ["company_facts"],
        compute: (s) => {
          const merged = mergeAccountAttribution({ agentory_pipeline: s.ap }, incoming);
          const set: Record<string, unknown> = {};
          for (const k of Object.keys(incoming)) set[k] = merged[k] ?? null;
          set.company_facts = merged.company_facts;
          return { set, ...(setDomain ? { columns: { domain_if_null: setDomain } } : {}) };
        },
      });
      if (!w.ok) throw new Error(`account update: ${w.reason}`);
      return;
    }
    await store.updateAccount(found.id, { raw: { ...(found.raw ?? {}), ...attributionFor(found.raw) }, ...(setDomain ? { domain: setDomain } : {}), updated_at: at });
  };
  if (domain) {
    const byDomain = await store.findAccountByDomain(ws, domain) ?? (r.account.domain && r.account.domain !== domain ? await store.findAccountByDomain(ws, r.account.domain) : null);
    if (byDomain) { await writeAttribution(byDomain, null); return byDomain.id; }
  }
  const byName = r.account.name ? await store.findAccountByName(ws, r.account.name) : null;
  // THE NAME IS NOT AN IDENTITY: reuse a same-named account only when it has no domain or the same one.
  if (byName && (!byName.domain || !domain || canonicalDomain(byName.domain) === domain)) {
    await writeAttribution(byName, domain && !byName.domain ? domain : null);
    return byName.id;
  }
  const name = byName ? `${r.account.name} (${domain ?? "unknown domain"})` : r.account.name;
  const ins = await store.insertAccount({ ...r.account, name, ...(domain ? { domain } : {}) });
  if ("conflict" in ins) {
    // A concurrent writer created it: read the winner by the same keys.
    const again = (domain ? await store.findAccountByDomain(ws, domain) : null) ?? (name ? await store.findAccountByName(ws, name) : null);
    if (!again) throw new Error("account insert conflicted and no existing account was found");
    return again.id;
  }
  return ins.id;
}

/**
 * An existing lead's discovery update. Atomic path: computed from the CURRENT row (its stored
 * verification, qualification and status), discovery's keys set — and the ones the new row lacks
 * deleted, as the wholesale replace used to — while keys discovery does not own (a commercial
 * assessment reference, a user's decision) are never touched.
 */
async function updateExistingLead(store: LeadStore, ws: string, existing: { id: string; raw: Record<string, unknown> | null; status?: string | null }, incoming: Record<string, unknown>, now: () => Date, at: string): Promise<void> {
  if (!store.pipeline) {
    await store.updateLead(existing.id, { ...mergeLeadUpdate(existing, incoming, now()), updated_at: at });
    return;
  }
  const w = await patchWithRetry(store.pipeline, "lead_candidates", ws, existing.id, {
    owner: "atlas_discovery", reads: ["company_verification", "qualification", "statuses", "provenance"], readColumns: ["status"],
    compute: (s) => {
      const m = mergeLeadUpdate({ raw: { agentory_pipeline: s.ap }, status: s.columns.status }, incoming, now());
      const nap = m.raw.agentory_pipeline as Record<string, unknown>;
      const set: Record<string, unknown> = {};
      for (const k of DISCOVERY_LEAD_KEYS) set[k] = k in nap ? nap[k] : null;
      for (const [k, v] of Object.entries(nap)) {
        if (k === "company_verification") { if (JSON.stringify(v) !== JSON.stringify(s.ap.company_verification)) set[k] = v; continue; }
        set[k] = v;
      }
      return { set, ...(m.status ? { columns: { status: m.status } } : {}) };
    },
  });
  if (!w.ok) throw new Error(`lead update: ${w.reason}`);
}

async function upsertContact(store: LeadStore, r: PipelineRow, accountId: string, at: string): Promise<string> {
  const c = r.contact!;
  const ws = r.account.workspace_id;
  const li = typeof c.linkedin_url === "string" && c.linkedin_url.trim() ? c.linkedin_url.trim() : null;
  if (li) {
    const hit = await store.findContactByLinkedin(ws, li);
    if (hit) { await store.updateContact(hit.id, { raw: { ...(hit.raw ?? {}), ...((c.raw ?? {}) as Record<string, unknown>) }, updated_at: at }); return hit.id; }
  }
  const ins = await store.insertContact({ ...c, account_id: accountId });
  if ("conflict" in ins) {
    const again = li ? await store.findContactByLinkedin(ws, li) : null;
    if (!again) throw new Error("contact insert conflicted and no existing contact was found");
    return again.id;
  }
  return ins.id;
}

/** The Supabase implementation of the store (service role, this workspace's rows only). */
export function supabaseLeadStore(admin: SupabaseClient, opts: { transactional?: boolean; atomic?: boolean } = {}): LeadStore {
  const one = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data as never;
  };
  const insert = async (table: string, row: Record<string, unknown>): Promise<Inserted> => {
    const { data, error } = await admin.from(table).insert(row).select("id").single();
    if (error) { if ((error as { code?: string }).code === "23505") return { conflict: true }; throw new Error(`${table} insert: ${error.message}`); }
    return { id: data.id };
  };
  const update = async (table: string, id: string, patch: Record<string, unknown>) => { await one(admin.from(table).update(patch).eq("id", id)); };
  return {
    findAccountByDomain: (ws, d) => one(admin.from("accounts").select("id, raw").eq("workspace_id", ws).eq("domain", d).limit(1).maybeSingle()),
    findAccountByName: (ws, n) => one(admin.from("accounts").select("id, domain, raw").eq("workspace_id", ws).eq("name", n).limit(1).maybeSingle()),
    insertAccount: (row) => insert("accounts", row),
    updateAccount: (id, p) => update("accounts", id, p),
    findContactByLinkedin: (ws, u) => one(admin.from("contacts").select("id, raw").eq("workspace_id", ws).eq("linkedin_url", u).limit(1).maybeSingle()),
    insertContact: (row) => insert("contacts", row),
    updateContact: (id, p) => update("contacts", id, p),
    findLeadById: (ws, id) => one(admin.from("lead_candidates").select("id, raw, status").eq("workspace_id", ws).eq("id", id).maybeSingle()),
    findPipelineLeadForAccount: (ws, a, t) => one(admin.from("lead_candidates").select("id, raw, status").eq("workspace_id", ws).eq("account_id", a).eq("lead_type", t).order("created_at", { ascending: true }).limit(1).maybeSingle()),
    insertLead: (row) => insert("lead_candidates", row),
    updateLead: (id, p) => update("lead_candidates", id, p),
    ...(opts.atomic ? { pipeline: supabasePipelineStore(admin) } : {}),
    ...(opts.transactional && !opts.atomic ? {
      persistLeadTx: async (row: PipelineRow) => {
        const { data, error } = await admin.rpc("lead_pipeline_persist_lead", {
          p_workspace_id: row.lead_candidate.workspace_id, p_account: { ...row.account, domain: canonicalDomain(row.account.domain) },
          p_contact: row.contact ?? null, p_lead: row.lead_candidate, p_existing_lead_id: row.existingLeadId,
        });
        if (error) throw new Error(`lead_pipeline_persist_lead: ${error.message}`);
        const d = data as { account_id: string; contact_id: string | null; lead_id: string; created: boolean };
        return { accountId: d.account_id, contactId: d.contact_id, leadId: d.lead_id, created: d.created };
      },
    } : {}),
  };
}

// ── STRONGER EVIDENCE IS NEVER ERASED (native verification, 2026-12-05) ─────────────────────
//
// A later DISCOVERY that meets a company already verified used to replace
// `raw.agentory_pipeline` wholesale: the verification, its evidence and its verdict vanished,
// and the lead's status kept whatever it was, out of step with the new attribution. Now:
//   * `company_verification` (verifyExisting.ts) always survives a discovery update;
//   * while it is FRESH (its record within the size-band window, 90 days), its verdict outranks a
//     discovery row's provider-reported reading: the qualification and statuses are kept;
//   * once it is stale, the discovery verdict applies and the verification stays as history;
//   * the status follows the effective verdict — but only a pipeline-owned status (new /
//     qualified / rejected); a person's own status (watch, archived…) is never overwritten.

const FACT_RANK: Readonly<Record<string, number>> = Object.freeze({ unknown: 0, provider_reported: 1, unverified_identity: 1, source_backed: 3, verified: 3, contested: 3, corroborated: 4 });
const rankOf = (f: unknown) => FACT_RANK[String((f as { status?: unknown } | null)?.status ?? "unknown")] ?? 0;

export function verificationIsFresh(v: CompanyVerification | null, now: Date): boolean {
  if (!v) return false;
  const t = Date.parse(v.record?.observed_at ?? v.verified_at);
  return Number.isFinite(t) && now.getTime() - t <= VERIFY_FRESHNESS_DAYS.company_size * 86_400_000;
}

export function mergeLeadUpdate(existing: { raw: Record<string, unknown> | null; status?: string | null }, incoming: Record<string, unknown>, now: Date): { raw: Record<string, unknown>; status?: string } {
  const prevRaw = existing.raw ?? {};
  const v = storedVerification({ leadRaw: prevRaw } as VerifyLead);
  const fresh = verificationIsFresh(v, now);
  // The first signal that led to this lead stays its signal: a later run never replaces or drops it.
  const ap: Record<string, unknown> = { ...withSourceSignal(incoming, attributionSignalId(prevRaw.agentory_pipeline)) };
  if (v) {
    ap.company_verification = fresh ? v : { ...v, stale: true };
    if (fresh) {
      const prevAp = (prevRaw.agentory_pipeline ?? {}) as Record<string, unknown>;
      ap.qualification = prevAp.qualification ?? ap.qualification;
      ap.statuses = { ...((incoming.statuses ?? {}) as Record<string, unknown>), qualification: v.eligibility };
    }
  }
  const eligibility = String(((ap.statuses ?? {}) as { qualification?: unknown }).qualification ?? "pending") as CompanyVerification["eligibility"];
  const status = statusForVerdict(fresh && v ? v.verdict : verdictOf(eligibility), existing.status);
  return { raw: { ...prevRaw, agentory_pipeline: ap }, ...(existing.status !== undefined && status !== existing.status ? { status } : {}) };
}

/** Company facts merged fact by fact: a weaker reading never replaces a stronger one. */
export function mergeAccountAttribution(prev: Record<string, unknown> | null, incoming: Record<string, unknown>): Record<string, unknown> {
  const prevAp = ((prev ?? {}).agentory_pipeline ?? {}) as Record<string, unknown>;
  const pf = (prevAp.company_facts ?? {}) as Record<string, unknown>;
  const nf = (incoming.company_facts ?? {}) as Record<string, unknown>;
  const facts: Record<string, unknown> = { ...pf };
  for (const [k, f] of Object.entries(nf)) if (!(k in pf) || rankOf(f) >= rankOf(pf[k])) facts[k] = f;
  return { ...prevAp, ...incoming, company_facts: facts };
}

// ── writing a verification ──────────────────────────────────────────────────────────────────

export interface VerificationStore {
  /** Both scoped by workspace AND id: a row of another workspace is never touched. */
  updateLead(workspaceId: string, id: string, patch: Record<string, unknown>): Promise<void>;
  updateAccount(workspaceId: string, id: string, patch: Record<string, unknown>): Promise<void>;
  /** The atomic per-key writer (M-1). Present = written from the CURRENT rows, never the run's snapshot. */
  pipeline?: PipelineStore;
}

export function verificationSummary(v: CompanyVerification): string {
  const head = v.verdict === "qualified" ? "Verified: meets every requirement" : v.verdict === "rejected" ? "Verified: excluded" : "Verification: needs review";
  const why = v.verdict === "rejected" ? v.checks.find((c) => c.result === "fail")?.reason
    : v.verdict === "pending" ? v.remaining_gaps[0]?.reason : null;
  return (why ? `${head} — ${why}` : head).slice(0, 500);
}

/**
 * Writes each lead's verdict, status and evidence TOGETHER (one update per lead), and the
 * account's company facts. Ids are the existing rows': nothing is inserted, so account, contact
 * and lead ids never change. Writing the same verification twice leaves the same row.
 */
export async function persistVerification(store: VerificationStore, workspaceId: string, leads: readonly VerifyLead[], outcomes: readonly LeadOutcome[], now: () => Date = () => new Date()): Promise<{ updated: number; failed: number; rows: { leadId: string; status: string | null; error?: string }[] }> {
  const out = { updated: 0, failed: 0, rows: [] as { leadId: string; status: string | null; error?: string }[] };
  const at = now().toISOString();
  for (const o of outcomes) {
    const l = leads.find((x) => x.leadId === o.leadId);
    if (!l) continue;
    const v = o.verification;
    try {
      if (store.pipeline) {
        const status = await writeVerificationAtomic(store.pipeline, workspaceId, l, v);
        out.updated++; out.rows.push({ leadId: l.leadId, status });
        continue;
      }
      const prevAp = (l.leadRaw?.agentory_pipeline ?? {}) as Record<string, unknown>;
      const status = statusForVerdict(v.verdict, l.status);
      const ap = {
        ...prevAp, company_verification: v,
        statuses: { ...((prevAp.statuses ?? {}) as Record<string, unknown>), qualification: v.eligibility },
        qualification: { ...((prevAp.qualification ?? {}) as Record<string, unknown>), eligibility: v.eligibility, checks: v.checks,
          gaps: [...new Set(v.remaining_gaps.map((g) => g.dimension))], decided_by: v.version, decided_at: v.verified_at },
      };
      await store.updateLead(workspaceId, l.leadId, { raw: { ...(l.leadRaw ?? {}), agentory_pipeline: ap }, status, reason: verificationSummary(v), updated_at: at });
      const accAp = (l.accountRaw?.agentory_pipeline ?? {}) as Record<string, unknown>;
      const facts = v.facts as unknown as Record<string, unknown>;
      const merged = mergeAccountAttribution(l.accountRaw, { ...accAp, company_facts: Object.fromEntries(Object.entries(facts).map(([k, f]) => [k, f])) });
      await store.updateAccount(workspaceId, l.accountId, {
        raw: { ...(l.accountRaw ?? {}), agentory_pipeline: merged },
        // The account's location is the COMPANY's headquarters, and only when the record proved it.
        ...(v.facts.headquarters.status === "verified" ? { location: v.facts.headquarters.value } : {}),
        ...((v.facts.industry.status === "source_backed" || v.facts.industry.status === "corroborated") && v.facts.industry.value ? { industry: v.facts.industry.value } : {}),
        updated_at: at,
      });
      out.updated++; out.rows.push({ leadId: l.leadId, status });
    } catch (e) {
      out.failed++; out.rows.push({ leadId: l.leadId, status: null, error: String((e as Error)?.message ?? e).slice(0, 200) });
    }
  }
  return out;
}

/**
 * The atomic verification write. The verdict and evidence were computed from the run's snapshot
 * (that is correct: they come from the evidence), but the WRITE is computed from the rows as they
 * are now: another lead of the same company, a discovery update or anything else written since the
 * run started survives. Lead: verdict, status and evidence together (one patch). Account: company
 * facts merged fact by fact with the current ones; nothing else of the account changes.
 */
async function writeVerificationAtomic(pipeline: PipelineStore, workspaceId: string, l: VerifyLead, v: CompanyVerification): Promise<string> {
  let status = "";
  const lead = await patchWithRetry(pipeline, "lead_candidates", workspaceId, l.leadId, {
    owner: "atlas_verification", reads: ["statuses", "qualification", "company_verification"], readColumns: ["status"],
    compute: (s) => {
      status = statusForVerdict(v.verdict, s.columns.status);
      return {
        set: {
          company_verification: v,
          statuses: { ...((s.ap.statuses ?? {}) as Record<string, unknown>), qualification: v.eligibility },
          qualification: { ...((s.ap.qualification ?? {}) as Record<string, unknown>), eligibility: v.eligibility, checks: v.checks,
            gaps: [...new Set(v.remaining_gaps.map((g) => g.dimension))], decided_by: v.version, decided_at: v.verified_at },
        },
        columns: { status, reason: verificationSummary(v) },
      };
    },
  });
  if (!lead.ok) throw new Error(`lead_candidates update: ${lead.reason === "not_found" ? "row not found in this workspace" : lead.reason}`);
  const facts = v.facts as unknown as Record<string, unknown>;
  const acc = await patchWithRetry(pipeline, "accounts", workspaceId, l.accountId, {
    owner: "atlas_verification", reads: ["company_facts"],
    compute: (s) => ({
      set: { company_facts: mergeAccountAttribution({ agentory_pipeline: s.ap }, { company_facts: facts }).company_facts },
      columns: {
        // The account's location is the COMPANY's headquarters, and only when the record proved it.
        ...(v.facts.headquarters.status === "verified" ? { location: v.facts.headquarters.value } : {}),
        ...((v.facts.industry.status === "source_backed" || v.facts.industry.status === "corroborated") && v.facts.industry.value ? { industry: v.facts.industry.value } : {}),
      },
    }),
  });
  if (!acc.ok) throw new Error(`accounts update: ${acc.reason === "not_found" ? "row not found in this workspace" : acc.reason}`);
  return status;
}

export function supabaseVerificationStore(admin: SupabaseClient, opts: { atomic?: boolean } = {}): VerificationStore {
  const upd = async (table: string, ws: string, id: string, patch: Record<string, unknown>) => {
    const { data, error } = await admin.from(table).update(patch).eq("workspace_id", ws).eq("id", id).select("id");
    if (error) throw new Error(`${table} update: ${error.message}`);
    if (!Array.isArray(data) || data.length !== 1) throw new Error(`${table} update: row not found in this workspace`);
  };
  return { updateLead: (ws, id, p) => upd("lead_candidates", ws, id, p), updateAccount: (ws, id, p) => upd("accounts", ws, id, p),
    ...(opts.atomic ? { pipeline: supabasePipelineStore(admin) } : {}) };
}
