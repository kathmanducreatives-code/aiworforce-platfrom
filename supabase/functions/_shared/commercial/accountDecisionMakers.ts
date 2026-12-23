// D2 · ACCOUNT-BASED DECISION-MAKER DISCOVERY — a separately validated provenance path.
//
// WHY A NEW PATH. unlock-founders and run-lead-action prove a company by reading it back from a
// run-agent `tasks.result`. That check is correct for them and is NOT loosened here: those
// functions are not touched, and nothing here reads or writes `tasks`. Instead, a company the
// workspace already holds as an ACCOUNT (resolved by ATLAS or a LISA hand-off) is proven by:
//
//   1. canonical company identity  the account's own stored domain, normalised (lowercase, no
//                                  scheme / "www." / path). Refused: free-mail and placeholder
//                                  domains, IP addresses, a domain the caller supplies that differs.
//   2. workspace authorization     the account row's workspace must be the caller's; only an
//                                  owner/admin may plan or run (a viewer or editor is refused).
//   3. evidence linkage            at least one stored evidence item with an original https URL
//                                  (verification record, website read or a LISA signal), and the
//                                  four-question assessment must be ACTIONABLE (never ineligible,
//                                  excluded or rejected by the user).
//   4. explicit approval           a plan hash over everything the run may do, MAC-signed with a key
//                                  label of its own: a discovery or verify token can never be
//                                  replayed as a decision-maker approval, and vice versa. Run
//                                  re-derives the plan from current state; any change → refused.
//   5. idempotency                 one ledger key per (workspace, account, plan hash). A replay
//                                  returns the settled result and buys nothing; a concurrent run sees
//                                  in_progress; nothing is retried automatically.
//   6. hard spending controls      people ≤ DM_HARD_CAPS.maxPeople, est. ≤ DM_HARD_CAPS.maxUsd per
//                                  account, both inside the plan hash; a provider charge above the
//                                  approved cap is recorded at its real value and stops the run.
//
// What it returns: people whose title matches the Brain's buyer personas AT THE SAME DOMAIN,
// labelled "reported by <provider>, not verified". No email, phone or enrichment field is ever
// requested or kept; no outreach is proposed.

import { canonicalJson } from "./assessmentStore.ts";
import { personaFor, type CompanyAssessmentD2, type EvidenceRef } from "./companyAssessment.ts";

export const DM_VERSION = "account-dm-1" as const;
export const DM_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const DM_KEY_LABEL = "agentory/commercial/account-decision-makers/v1";
export const DM_HARD_CAPS = Object.freeze({ maxPeople: 5, maxUsd: 0.10 });
const ROLES_ALLOWED = new Set(["owner", "admin"]);

const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com", "live.com", "aol.com", "icloud.com", "proton.me", "protonmail.com", "gmx.com", "mail.com"]);
const PLACEHOLDER = /(^|\.)(example\.(com|org|net)|example|test|invalid|localhost|local)$/;

/** Canonical registrable-looking domain, or null when it cannot identify a company. */
export function canonicalDomain(raw: unknown, opts: { allowFixtureDomains?: boolean } = {}): string | null {
  let d = String(raw ?? "").trim().toLowerCase();
  if (!d) return null;
  d = d.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0].replace(/\.$/, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return null;
  if (/^\d+(\.\d+){3}$/.test(d)) return null;
  if (FREE_MAIL.has(d)) return null;
  if (PLACEHOLDER.test(d) && !opts.allowFixtureDomains) return null;
  return d;
}

export interface AccountRow { id: string; workspace_id: string; name: string; domain: string | null }
export interface DmCapability { provider: string; enabled: boolean; unit_usd: number | null; reason?: string }
export interface DmPlan {
  v: typeof DM_VERSION; workspace_id: string; account_id: string; company: string; domain: string;
  provider: string; titles: string[]; max_people: number; max_usd: number; evidence_ids: string[]; plan_hash: string;
  contact_enrichment: false; outreach: false;
}
export type DmRefusal = { ok: false; status: 400 | 402 | 403 | 404 | 409; code: string; reason: string };

export interface DmDeps {
  loadAccount(workspaceId: string, accountId: string): Promise<AccountRow | null>;
  /** The four-question assessment and its evidence, from stored rows only (no spend). */
  loadAssessment(workspaceId: string, accountId: string): Promise<CompanyAssessmentD2 | null>;
  buyerPersonas(workspaceId: string): Promise<string[]>;
  capability(workspaceId: string): Promise<DmCapability>;
  allowFixtureDomains?: boolean;
}

async function sha(v: unknown): Promise<string> {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(v))));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Linked evidence: stored items with an original https URL that the assessment rests on. */
export function linkedEvidence(evidence: readonly EvidenceRef[]): EvidenceRef[] {
  return evidence.filter((e) => (e.kind === "verification_record" || e.kind === "website" || e.kind === "lisa_signal" || e.kind === "lisa_source_read") && /^https:\/\//i.test(e.url ?? ""));
}

/** Free: validates everything and returns the plan to approve. Makes no provider call. */
export async function planDecisionMakers(d: DmDeps, i: { workspaceId: string; role: string; accountId: string; maxPeople?: number; maxUsd?: number }): Promise<{ ok: true; plan: DmPlan } | DmRefusal> {
  if (!ROLES_ALLOWED.has(i.role)) return { ok: false, status: 403, code: "role_not_allowed", reason: "only a workspace owner or admin can plan paid people search" };
  const acc = await d.loadAccount(i.workspaceId, i.accountId);
  if (!acc) return { ok: false, status: 404, code: "account_not_found", reason: "no such account" };
  if (acc.workspace_id !== i.workspaceId) return { ok: false, status: 403, code: "wrong_workspace", reason: "the account belongs to another workspace" };
  const domain = canonicalDomain(acc.domain, { allowFixtureDomains: d.allowFixtureDomains });
  if (!domain) return { ok: false, status: 409, code: "no_canonical_identity", reason: "the account has no company domain that can identify it" };
  const a = await d.loadAssessment(i.workspaceId, i.accountId);
  if (!a || a.account_id !== acc.id || a.workspace_id !== i.workspaceId) return { ok: false, status: 409, code: "not_assessed", reason: "the account has no stored assessment" };
  if (a.company.domain && canonicalDomain(a.company.domain, { allowFixtureDomains: d.allowFixtureDomains }) !== domain) {
    return { ok: false, status: 409, code: "identity_mismatch", reason: "the assessment names a different domain than the account" };
  }
  if (!a.actionable) return { ok: false, status: 409, code: "not_actionable", reason: `the company is ${a.eligibility.excluded_by ? "excluded" : a.user_decision.state === "rejected" ? "rejected by you" : "not eligible"}` };
  const ev = linkedEvidence(a.evidence);
  if (ev.length === 0) return { ok: false, status: 409, code: "no_linked_evidence", reason: "no stored evidence with an original source links this company" };
  const titles = [...new Set((await d.buyerPersonas(i.workspaceId)).map((t) => t.trim()).filter(Boolean))].sort();
  if (titles.length === 0) return { ok: false, status: 409, code: "no_buyer_personas", reason: "the Company Brain names no buyer personas" };
  const cap = await d.capability(i.workspaceId);
  if (!cap.enabled || cap.unit_usd === null || !(cap.unit_usd >= 0)) return { ok: false, status: 402, code: "capability_unavailable", reason: cap.reason ?? `${cap.provider} people search is not available to this workspace` };
  const maxPeople = Math.floor(i.maxPeople ?? DM_HARD_CAPS.maxPeople);
  if (!(maxPeople >= 1 && maxPeople <= DM_HARD_CAPS.maxPeople)) return { ok: false, status: 400, code: "over_hard_cap", reason: `at most ${DM_HARD_CAPS.maxPeople} people per company` };
  const est = r6(maxPeople * cap.unit_usd);
  const maxUsd = r6(i.maxUsd ?? Math.min(DM_HARD_CAPS.maxUsd, est));
  if (!(maxUsd > 0 || est === 0) || maxUsd > DM_HARD_CAPS.maxUsd) return { ok: false, status: 400, code: "over_hard_cap", reason: `at most $${DM_HARD_CAPS.maxUsd} per company` };
  if (est > maxUsd) return { ok: false, status: 409, code: "cost_cap", reason: `estimated $${est} exceeds the $${maxUsd} cap` };
  const body = { v: DM_VERSION, workspace_id: i.workspaceId, account_id: acc.id, company: acc.name, domain, provider: cap.provider, titles,
    max_people: maxPeople, max_usd: maxUsd, evidence_ids: ev.map((e) => e.id).sort(), contact_enrichment: false as const, outreach: false as const };
  return { ok: true, plan: { ...body, plan_hash: await sha(body) } };
}

// ── approval token (own key label) ───────────────────────────────────────────

interface DmTokenPayload { v: typeof DM_VERSION; workspaceId: string; accountId: string; planHash: string; approvedBy: string; role: string; issuedAt: number; expiresAt: number }
const te = new TextEncoder();
const b64u = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const ab = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;
const hk = (raw: Uint8Array) => crypto.subtle.importKey("raw", ab(raw), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);

export interface DmSigner {
  sign(p: Omit<DmTokenPayload, "v" | "issuedAt" | "expiresAt">, now?: Date): Promise<string>;
  verify(token: string, expect: { workspaceId: string; accountId: string; planHash: string }, now?: Date): Promise<{ ok: true; payload: DmTokenPayload } | { ok: false; reason: string }>;
}

export async function dmSigner(serverSecret: string): Promise<DmSigner> {
  if (!serverSecret || serverSecret.length < 16) throw new Error("dm signer: missing server secret");
  const key = await hk(new Uint8Array(await crypto.subtle.sign("HMAC", await hk(te.encode(serverSecret)), ab(te.encode(DM_KEY_LABEL)))));
  const mac = async (b: string) => new Uint8Array(await crypto.subtle.sign("HMAC", key, ab(te.encode(b))));
  return {
    async sign(p, now = new Date()) {
      if (!ROLES_ALLOWED.has(p.role)) throw new Error("only an owner or admin can approve");
      const body = b64u(te.encode(JSON.stringify({ v: DM_VERSION, issuedAt: now.getTime(), expiresAt: now.getTime() + DM_TOKEN_TTL_MS, ...p })));
      return `${body}.${b64u(await mac(body))}`;
    },
    async verify(token, expect, now = new Date()) {
      const [body, sig, extra] = String(token ?? "").split(".");
      if (!body || !sig || extra !== undefined) return { ok: false, reason: "malformed approval" };
      let given: Uint8Array; try { given = unb64u(sig); } catch { return { ok: false, reason: "malformed approval" }; }
      const want = await mac(body);
      let diff = given.length ^ want.length;
      for (let k = 0; k < Math.min(given.length, want.length); k++) diff |= given[k] ^ want[k];
      if (diff !== 0) return { ok: false, reason: "approval signature does not verify" };
      let p: DmTokenPayload; try { p = JSON.parse(new TextDecoder().decode(unb64u(body))); } catch { return { ok: false, reason: "malformed approval" }; }
      if (p.v !== DM_VERSION) return { ok: false, reason: "not a decision-maker approval" };
      if (now.getTime() > p.expiresAt) return { ok: false, reason: "approval expired; plan again" };
      if (p.workspaceId !== expect.workspaceId) return { ok: false, reason: "approval is for another workspace" };
      if (p.accountId !== expect.accountId) return { ok: false, reason: "approval is for another company" };
      if (p.planHash !== expect.planHash) return { ok: false, reason: "the plan changed since it was approved" };
      if (!ROLES_ALLOWED.has(p.role)) return { ok: false, reason: "approval was not given by an owner or admin" };
      return { ok: true, payload: p };
    },
  };
}

// ── run ──────────────────────────────────────────────────────────────────────

export interface ProviderPerson { name?: string | null; title?: string | null; company_domain?: string | null; profile_url?: string | null; [k: string]: unknown }
export interface DmPerson { name: string | null; title: string; persona: string; source: string; verified: false; label: string; evidence_id: string; profile_url: string | null; observed_at: string }
export interface DmResult { people: DmPerson[]; dropped: { other_company: number; no_persona: number; over_limit: number }; cost_usd: number; provider: string }

export interface DmLedger {
  claim(i: { key: string; workspaceId: string; reserveUsd: number }): Promise<{ state: "new" } | { state: "in_progress" } | { state: "failed"; code: string } | { state: "settled"; result: DmResult }>;
  settle(i: { key: string; workspaceId: string; costUsd: number; result: DmResult }): Promise<void>;
  fail(i: { key: string; workspaceId: string; code: string; charged: boolean; costUsd: number | null }): Promise<void>;
}
export interface DmRunDeps extends DmDeps {
  signer: DmSigner;
  ledger: DmLedger;
  /** Exactly one provider call: people at this domain with these titles. Never asks for email or phone. */
  searchPeople(i: { domain: string; titles: string[]; limit: number; idempotencyKey: string }): Promise<{ people: ProviderPerson[]; cost_usd: number }>;
  now?: () => Date;
}
export type DmRunOutcome =
  | { ok: true; replayed: boolean; plan_hash: string; result: DmResult }
  | DmRefusal
  | { ok: false; status: 502; code: "provider_error" | "unexpected_charge"; reason: string; cost_usd: number | null };

export const dmIdempotencyKey = (ws: string, account: string, planHash: string) => `dm:${DM_VERSION}:${ws}:${account}:${planHash}`;

export async function runDecisionMakers(d: DmRunDeps, i: { workspaceId: string; role: string; accountId: string; planHash: string; approval: string; maxPeople?: number; maxUsd?: number }): Promise<DmRunOutcome> {
  const now = d.now?.() ?? new Date();
  const tok = await d.signer.verify(i.approval, { workspaceId: i.workspaceId, accountId: i.accountId, planHash: i.planHash }, now);
  if (!tok.ok) return { ok: false, status: 403, code: "approval_invalid", reason: tok.reason };
  // Re-derive from CURRENT state: the account, assessment, personas, capability and caps must still
  // produce exactly the approved plan.
  const re = await planDecisionMakers(d, { workspaceId: i.workspaceId, role: i.role, accountId: i.accountId, maxPeople: i.maxPeople, maxUsd: i.maxUsd });
  if (!re.ok) return re;
  if (re.plan.plan_hash !== i.planHash) return { ok: false, status: 409, code: "plan_changed", reason: "the company, evidence, personas, provider or caps changed since approval; plan again" };
  const p = re.plan;
  const key = dmIdempotencyKey(i.workspaceId, i.accountId, p.plan_hash);
  const c = await d.ledger.claim({ key, workspaceId: i.workspaceId, reserveUsd: p.max_usd });
  if (c.state === "settled") return { ok: true, replayed: true, plan_hash: p.plan_hash, result: c.result };
  if (c.state === "in_progress") return { ok: false, status: 409, code: "in_progress", reason: "this approved search is already running" };
  if (c.state === "failed") return { ok: false, status: 409, code: "attempt_failed", reason: `this approved search already failed (${c.code}); nothing is retried automatically — plan and approve again` };
  let got: { people: ProviderPerson[]; cost_usd: number };
  try {
    got = await d.searchPeople({ domain: p.domain, titles: p.titles, limit: p.max_people, idempotencyKey: key });
  } catch (e) {
    await d.ledger.fail({ key, workspaceId: i.workspaceId, code: "provider_error", charged: true, costUsd: null });
    return { ok: false, status: 502, code: "provider_error", reason: String((e as Error)?.message ?? e), cost_usd: null };
  }
  const cost = r6(Number(got.cost_usd));
  if (!Number.isFinite(cost) || cost > p.max_usd) {
    await d.ledger.fail({ key, workspaceId: i.workspaceId, code: "unexpected_charge", charged: true, costUsd: Number.isFinite(cost) ? cost : null });
    return { ok: false, status: 502, code: "unexpected_charge", reason: `the provider reported $${cost}, above the approved $${p.max_usd}; stopped`, cost_usd: Number.isFinite(cost) ? cost : null };
  }
  const dropped = { other_company: 0, no_persona: 0, over_limit: 0 };
  const people: DmPerson[] = [];
  const observed = now.toISOString();
  for (const raw of got.people ?? []) {
    if (canonicalDomain(raw.company_domain, { allowFixtureDomains: d.allowFixtureDomains }) !== p.domain) { dropped.other_company++; continue; }
    const persona = personaFor(raw.title ?? null, p.titles);
    if (!persona) { dropped.no_persona++; continue; }
    if (people.length >= p.max_people) { dropped.over_limit++; continue; }
    people.push({                                      // only these fields are kept: no email, phone or enrichment
      name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null, title: String(raw.title).trim(), persona,
      source: p.provider, verified: false, label: `role reported by ${p.provider}, not verified`,
      evidence_id: `${key}:${people.length}`, profile_url: typeof raw.profile_url === "string" && /^https:\/\//i.test(raw.profile_url) ? raw.profile_url : null,
      observed_at: observed,
    });
  }
  const result: DmResult = { people, dropped, cost_usd: cost, provider: p.provider };
  await d.ledger.settle({ key, workspaceId: i.workspaceId, costUsd: cost, result });
  return { ok: true, replayed: false, plan_hash: p.plan_hash, result };
}
