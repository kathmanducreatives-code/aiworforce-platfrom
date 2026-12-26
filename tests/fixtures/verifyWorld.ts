// Offline world for NATIVE ATLAS VERIFICATION tests (edge + frontend): Northwind-shaped leads and criteria.
// The REAL service, record normaliser, identity gate, website grounding, shared engine, signer,
// ledger and persistence run; only Apify and the model are fakes at their boundary.

import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleVerifyRequest, parseVerifyRequest, type VerifyDeps } from "../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { persistVerification, mergeLeadUpdate, type VerificationStore } from "../../supabase/functions/_shared/leadPipeline/persistRows.ts";
import { memoryEvidenceCache } from "../../supabase/functions/_shared/leadPipeline/evidenceCache.ts";
import { ApifyRefusal, ledgeredInvoker } from "../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { modelGrounder } from "../../supabase/functions/_shared/leadPipeline/businessModelCheck.ts";
import { planSigner } from "../../supabase/functions/_shared/leadPipeline/planToken.ts";
import { memoryLedger } from "../../supabase/functions/_shared/discoveryProviders/budget.ts";
import type { ActorInvoker } from "../../supabase/functions/_shared/discoveryProviders/adapters/apify.ts";
import type { CompanyVerification, LeadPlan, Verdict, VerifyEstimate, VerifyLead, VerifySelection } from "../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import type { VerificationWriteResult } from "../../supabase/functions/_shared/leadPipeline/verifyService.ts";

export const WS = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
export const OTHER = "88def1a7-a9b8-4445-9ea1-f42aece359bb";
export const PLAN = "b7fad9b1-c5fd-429a-bb2f-160d43ef6e74";
export const NOW = () => new Date("2026-12-05T12:00:00Z");
export const SIGNER = await planSigner("offline-test-secret-0123456789abcdef");
export const QUERY = "Find 10 US manufacturers with 10-200 employees";

const crit = (id: string, dimension: string, value: unknown, source = "user_stated") =>
  ({ id, kind: "hard", dimension, value, label: id, source, user_phrase: "", rationale: "", status: "ok" });
// Northwind's stored hard criteria (Brain TEST diagnostic, 2026-12-05).
export const CRITERIA = [
  crit("geography:united_states", "geography", "United States"),
  crit("industry:manufacturing", "industry", "manufacturing"),
  crit("company_size:10_200", "company_size", { min: 10, max: 200 }),
  crit("brain:exclusion:industry:consumer_retail", "exclusion", { field: "excluded_company_types", value: ["Consumer Retail"] }, "company_brain_policy"),
  crit("memory:exclusion:industry:crypto", "exclusion", { field: "excluded_company_types", value: ["crypto"] }, "company_brain_policy"),
];

type Co = { slug: string | null; name: string; site: string; industry: string; recordSite?: string; page: string; value: string };
const COS: Co[] = [
  { slug: "kettle", name: "Kettle Valve Works", site: "kettle.example", industry: "Industrial Machinery Manufacturing",
    page: "Kettle Valve Works manufactures control software for industrial plants and the engineering teams at utilities.", value: "b2b_software" },
  { slug: "harbor", name: "Harbor Kids", site: "harborkids.example", industry: "Toy Manufacturing",
    page: "Harbor Kids sells toys and games to consumers through our online store. Free shipping for families.", value: "consumer" },
  { slug: "maple", name: "Maple Goods", site: "maple.example", industry: "Housewares Manufacturing",
    page: "Maple Goods sells kitchenware to consumers in our online shop and supplies restaurants and other businesses wholesale.", value: "b2b_service" },
  // Its LinkedIn record names ANOTHER website: identity conflict.
  { slug: "quartz", name: "Quartz Data", site: "quartz.example", recordSite: "quartz-other.example", industry: "Machinery Manufacturing", page: "Quartz.", value: "unknown" },
  { slug: null, name: "No Link Co", site: "nolink.example", industry: "Manufacturing", page: "No Link.", value: "unknown" },
];

type CompanyRecord = Record<string, unknown>;
const record = (c: Co): CompanyRecord => ({ id: `li-${c.slug}`, name: c.name, linkedinUrl: `https://www.linkedin.com/company/${c.slug}`, website: `https://${c.recordSite ?? c.site}`, description: null,
  employeeCount: 85, employeeCountRange: { start: 51, end: 200 }, industries: [{ name: c.industry }],
  locations: [{ headquarter: true, city: "Austin", country: "US", parsed: { text: "Austin, United States", countryFull: "United States" } }], companyType: "Privately Held" });

function fakeApify(o: { failPages?: boolean; refuse?: string; recordOverrides?: Record<string, CompanyRecord> } = {}) {
  const calls: { actor: string; key: string; urls: string[] }[] = [];
  const invoke: ActorInvoker = (actor, input, opts) => {
    if (o.refuse) return Promise.reject(new ApifyRefusal(o.refuse));
    if (actor === "apify_linkedin_company_details") {
      const urls = input.companies as string[];
      calls.push({ actor, key: opts.idempotencyKey, urls });
      return Promise.resolve({ items: urls.map((u) => { const c = COS.find((x) => u.endsWith(`/${x.slug}`))!; return { ...record(c), ...(o.recordOverrides?.[c.slug!] ?? {}) }; }), runId: "run-rec" });
    }
    if (actor === "apify_website_content") {
      const urls = (input.startUrls as { url: string }[]).map((x) => x.url);
      calls.push({ actor, key: opts.idempotencyKey, urls });
      if (o.failPages) return Promise.reject(new Error("apify 502"));
      return Promise.resolve({ items: urls.map((u) => { const host = new URL(u).host; const home = new URL(u).pathname === "/";
        const c = COS.find((x) => x.site === host);
        return home && c ? { url: u, text: c.page, crawl: { loadedUrl: u, httpStatusCode: 200 } } : { url: u, text: "", crawl: { loadedUrl: u, httpStatusCode: 404 } }; }), runId: "run-pages" });
    }
    throw new Error(`unexpected actor ${actor}`);
  };
  return { invoke, calls };
}

const fakeModel = (calls: string[]) => (req: { messages: { content: string }[] }) => {
  const p = JSON.parse(req.messages[0].content);
  const page = (p.evidence as { evidence_id: string; evidence_type: string; source_text: string | null }[]).find((x) => x.evidence_type === "web_page" && x.source_text);
  const c = COS.find((x) => page?.source_text === x.page);
  calls.push(c?.site ?? "?");
  const value = c?.value ?? "unknown";
  const excerpt = page?.source_text?.split(". ")[0] ?? "";
  const claims = value === "unknown" || !page ? [] : [{ claim: `${c!.site} business model`, claim_type: "business_model", evidence_ids: [page.evidence_id], evidence_excerpts: [{ evidence_id: page.evidence_id, excerpt }] }];
  return Promise.resolve({ ok: true, json: {
    business_model: { value, confidence: value === "unknown" ? 0.2 : 0.9, claims }, company_fit: "pass", agentory_use_case: "plausible",
    mission_signal_assessment: { strongest_signal: null, signal_strength: "none", evidence_ids: [], reason: "" }, supporting_claims: [], conflicting_evidence_ids: [],
    missing_evidence: [], unknown_fields: [], confidence: 0.9, reason: "test" } });
};

type Row = VerifyLead & { workspaceId: string; contactId: string | null };
/** `recordOverrides`: per company slug, fields replacing the recorded LinkedIn company record (e.g. no headcount). */
export function world(o: { failPages?: boolean; refuse?: string; apifyConnected?: boolean; fingerprint?: () => string; criteria?: unknown[]; recordOverrides?: Record<string, CompanyRecord> } = {}) {
  const rows: Row[] = COS.map((c, i) => ({
    workspaceId: WS, leadId: `00000000-0000-4000-8000-00000000000${i + 1}`, accountId: `10000000-0000-4000-8000-00000000000${i + 1}`, contactId: `20000000-0000-4000-8000-00000000000${i + 1}`,
    status: "new", planId: PLAN, leadType: "lead_pipeline", name: c.name, domain: c.site, linkedinUrl: c.slug ? `https://www.linkedin.com/company/${c.slug}` : null,
    providerIndustry: "Manufacturing", providerEmployees: 80, providerLocation: "Toronto, Canada",
    leadRaw: { agentory_pipeline: { version: "lead-pipeline-v1", statuses: { qualification: "pending" }, qualification: { checks: CRITERIA.map((x) => ({ criterion_id: x.id, dimension: x.dimension, result: "unknown" })) } } },
    accountRaw: { agentory_pipeline: { company_facts: { industry: { value: ["Manufacturing"], status: "provider_reported" } } } },
  }));
  // A lead of ANOTHER workspace, never reachable from WS.
  rows.push({ ...rows[0], workspaceId: OTHER, leadId: "00000000-0000-4000-8000-000000000099", accountId: "10000000-0000-4000-8000-000000000099" });
  const ap = fakeApify(o);
  const ledger = memoryLedger();
  const cache = memoryEvidenceCache();
  const modelCalls: string[] = [];
  const secretAsks: string[] = [];
  const writes: { table: string; id: string; patch: Record<string, unknown> }[] = [];
  const store: VerificationStore = {
    updateLead: (ws, id, patch) => {
      const r = rows.find((x) => x.workspaceId === ws && x.leadId === id);
      if (!r) return Promise.reject(new Error("row not found in this workspace"));
      writes.push({ table: "lead", id, patch });
      if (patch.raw) r.leadRaw = patch.raw as Record<string, unknown>;
      if (patch.status) r.status = String(patch.status);
      return Promise.resolve();
    },
    updateAccount: (ws, id, patch) => {
      const r = rows.find((x) => x.workspaceId === ws && x.accountId === id);
      if (!r) return Promise.reject(new Error("row not found in this workspace"));
      writes.push({ table: "account", id, patch });
      if (patch.raw) r.accountRaw = patch.raw as Record<string, unknown>;
      return Promise.resolve();
    },
  };
  const criteria = o.criteria ?? CRITERIA;
  const mission = () => ({ criteria: structuredClone(criteria), requested_count: 10 });
  const d: VerifyDeps = {
    userId: "u-owner", flags: { enabled: true, workspaces: new Set([WS, OTHER]), signals: false, phones: false, verify: true },
    store: {
      memberRole: (u, w) => Promise.resolve(w === WS ? ({ "u-owner": "owner", "u-member": "member" } as Record<string, string>)[u] ?? null : u === "u-other" ? "owner" : null),
      secret: (w, p) => { secretAsks.push(p); return Promise.resolve(p === "apify" && w === WS && o.apifyConnected !== false ? "ws-apify-key" : null); },
    },
    loadLeads: (ws: string, sel: VerifySelection) => {
      const mine = rows.filter((r) => r.workspaceId === ws);
      const pick = sel.kind === "lead_ids" ? mine.filter((r) => sel.ids.includes(r.leadId)) : sel.kind === "account_ids" ? mine.filter((r) => sel.ids.includes(r.accountId))
        : sel.kind === "plan" ? mine.filter((r) => r.planId === sel.planId) : mine.filter((r) => r.status === "new").slice(0, sel.limit);
      return Promise.resolve(structuredClone(pick));
    },
    loadDiscovery: (ws, id) => Promise.resolve(ws === WS && id === PLAN ? { instruction: QUERY, createdAt: "2026-12-03T10:00:00Z" } : null),
    interpret: () => Promise.resolve({ mission: mission(), replay: { proposal: { q: QUERY }, brain: { status: "present", fields: [], context: null, fingerprint: "fp-1" } } }),
    recompile: () => Promise.resolve({ mission: mission() }),
    brainFingerprint: () => Promise.resolve(o.fingerprint ? o.fingerprint() : "fp-1"),
    signer: SIGNER,
    apifyFor: (key, scope) => { assertEquals(key, "ws-apify-key", "the WORKSPACE's own key"); return ledgeredInvoker(ap.invoke, ledger, scope); },
    groundFor: (q) => modelGrounder(fakeModel(modelCalls) as never, q),
    evidenceCache: cache,
    writeVerification: (ws, leads, outcomes) => persistVerification(store, ws, leads, outcomes, NOW),
    now: NOW,
  };
  return { d, rows, ap, ledger, cache, modelCalls, secretAsks, writes };
}

export const planReq = (sel: Record<string, unknown>, extra: Record<string, unknown> = {}) => parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: sel, ...extra })!;
export const runReq = (plan: { body: Record<string, unknown> }, ws = WS) => parseVerifyRequest({ action: "verify_run", workspace_id: ws, approval: { plan_hash: plan.body.plan_hash, approval_token: plan.body.approval_token } })!;
/** A company in a verify_plan body (verifyService.ts maps each LeadPlan to this). */
export type PlanCompany = Pick<LeadPlan, "record" | "website" | "reused" | "blockers" | "gaps"> & { lead_id: string; account_id: string; name: string | null; domain: string | null };
/** A company in a verify_run body (verifyService.ts maps each LeadOutcome to this). */
export type RunCompany = { lead_id: string; account_id: string; name: string | null; domain: string | null; verdict: Verdict } &
  Pick<CompanyVerification, "facts" | "remaining_gaps" | "steps"> & { checks: { criterion_id: string; dimension: string; result: string; reason: string }[] };
/** The fields of verify_plan / verify_run / refusal bodies these tests read. A test asserts the
 *  status first, so a field that one kind of reply does not carry is never read from it. */
export type VerifyBody = {
  status: string; code: string; blocked_reason: string; plan_hash: string; approval_token: string | null;
  verification: { discovery: { plan_id: string; request: string; created_at: string }; companies: PlanCompany[]; estimate: VerifyEstimate; caps: { apifyUsd: number; modelUsd: number } };
  counts: { qualified: number; pending: number; rejected: number };
  results: { qualified: RunCompany[]; pending: RunCompany[]; rejected: RunCompany[] };
  spend: {
    estimated: { apifyUsd: number; modelUsd: number; modelCalls: number }; reserved: { apifyUsd: number };
    actual: { apifyUsd: number | null; modelUsd: null }; leadoceanRecords: number; firecrawlCalls: number;
  };
  persistence: VerificationWriteResult;
};
export type Res = { status: number; body: VerifyBody };

