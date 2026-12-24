// Priority 2 · BROAD DISCOVERY → VERIFICATION → QUALIFICATION → ASSESSMENT, offline and $0.
//
// One chain through REAL code at every step; only the providers are fakes at their boundary:
//   discover   strategy_plan / strategy_run on the broad world (fake Apify company search + records),
//              the run recorded as ONE Workbench plan (recordRunPlan), its leads saved with plan_id;
//   load       the saved rows → VerifyLead through the hosted mapper (verifyLeadRows.ts);
//   verify     verify_plan {plan_id, batch} / verify_run: the real service, record normaliser,
//              identity gate, website grounding (fake pages + a synthetic grounder), shared engine,
//              signer, ledger and persistence (persistRows.persistVerification);
//   assess     discoveryBridge → companyAssessment → opportunityScore on the verified rows.
//
// ⚠ SYNTHETIC: every company, record, page and grounded reading is invented (.example domains,
// syn- slugs). Nothing here is evidence about any real company or the accuracy of live providers.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleVerifyRequest, parseVerifyRequest, type VerifyDeps } from "../../../supabase/functions/_shared/leadPipeline/verifyService.ts";
import { persistVerification, type VerificationStore } from "../../../supabase/functions/_shared/leadPipeline/persistRows.ts";
import { memoryEvidenceCache } from "../../../supabase/functions/_shared/leadPipeline/evidenceCache.ts";
import { ledgeredInvoker } from "../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts";
import { modelGrounder } from "../../../supabase/functions/_shared/leadPipeline/businessModelCheck.ts";
import { planSigner } from "../../../supabase/functions/_shared/leadPipeline/planToken.ts";
import { memoryLedger } from "../../../supabase/functions/_shared/discoveryProviders/budget.ts";
import type { ActorInvoker } from "../../../supabase/functions/_shared/discoveryProviders/adapters/apify.ts";
import type { PipelineRow } from "../../../supabase/functions/_shared/leadPipeline/projection.ts";
import type { VerifyLead } from "../../../supabase/functions/_shared/leadPipeline/verifyExisting.ts";
import { verifyLeadFromRows } from "../../../supabase/functions/_shared/leadPipeline/verifyLeadRows.ts";
import type { CompanyRecord } from "../../fixtures/discovery-synthetic/apifyCompanies.ts";
import type { SyntheticCompany } from "../../fixtures/discovery-synthetic/broadDiscovery.ts";
import { BROAD_QUERY, broadPlan, broadRun, broadWorld, WS } from "./broadWorld.ts";
import { NOW, PROFILE } from "./discoveryWorld.ts";
import { assessmentInputFromDiscovery, criteriaFromContract, type ContractRequirementIn, type SavedDiscoveryRow } from "../../../supabase/functions/_shared/commercial/discoveryBridge.ts";
import { resolveStrengths } from "../../../supabase/functions/_shared/commercial/criteriaStrength.ts";
import { assessCompany } from "../../../supabase/functions/_shared/commercial/companyAssessment.ts";
import { opportunityScore } from "../../../supabase/functions/_shared/commercial/opportunityScore.ts";

export const DISCOVERY_PLAN_ID = "7d1c0a52-5b0e-4c3a-9d55-2f6b1e0c9a11";
export const SIGNER = await planSigner("offline-test-secret-0123456789abcdef");

/** What a company's OWN website says, and how the synthetic grounder reads it. */
export interface Site { text: string; value: "b2b_service" | "b2b_software" | "consumer" | "unknown" }

/** The default page per kind: the company describes itself as its kind truly is. */
export function defaultSite(c: SyntheticCompany): Site {
  switch (c.kind) {
    case "excluded_retail": return { text: `${c.name} sells home goods to shoppers in our stores and online. Free delivery for families.`, value: "consumer" };
    case "excluded_staffing": return { text: `${c.name} places temporary and permanent staff with employers across the region.`, value: "b2b_service" };
    case "excluded_crypto": return { text: `${c.name} is a cryptocurrency exchange for traders and institutions.`, value: "b2b_service" };
    case "wrong_industry": return { text: `${c.name} builds scheduling software for clinics.`, value: "b2b_software" };
    default: return { text: `${c.name} manufactures industrial components for OEM customers and industrial distributors.`, value: "b2b_service" };
  }
}

export interface ChainOptions {
  universe: SyntheticCompany[];
  /** Per slug: what its website REALLY says (adversarial cases: the label lies, the site tells). */
  sites?: Record<string, Site | null>;
  /** Per slug: fields replacing its company record at VERIFICATION time. */
  records?: Record<string, Partial<CompanyRecord>>;
}

type Row = VerifyLead & { workspaceId: string };

export async function discoverAndStore(o: ChainOptions) {
  const w = broadWorld({ universe: o.universe });
  const recorded: { query: string; planHash: string }[] = [];
  // The Workbench link the hosted handler records (task_plans): its id is what the saved leads carry.
  (w.d as unknown as { recordRunPlan: unknown }).recordRunPlan = (p: { query: string; planHash: string }) => { recorded.push(p); return Promise.resolve(DISCOVERY_PLAN_ID); };
  // Discovery cannot prove industry (a search label is plausible), so the user approves a
  // REVIEW-ONLY discovery: companies are saved for verification, none counted as qualified.
  const p = await broadPlan(w, { allow_review_only: true });
  if (p.status !== 200 || !p.body.plan) throw new Error(`broad plan: ${p.status} ${JSON.stringify(p.body).slice(0, 300)}`);
  const run = await broadRun(w, { plan: p.body.plan, token: p.body.approval_token }, { allow_review_only: true });
  if (run.status !== 200) throw new Error(`broad run: ${run.status} ${JSON.stringify(run.body).slice(0, 300)}`);
  // As the database stores them: lead_candidates + accounts rows, then read back by the hosted mapper.
  const written = w.written as PipelineRow[];
  const rows: Row[] = written.map((r, i) => {
    const n = String(i + 1).padStart(12, "0");
    const lead = { id: `00000000-0000-4000-8000-${n}`, account_id: `10000000-0000-4000-8000-${n}`, contact_id: null, status: r.lead_candidate.status,
      plan_id: r.lead_candidate.plan_id ?? null, lead_type: r.lead_candidate.lead_type, raw: structuredClone((r.lead_candidate as { raw?: Record<string, unknown> }).raw ?? {}),
      created_at: new Date(Date.UTC(2026, 11, 23, 10, 0, i)).toISOString() };
    const a = r.account as Record<string, unknown>;
    const acc = { id: lead.account_id, name: String(a.name), domain: (a.domain as string | null) ?? null, linkedin_url: (a.linkedin_url as string | null) ?? null,
      industry: (a.industry as string | null) ?? null, employee_count: a.employee_count ?? null, location: (a.location as string | null) ?? null,
      raw: structuredClone((a.raw as Record<string, unknown> | undefined) ?? {}) };
    const v = verifyLeadFromRows(lead, acc);
    if (!v) throw new Error("a saved lead without its account");
    return { ...v, workspaceId: WS };
  });
  const requirements = ((p.body as { interpretation?: { missionContract?: { contract?: { requirements?: ContractRequirementIn[] } } } })
    .interpretation?.missionContract?.contract?.requirements) ?? [];
  return { w, run, rows, recorded, written, requirements };
}

export function verifyDeps(o: ChainOptions, w: ReturnType<typeof broadWorld>, rows: Row[]) {
  const bySlug = new Map(o.universe.filter((c) => c.record).map((c) => [c.slug.toLowerCase(), c]));
  const byHost = new Map<string, SyntheticCompany>();
  for (const c of o.universe) { const site = (c.record as { website?: string } | null)?.website; if (site) byHost.set(new URL(site).host, c); }
  const siteOf = (c: SyntheticCompany): Site | null => (o.sites && c.slug in o.sites) ? o.sites[c.slug] : defaultSite(c);
  const calls: { actor: string; urls: string[] }[] = [];
  const invoke: ActorInvoker = (actor, input) => {
    if (actor === "apify_linkedin_company_details") {
      const urls = input.companies as string[];
      calls.push({ actor, urls });
      const items = urls.map((u) => bySlug.get(u.replace(/\/+$/, "").split("/").pop()!.toLowerCase()))
        .filter((c): c is SyntheticCompany => !!c).map((c) => ({ ...c.record!, ...(o.records?.[c.slug] ?? {}) }));
      return Promise.resolve({ items, runId: `run-rec-${calls.length}` });
    }
    if (actor === "apify_website_content") {
      const urls = (input.startUrls as { url: string }[]).map((x) => x.url);
      calls.push({ actor, urls });
      return Promise.resolve({ runId: `run-pages-${calls.length}`, items: urls.map((u) => {
        const c = byHost.get(new URL(u).host); const s = c ? siteOf(c) : null;
        return new URL(u).pathname === "/" && s ? { url: u, text: s.text, crawl: { loadedUrl: u, httpStatusCode: 200 } } : { url: u, text: "", crawl: { loadedUrl: u, httpStatusCode: 404 } };
      }) });
    }
    throw new Error(`unexpected actor ${actor}`);
  };
  const grounded: string[] = [];
  // A SYNTHETIC grounder: quotes the page's first sentence and returns the page's declared reading.
  const model = (req: { messages: { content: string }[] }) => {
    const p = JSON.parse(req.messages[0].content);
    const page = (p.evidence as { evidence_id: string; evidence_type: string; source_text: string | null }[]).find((x) => x.evidence_type === "web_page" && x.source_text);
    const c = page ? [...byHost.values()].find((x) => siteOf(x)?.text === page.source_text) : undefined;
    const s = c ? siteOf(c) : null;
    grounded.push(c?.slug ?? "?");
    const value = s?.value ?? "unknown";
    const excerpt = page?.source_text?.split(". ")[0] ?? "";
    const claims = value === "unknown" || !page ? [] : [{ claim: "business model", claim_type: "business_model", evidence_ids: [page.evidence_id], evidence_excerpts: [{ evidence_id: page.evidence_id, excerpt }] }];
    return Promise.resolve({ ok: true, json: { business_model: { value, confidence: value === "unknown" ? 0.2 : 0.9, claims }, company_fit: "pass", agentory_use_case: "plausible",
      mission_signal_assessment: { strongest_signal: null, signal_strength: "none", evidence_ids: [], reason: "" }, supporting_claims: [], conflicting_evidence_ids: [],
      missing_evidence: [], unknown_fields: [], confidence: 0.9, reason: "synthetic" } });
  };
  const ledger = memoryLedger();
  const cache = memoryEvidenceCache();
  const store: VerificationStore = {
    updateLead: (ws, id, patch) => {
      const r = rows.find((x) => x.workspaceId === ws && x.leadId === id);
      if (!r) return Promise.reject(new Error("row not found in this workspace"));
      if (patch.raw) r.leadRaw = patch.raw as Record<string, unknown>;
      if (patch.status) r.status = String(patch.status);
      return Promise.resolve();
    },
    updateAccount: (ws, id, patch) => {
      const r = rows.find((x) => x.workspaceId === ws && x.accountId === id);
      if (!r) return Promise.reject(new Error("row not found in this workspace"));
      if (patch.raw) r.accountRaw = patch.raw as Record<string, unknown>;
      if (typeof patch.industry === "string") r.providerIndustry = patch.industry;
      return Promise.resolve();
    },
  };
  const sd = w.d as unknown as Pick<VerifyDeps, "interpret" | "recompile" | "brainFingerprint">;
  const d: VerifyDeps = {
    userId: "u-owner", flags: { enabled: true, workspaces: new Set([WS]), signals: false, phones: false, verify: true },
    store: {
      memberRole: (u, ws) => Promise.resolve(ws === WS && u === "u-owner" ? "owner" : null),
      secret: (ws, p) => Promise.resolve(p === "apify" && ws === WS ? "ws-apify-key" : null),
    },
    loadLeads: (ws, sel) => {
      const mine = rows.filter((r) => r.workspaceId === ws && r.leadType === "lead_pipeline");
      const pick = sel.kind === "lead_ids" ? mine.filter((r) => sel.ids.includes(r.leadId)) : sel.kind === "account_ids" ? mine.filter((r) => sel.ids.includes(r.accountId))
        : sel.kind === "plan" ? mine.filter((r) => r.planId === sel.planId) : mine.slice(0, sel.limit);
      return Promise.resolve(structuredClone(pick));
    },
    // task_plans.user_instruction of the run's Workbench plan: the discovery's own request.
    loadDiscovery: (ws, id) => Promise.resolve(ws === WS && id === DISCOVERY_PLAN_ID ? { instruction: BROAD_QUERY, createdAt: "2026-12-23T10:00:00Z" } : null),
    // The SAME interpretation the discovery made (contract mode: recorded reading, no paid call).
    interpret: (q, ws, n) => sd.interpret(q, ws, n),
    recompile: (q, n, replay) => sd.recompile(q, n, replay),
    brainFingerprint: sd.brainFingerprint,
    signer: SIGNER,
    apifyFor: (key, scope) => { assertEquals(key, "ws-apify-key", "the WORKSPACE's own key"); return ledgeredInvoker(invoke, ledger, scope); },
    groundFor: (q) => modelGrounder(model as never, q),
    evidenceCache: cache,
    writeVerification: (ws, leads, outcomes) => persistVerification(store, ws, leads, outcomes, NOW),
    now: NOW,
  };
  return { d, calls, grounded, ledger };
}

export const planReq = (sel: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  parseVerifyRequest({ action: "verify_plan", workspace_id: WS, selection: sel, max_apify_usd: 1, max_model_usd: 0.5, ...extra })!;
export const runReq = (plan: { body: Record<string, unknown> }) =>
  parseVerifyRequest({ action: "verify_run", workspace_id: WS, approval: { plan_hash: plan.body.plan_hash, approval_token: plan.body.approval_token } })!;
export { handleVerifyRequest };

/** A verified lead as D2 reads it (the saved row's shape: account + lead_candidate). */
export function savedRow(r: VerifyLead): SavedDiscoveryRow {
  return { account: { workspace_id: WS, name: r.name ?? "", domain: r.domain, linkedin_url: r.linkedinUrl, industry: r.providerIndustry, raw: r.accountRaw },
    lead_candidate: { workspace_id: WS, status: r.status, raw: r.leadRaw } };
}
/** ASSESS: the bridge → the four-question assessment → the opportunity score. */
export function assess(r: VerifyLead, requirements: readonly ContractRequirementIn[]) {
  const criteria = resolveStrengths(criteriaFromContract(requirements), PROFILE);
  const b = assessmentInputFromDiscovery({ row: savedRow(r), signal: null, account_id: r.accountId, criteria, buyer_personas: ["Head of Operations"], now: NOW() });
  const a = assessCompany(b.input);
  return { a, b, score: opportunityScore(a, { now: NOW(), synthetic: b.synthetic }) };
}
