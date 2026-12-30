// generate-company-brain-draft — Company Brain Onboarding v3 (server-only).
//
// Actions: research_founder | research_company | draft | save_draft | activate
//
// Every provider call is server-side, capped, and runs ONLY on an explicit user
// action. Founder enrichment additionally requires recorded consent. Nothing is
// auto-sent, no Scout Radar is triggered, and a Brain is only marked complete
// when it meets the minimum requirements.
//
// JWT-validated + workspace-membership enforced. The service_role client never
// leaves this function.

import { FIRST_RESEARCH_ENV, FIRST_RESEARCH_KEY, firstResearchOffer, grantFirstResearch, type FirstResearchDeps } from "../_shared/companyBrainResearch/firstResearchCredits.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { generateJson, logProviderCall } from "../_shared/aiProvider.ts";
import { enrichFounderFromLinkedIn } from "../_shared/companyBrainResearch/founderLinkedIn.ts";
import { enrichCompanyFromWebsite, MAX_PAGES } from "../_shared/companyBrainResearch/companyWebsite.ts";
import {
  resolveLocalProviderMode, mockResearchDeps, LOCAL_PROVIDER_MODE_ENV,
  type LocalProviderMode,
} from "../_shared/companyBrainResearch/localProviderMode.ts";
import {
  AUTHORIZED_PAGES, canonicalResearchUrl, PAGE_CONCURRENCY, parseResearchAuthorization, parseResearchSources, runAuthorizedSource,
  type ProviderReceiptNote, type ResearchRunRow, type ResearchRunStore, type ResearchSource,
} from "../_shared/companyBrainResearch/authorizedResearch.ts";
import { readCompanyActor } from "../_shared/companyBrainResearch/apifyCompanyRead.ts";
import { reconcileResearch, type Reconciliation } from "../_shared/companyBrainResearch/companyBrainReconcile.ts";
import { resolveFieldSources, withFieldSources, withoutClientFieldSources } from "../_shared/companyBrainFieldSources.ts";
import { apifyHttpTransport } from "../_shared/leadPipeline/apifyRuns.ts";
import { resolveCreditEnforcement, type CreditDb } from "../_shared/creditAuthorization.ts";
import { planBrainUpdate } from "../_shared/companyBrainUpdate.ts";
import { enrichCompanyFromLinkedIn } from "../_shared/companyBrainResearch/companyLinkedIn.ts";
import { generateBrainDraft, type DraftInput } from "../_shared/companyBrainResearch/generateBrainDraft.ts";
import type { CompanyLinkedInResearch, CompanyWebsiteResearch, FirecrawlPage, ResearchDeps, ResearchSourceType, ResearchProvider } from "../_shared/companyBrainResearch/types.ts";
import { brainPermissionForAction, canBrain, normalizeWorkspaceRole } from "../_shared/brainRole.ts";
import { authorizedBrainWrite, brainWriteRefusal, sessionIdFromBearer } from "../_shared/brainWriter.ts";
import { parseProvenanceClaim, provenanceForOrigin, resolveUpdateProvenance } from "../_shared/companyBrainProvenance.ts";
import type { BrainProvenance } from "../_shared/brainWriter.ts";
import type { StoredResearchRun } from "../_shared/companyBrainCompletion.ts";
import { clientBrainRefusal, clientBrainsEnabled, listClientsForActor, resolveBrainScope } from "../_shared/clientBrain.ts";
import { handleClientBrainAction } from "../_shared/clientBrainSave.ts";
import { applyBrainSave, type CompanyBrainV2Patch } from "../_shared/companyBrainV2Save.ts";
import { parseSetupProgress, withSetupProgress, withoutSetupProgress } from "../_shared/onboardingProgress.ts";
import { resolveCanonicalSellerIdentity } from "../_shared/workbench/sellerIdentity.ts";
import {
  classifyWebsiteSourceRole,
  stripNonSellerIdentityFields,
  SELLER_IDENTITY_FIELD_PATHS,
} from "../_shared/companyBrainSourceRole.ts";
import { computeBrainRefreshDiff } from "../_shared/companyBrainRefreshDiff.ts";
import { resolveOriginAwareSave } from "../_shared/companyBrainOriginSave.ts";
import { buildActivationSuggestions } from "../_shared/companyBrainResearch/activationSuggestions.ts";
import { normalizeCompanyBrain } from "../_shared/normalizeCompanyBrain.ts";
import { computeCompanyBrainCompleteness } from "../_shared/companyBrainCompleteness.ts";
import { ModelCallCollector, createLedgerWriter } from "../_shared/executionLedger.ts";
import {
  resolveRunBudget, authorizeModelSpend, resolveSpendEnforcement, resolveCeiling, spendRefusalMessage,
  describeSpend, MODEL_SPEND_REFUSED, type SpendDb,
} from "../_shared/modelSpendCeiling.ts";
import { withBuildStamp } from "../_shared/buildStamp.ts";
import { documentCredits } from "../_shared/firecrawlCostModel.ts";
import { allowedScrapeUrl } from "../_shared/firecrawlRequestGuard.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

type AnyObj = Record<string, unknown>;

/** Configurable Apify actor id — actors change; env always wins over the fallback. */
function actorId(envName: string, fallback: string): string {
  const v = Deno.env.get(envName);
  return v && v.trim() ? v.trim() : fallback;
}

const FIRECRAWL_V2 = "https://api.firecrawl.dev/v2";
/** One slow page must not hold the whole read open. */
const PAGE_TIMEOUT_MS = 25_000;

function buildDeps(): {
  deps: ResearchDeps;
  /** `deps` for one company profile, capped at the provider and reporting its run id. */
  companyDeps: (note?: (n: ProviderReceiptNote) => void) => ResearchDeps;
  apifyReady: boolean; firecrawlReady: boolean; llmReady: boolean;
  providerMode: LocalProviderMode;
} {
  const apifyToken = Deno.env.get("APIFY_API_TOKEN");
  const firecrawlKey = Deno.env.get("FIRECRAWL_API_KEY");
  // The vendors `aiProvider` can actually reach. `LOVABLE_API_KEY` used to
  // count here; the gateway is retired, so counting it would report the draft
  // as available and then refuse with `no_provider_for_task`.
  const llmReady = !!Deno.env.get("ANTHROPIC_API_KEY") || !!Deno.env.get("OPENAI_API_KEY");

  const deps: ResearchDeps = { actorId };

  // ── LOCAL FIXTURES, WHEN AND ONLY WHEN THIS IS A LOCAL STACK ──────────────
  // `mock` fills the same three provider functions from fixtures, so every
  // normalizer and every write below this line runs exactly as it does live.
  // `live` changes nothing here: it means "use the real keys", and if they are
  // absent the actions refuse as they always did — a silent downgrade to
  // fixtures would put invented facts in somebody's Company Brain.
  const { mode: providerMode, ignored_reason } = resolveLocalProviderMode((k) => Deno.env.get(k));
  if (ignored_reason) console.warn(`[company-brain] ${ignored_reason}`);
  if (providerMode === "mock") {
    console.log(`[company-brain] ${LOCAL_PROVIDER_MODE_ENV}=mock — fixtures, no provider call, $0`);
    // `llmReady: true` as well — the draft is the step that turns research into
    // a Brain, and a local flow that stops one step short of the write proves
    // nothing about the write.
    const mock = mockResearchDeps(deps);
    return {
      deps: mock, companyDeps: () => mock, apifyReady: true, firecrawlReady: true,
      llmReady: true, providerMode,
    };
  }

  if (apifyToken) {
    deps.runApifyActor = async (actor, input) => {
      const url = `https://api.apify.com/v2/acts/${encodeURIComponent(actor)}/run-sync-get-dataset-items?token=${apifyToken}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) throw new Error(`apify_${res.status}`);
      const items = await res.json();
      return Array.isArray(items) ? items : [];
    };
  }

  if (firecrawlKey) {
    deps.firecrawlScrape = async (url): Promise<FirecrawlPage | null> => {
      if (!allowedScrapeUrl(url)) return null;
      const res = await fetch(`${FIRECRAWL_V2}/scrape`, {
        method: "POST", signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
        headers: { Authorization: `Bearer ${firecrawlKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: true }),
      });
      if (!res.ok) return null;
      const j = await res.json();
      const d = (j?.data ?? {}) as AnyObj;
      const meta = (d.metadata ?? {}) as AnyObj;
      const cost = documentCredits(meta, 1);
      if (cost.provider) console.warn("[company-brain] page served by a paid provider", { provider: cost.provider, credits: cost.credits });
      return {
        url,
        title: (meta.title as string) ?? null,
        description: (meta.description as string) ?? null,
        markdown: (d.markdown as string) ?? null,
      };
    };
    deps.firecrawlMap = async (url): Promise<string[]> => {
      if (!allowedScrapeUrl(url)) return [];
      const res = await fetch(`${FIRECRAWL_V2}/map`, {
        method: "POST", signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
        headers: { Authorization: `Bearer ${firecrawlKey}`, "Content-Type": "application/json" },
        // Hard cap: onboarding never maps a whole site.
        body: JSON.stringify({ url, limit: 60 }),
      });
      if (!res.ok) return [];
      const j = await res.json();
      const links = (j?.links ?? j?.data ?? []) as unknown[];
      return links.map((l) => (typeof l === "string" ? l : String((l as AnyObj)?.url ?? ""))).filter(Boolean);
    };
  }

  const companyDeps = (note?: (n: ProviderReceiptNote) => void): ResearchDeps => !apifyToken ? deps : {
    ...deps,
    runApifyActor: (actor, input) => readCompanyActor({
      transport: apifyHttpTransport({ token: apifyToken, fetch }), actor, input: input as Record<string, unknown>, note,
    }),
  };

  return { deps, companyDeps, apifyReady: !!apifyToken, firecrawlReady: !!firecrawlKey, llmReady, providerMode };
}

Deno.serve(withBuildStamp(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
  const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: uerr } = await userClient.auth.getUser(authHeader.replace("Bearer ", ""));
  if (uerr || !userData?.user?.id) return json({ error: "Unauthorized" }, 401);
  const userId = userData.user.id;

  let body: AnyObj;
  try { body = await req.json(); } catch { return json({ error: "invalid_json_body" }, 400); }

  const action = String(body.action ?? "");
  const workspace_id = String(body.workspace_id ?? "");
  if (!workspace_id) return json({ error: "missing_workspace_id" }, 400);

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  // Workspace membership, then the caller's ROLE (roadmap Phase 3a) — both
  // before any model call or write. A viewer reads; it never researches,
  // drafts, saves or activates.
  const { data: member } = await admin
    .from("workspace_members").select("workspace_id, role")
    .eq("workspace_id", workspace_id).eq("user_id", userId).maybeSingle();
  if (!member) return json({ error: "forbidden" }, 403);
  const role = normalizeWorkspaceRole((member as { role?: unknown }).role);
  const required = brainPermissionForAction(action);
  if (!canBrain(role, required)) return json({ error: "brain_role_forbidden", role, required }, 403);
  // Every Brain write re-checks this caller's live session, membership and role
  // in the write's own transaction (_shared/brainWriter.ts, AUTH-06).
  const sessionId = sessionIdFromBearer(authHeader);

  // Phase 3c (held): which Brain this request is for — only what it asked for
  // explicitly. No client → the agency Brain, exactly as before. A client
  // request is never answered from the agency Brain: while client Brains are
  // switched off it is refused, before any model, provider or Brain access.
  const brainScope = resolveBrainScope(body);
  if (!brainScope.ok) { const r = clientBrainRefusal(brainScope.outcome); return json(r.body, r.status); }
  if (brainScope.scope.kind === "client") {
    if (!clientBrainsEnabled((k) => Deno.env.get(k))) return json({ error: "client_brains_disabled" }, 409);
    try {
      const r = await handleClientBrainAction({
        admin, action, body, workspaceId: workspace_id, clientId: brainScope.scope.clientId, actorId: userId, sessionId,
      });
      return json(r.body, r.status);
    } catch (e) {
      console.error("generate-company-brain-draft client scope error", e);
      return json({ error: "internal_error" }, 500);
    }
  }

  // The client switcher's list (read; the role gate above already ran).
  if (action === "list_clients") {
    if (!clientBrainsEnabled((k) => Deno.env.get(k))) return json({ error: "client_brains_disabled" }, 409);
    try {
      return json({ ok: true, clients: await listClientsForActor(admin, { workspaceId: workspace_id, actorId: userId, sessionId }) });
    } catch (e) {
      console.error("generate-company-brain-draft list_clients error", e);
      return json({ error: "internal_error" }, 500);
    }
  }

  const { deps, companyDeps, apifyReady, firecrawlReady, llmReady, providerMode } = buildDeps();

  async function loadProfile(): Promise<AnyObj> {
    const { data } = await admin.from("company_brain").select("profile").eq("workspace_id", workspace_id).maybeSingle();
    return (data?.profile as AnyObj) ?? {};
  }

  /** Best-effort audit trail. Never blocks onboarding if the table is absent. */
  async function recordRun(run: {
    id?: string;
    source_type: ResearchSourceType; provider: ResearchProvider; source_url?: string;
    status: "completed" | "failed"; input?: unknown; output?: unknown; evidence?: unknown; error_message?: string;
  }): Promise<boolean> {
    try {
      const { error } = await admin.from("company_brain_research_runs").insert({
        ...(run.id ? { id: run.id } : {}),
        workspace_id, user_id: userId,
        source_type: run.source_type, provider: run.provider,
        source_url: run.source_url ?? null, status: run.status,
        // PROVENANCE SURVIVES THE WRITE. `provider` is a fixed enum the schema
        // constrains, so the mode rides in `input` — where a later reader can
        // still tell a fixture-built Brain from a provider-built one.
        input: { ...(run.input as AnyObj ?? {}), provider_mode: providerMode },
        output: run.output ?? {}, evidence: run.evidence ?? {},
        error_message: run.error_message ?? null,
      });
      if (error) console.warn("research run not recorded", { code: (error as { code?: string }).code });
      return !error;
    } catch (e) {
      console.warn("research run not recorded (table may not exist yet)", e);
      return false;
    }
  }

  const RUN_COLUMNS = "id, source_type, status, source_url, input, output, error_message, created_at";
  const sourceType = (s: ResearchSource): ResearchSourceType => s === "website" ? "company_website" : "company_linkedin";

  /** This workspace's stored runs. Unlike `recordRun`, a failed claim stops the read: unrecorded research is not paid for. */
  const runStore: ResearchRunStore = {
    async claim(run) {
      const { error } = await admin.from("company_brain_research_runs").insert({
        id: run.id, workspace_id, user_id: userId, source_type: sourceType(run.source),
        provider: run.source === "website" ? "firecrawl" : "apify", source_url: run.url, status: "pending", input: run.input,
      });
      if (!error) return true;
      if ((error as { code?: string }).code === "23505") return false;
      throw new Error("research run not recorded");
    },
    async get(id) {
      const { data } = await admin.from("company_brain_research_runs").select(RUN_COLUMNS)
        .eq("workspace_id", workspace_id).eq("id", id).maybeSingle();
      return (data as ResearchRunRow | null) ?? null;
    },
    async latestCompleted(source, url, sinceIso, mode) {
      const { data } = await admin.from("company_brain_research_runs").select(RUN_COLUMNS)
        .eq("workspace_id", workspace_id).eq("source_type", sourceType(source)).eq("source_url", url)
        .eq("status", "completed").gte("created_at", sinceIso)
        // Only reads made under these rules carry an authorization; older ones have other shapes.
        .not("input->authorization", "is", null).eq("input->>provider_mode", mode)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      return (data as ResearchRunRow | null) ?? null;
    },
    async finish(id, r) {
      const { error } = await admin.from("company_brain_research_runs").update({
        status: r.status, output: r.output, evidence: r.evidence, input: r.input, error_message: r.error,
      }).eq("workspace_id", workspace_id).eq("id", id);
      if (error) console.error("[company-brain] research result not stored", { id, code: (error as { code?: string }).code });
    },
  };

  type LoadedRuns = {
    website: { run_id: string; research: CompanyWebsiteResearch } | null;
    linkedin: { run_id: string; research: CompanyLinkedInResearch } | null;
    draft: { run_id: string; output: AnyObj; typed: AnyObj } | null;
    confirmed_same: boolean;
  };
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  /**
   * The runs a request names, read from this workspace's own records. A run that
   * is missing, unfinished, of another kind or another workspace's is refused:
   * the browser may choose among stored reads, never supply one.
   */
  async function loadRuns(v: unknown): Promise<{ ok: true; runs: LoadedRuns } | { ok: false }> {
    const o = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as AnyObj;
    const runs: LoadedRuns = { website: null, linkedin: null, draft: null, confirmed_same: o.same_company === true };
    for (const [key, type] of [["website", "company_website"], ["linkedin", "company_linkedin"], ["draft", "ai_draft"]] as const) {
      const id = o[key];
      if (id === undefined || id === null || id === "") continue;
      const row = typeof id === "string" && UUID.test(id) ? await runStore.get(id) : null;
      if (!row || row.source_type !== type || row.status !== "completed" || !row.output) return { ok: false };
      if (key === "draft") runs.draft = { run_id: row.id, output: row.output, typed: (row.input?.typed ?? {}) as AnyObj };
      else (runs as AnyObj)[key] = { run_id: row.id, research: row.output };
    }
    return { ok: true, runs };
  }

  const firstResearch = { person: userData.user, role, workspaceId: workspace_id };
  const firstResearchDeps: FirstResearchDeps = {
    // Fixture reads cost nothing, so there is nothing to fund.
    enabled: (Deno.env.get(FIRST_RESEARCH_ENV) ?? "").trim().toLowerCase() === "true" && providerMode !== "mock",
    now: () => Date.now(),
    async hasLedger(ws) {
      const { count, error } = await admin.from("credit_transactions").select("id", { count: "exact", head: true }).eq("workspace_id", ws);
      if (error || count === null) throw new Error("ledger not readable");
      return count > 0;
    },
    async onboarded(ws) {
      const { data, error } = await admin.from("company_brain").select("onboarding_completed").eq("workspace_id", ws).maybeSingle();
      if (error) throw new Error("brain not readable");
      return data?.onboarding_completed === true;
    },
    async grantedSince(iso) {
      const { count, error } = await admin.from("credit_transactions").select("id", { count: "exact", head: true }).eq("idempotency_key", FIRST_RESEARCH_KEY).gte("created_at", iso);
      if (error || count === null) throw new Error("ledger not readable");
      return count;
    },
    async mark(id, mark) {
      const { error } = await admin.auth.admin.updateUserById(id, { app_metadata: { first_research: mark } });
      if (error) throw new Error("account not marked");
    },
    async grant(ws, amount, key, reason) {
      const { data, error } = await admin.rpc("credits_grant", { p_workspace: ws, p_amount: amount, p_idempotency_key: key, p_reason: reason });
      if (error) throw new Error("grant refused");
      return (data as { ok?: boolean } | null)?.ok === true;
    },
  };

  try {
    // ---------------- Step 1: founder (consent + explicit click required) ----
    if (action === "research_founder") {
      const profileUrl = String(body.linkedin_url ?? "");
      const consent = body.consent === true;
      if (!consent) return json({ ok: false, skipped: true, reason: "consent_not_given" });
      if (!apifyReady) return json({ ok: false, skipped: true, reason: "apify_not_configured" });

      const r = await enrichFounderFromLinkedIn({ profileUrl, consent }, deps);
      await recordRun({
        source_type: "founder_linkedin", provider: "apify", source_url: profileUrl,
        status: r.ok ? "completed" : "failed",
        input: { linkedin_url: profileUrl, consent },
        output: r.research ?? {}, evidence: { source_url: profileUrl },
        error_message: r.ok ? undefined : (r.error ?? r.reason),
      });
      return json({
        ok: r.ok, research: r.research, skipped: r.skipped, reason: r.reason, error: r.error,
        provider_mode: providerMode,
      });
    }

    // ---------------- company research, authorized -------------------------
    //
    // The research-led flow: names its sources, carries the person's
    // authorization, reserves credits and reuses a recent read. One source's
    // failure never costs the other. The older form below is unchanged.
    if (action === "research_company" && body.sources !== undefined) {
      const sources = parseResearchSources(body.sources);
      if (!sources) return json({ error: "invalid_sources" }, 400);
      const authorization = parseResearchAuthorization(body.authorization);
      const urlOf = (source: ResearchSource) => String((source === "website" ? body.website_url : body.linkedin_url) ?? "");
      // Only once the reading is authorized and can happen: a refused request grants nothing.
      if (authorization && sources.some((x) => canonicalResearchUrl(x, urlOf(x)) && (x === "website" ? firecrawlReady : apifyReady))) {
        await grantFirstResearch(firstResearch, firstResearchDeps);
      }
      const results = await Promise.all(sources.map((source) => runAuthorizedSource({
        workspaceId: workspace_id, source, authorization,
        url: urlOf(source),
      }, {
        store: runStore, credits: admin as unknown as CreditDb, creditMode: resolveCreditEnforcement(), providerMode,
        readWebsite: firecrawlReady
          ? (websiteUrl) => enrichCompanyFromWebsite({ websiteUrl, maxPages: AUTHORIZED_PAGES, concurrency: PAGE_CONCURRENCY }, deps)
          : null,
        readLinkedIn: apifyReady ? (companyUrl, note) => enrichCompanyFromLinkedIn({ companyUrl }, companyDeps(note)) : null,
      })));
      return json({ ok: results.some((r) => r.status === "completed"), results, provider_mode: providerMode });
    }

    // Whether this person's first research is paid for. Reads only; grants nothing.
    if (action === "research_offer") {
      return json({ ok: true, included_credits: await firstResearchOffer(firstResearch, firstResearchDeps) });
    }

    // What the stored reads say, side by side. Reads only; free.
    if (action === "reconcile") {
      const loaded = await loadRuns(body.run_ids);
      if (!loaded.ok) return json({ ok: false, reason: "research_run_not_found" }, 404);
      return json({ ok: true, reconciliation: reconcileResearch(loaded.runs), draft: loaded.runs.draft?.output ?? null, provider_mode: providerMode });
    }

    // ---------------- Step 2: company (website required, LinkedIn optional) --
    if (action === "research_company") {
      const websiteUrl = String(body.website_url ?? "");
      const companyLinkedIn = String(body.linkedin_url ?? "");
      if (!firecrawlReady) return json({ ok: false, skipped: true, reason: "firecrawl_not_configured" });

      const web = await enrichCompanyFromWebsite({
        websiteUrl,
        nameHint: String(body.name ?? ""),
        descriptionHint: String(body.description ?? ""),
        maxPages: MAX_PAGES,
      }, deps);
      await recordRun({
        source_type: "company_website", provider: "firecrawl", source_url: websiteUrl,
        status: web.ok ? "completed" : "failed",
        input: { website_url: websiteUrl, max_pages: MAX_PAGES },
        output: web.research ?? {}, evidence: { source_pages: web.research?.source_pages ?? [] },
        error_message: web.ok ? undefined : (web.error ?? web.reason),
      });

      // Optional — never required, only when the user supplied a company URL.
      let li = null as Awaited<ReturnType<typeof enrichCompanyFromLinkedIn>> | null;
      if (companyLinkedIn && apifyReady) {
        li = await enrichCompanyFromLinkedIn({ companyUrl: companyLinkedIn }, companyDeps());
        await recordRun({
          source_type: "company_linkedin", provider: "apify", source_url: companyLinkedIn,
          status: li.ok ? "completed" : "failed",
          input: { linkedin_url: companyLinkedIn },
          output: li.research ?? {}, evidence: { linkedin_url: companyLinkedIn },
          error_message: li.ok ? undefined : (li.error ?? li.reason),
        });
      }

      return json({
        ok: web.ok,
        company_research: web.research,
        company_linkedin: li?.research ?? null,
        pages_fetched: web.pages_fetched,
        error: web.error, skipped: web.skipped, reason: web.reason,
        provider_mode: providerMode,
      });
    }

    // ---------------- Step 3: AI draft -------------------------------------
    if (action === "draft") {
      if (!llmReady) return json({ ok: false, skipped: true, reason: "llm_not_configured" });

      // With `run_ids`, the research comes from this workspace's stored runs and
      // nothing the browser sends is treated as a source.
      const named = body.run_ids === undefined ? null : await loadRuns(body.run_ids);
      if (named && !named.ok) return json({ ok: false, reason: "research_run_not_found" }, 404);
      const reconciliation: Reconciliation | null = named?.ok ? reconcileResearch(named.runs) : null;
      const settled = Object.fromEntries(
        Object.entries((body.settled && typeof body.settled === "object" && !Array.isArray(body.settled) ? body.settled : {}) as AnyObj)
          .filter(([k, v]) => /^[a-z_]{2,24}$/.test(k) && typeof v === "string" && v.trim())
          .slice(0, 12).map(([k, v]) => [k, (v as string).trim().slice(0, 300)]),
      );

      const draftInput: DraftInput = {
        founder_input: (body.founder_input ?? {}) as DraftInput["founder_input"],
        founder_research: (body.founder_research ?? null) as DraftInput["founder_research"],
        company_input: (body.company_input ?? {}) as DraftInput["company_input"],
        company_research: (body.company_research ?? null) as DraftInput["company_research"],
        company_linkedin: (body.company_linkedin ?? null) as DraftInput["company_linkedin"],
        existing_company_brain: await loadProfile(),
        ...(named?.ok ? {
          founder_research: null,
          company_research: named.runs.website?.research ?? null,
          // A page for another company never informs this one's draft.
          company_linkedin: reconciliation!.identity.status === "different" ? null : named.runs.linkedin?.research ?? null,
          settled, no_templates: true,
        } : {}),
      };

      // ── THE DRAFT'S MODEL CALL ENTERS THE LEDGER ─────────────────────────
      //
      // `logProviderCall` below is NOT accounting: it writes `activity_feed`,
      // which carries no tokens and no cost, while the workspace ceiling sums
      // `lead_model_calls`. This call is a 3000-token draft on every onboarding
      // and reported nothing.
      const modelCalls = new ModelCallCollector(resolveRunBudget());

      // ── LAYER 1: THE WORKSPACE USD CEILING ─────────────────────────────
      //
      // ONLY on `draft`. The other actions here spend nothing on models:
      // `research_founder` and `research_company` reach Apify and Firecrawl,
      // which are gated by the CREDIT system (`PAID_TOOLS`), and `save_draft`,
      // `activate` and `status` are pure writes and reads. Refusing those on a
      // model ceiling would block an onboarding step over spend it is not
      // causing, and would double-gate the two provider calls that already have
      // their own reservation.
      //
      // Checked before the draft call and before its ledger drain, so a refusal
      // costs nothing and records nothing.
      const spend = await authorizeModelSpend({
        db: admin as unknown as SpendDb,
        workspace_id,
        mode: resolveSpendEnforcement(),
        ...resolveCeiling(),
      });
      if (!spend.allowed || spend.reason !== "under_ceiling") {
        console.log("[generate-company-brain-draft][model-spend]", describeSpend(spend));
      }
      if (!spend.allowed) {
        return json({
          ok: false,
          error: MODEL_SPEND_REFUSED,
          reason: spend.reason,
          message: spendRefusalMessage(spend),
        }, 429);
      }

      // IN MOCK MODE THE FIXTURE DRAFTER STAYS. Overwriting it here is what
      // made `AGENTORY_LOCAL_PROVIDER_MODE=mock` still answer
      // "No AI provider configured" — the mock was installed in `buildDeps`
      // and then replaced, unconditionally, by the live one.
      if (providerMode !== "mock") deps.generateJson = async ({ system, user }) => {
        const ai = await generateJson({
          taskType: "helper",
          systemPrompt: system,
          messages: [{ role: "user", content: user }],
          temperature: 0.2,
          maxTokens: 3000,
          functionName: "generate-company-brain-draft",
          workspaceId: workspace_id,
          onModelCall: modelCalls.sink,
          budget: modelCalls,
        });
        await logProviderCall(admin, {
          workspace_id, function_name: "generate-company-brain-draft", task_type: "helper",
          provider: ai.provider, model: ai.model, success: ai.ok, latency_ms: ai.latencyMs, error_code: ai.errorCode,
        }).catch(() => {});
        return { ok: ai.ok, json: ai.json, error: ai.error };
      };

      const r = await generateBrainDraft(draftInput, deps);

      // Drained regardless of the draft's outcome: a failed or unparseable
      // generation has still been paid for.
      try {
        const rows = await modelCalls.drain(createLedgerWriter(admin as never), {
          workspace_id, task_id: null, plan_id: null,
          logical_call_key: `generate-company-brain-draft:${workspace_id}:${Date.now()}:model`,
        });
        if (rows > 0) console.log("[generate-company-brain-draft][model-ledger]", { workspace_id, rows });
      } catch (e) {
        console.warn("[generate-company-brain-draft][model-ledger] drain failed:", e);
      }

      // Source-role safety + refresh review state. A draft extracted from a
      // website that CONTRADICTS the workspace's existing canonical seller
      // identity (the production competitor-URL case) must not carry seller
      // identity/positioning fields into the profile. We strip those fields from
      // the returned draft and hand back a per-field diff so the UI can present a
      // review instead of a silent overwrite. Purely additive — nothing is
      // persisted here.
      let source_role: string | undefined;
      let stripped_seller_fields: string[] | undefined;
      let refresh_diff: unknown | undefined;
      let safeDraft: unknown = r.draft;
      if (r.ok && r.draft) {
        const existingProfile = draftInput.existing_company_brain ?? {};
        const canonicalIdentity = resolveCanonicalSellerIdentity({ profile: existingProfile });
        const draftObj = r.draft as unknown as AnyObj;
        const submittedWebsite =
          String((draftInput.company_input as AnyObj)?.website_url ?? "") ||
          String((draftObj?.company as AnyObj)?.website_url ?? "");
        const decision = classifyWebsiteSourceRole({
          submittedUrl: submittedWebsite,
          canonicalIdentity,
          // The onboarding company-website field is the user's own company URL.
          // A divergent domain vs an EXISTING identity is still forced to
          // `unknown` inside the classifier, so a competitor URL cannot pass.
          userConfirmedAsSeller: true,
        });
        // Set up by hand: no page was read and no address given, so the only source is the
        // person describing their own company. There is no other site to protect against.
        const ownWords = named?.ok && !named.runs.website && !named.runs.linkedin
          && !String((draftInput.company_input as AnyObj)?.website_url ?? "").trim();
        if (ownWords) decision.role = "seller";
        const { safePatch, stripped } = stripNonSellerIdentityFields(draftObj, decision.role);
        safeDraft = safePatch;
        source_role = decision.role;
        stripped_seller_fields = stripped;
        refresh_diff = computeBrainRefreshDiff(existingProfile, safePatch, SELLER_IDENTITY_FIELD_PATHS, {
          source: "company_website",
          source_role: decision.role,
          confidence: null,
        });
      }

      const draftRunId = crypto.randomUUID();
      const draftRecorded = await recordRun({
        id: draftRunId,
        source_type: "ai_draft", provider: "claude",
        status: r.ok ? "completed" : "failed",
        input: { ...(named?.ok ? { run_ids: { website: named.runs.website?.run_id ?? null, linkedin: named.runs.linkedin?.run_id ?? null }, settled, typed: draftInput.company_input ?? {} } : {}), has_founder_research: !!draftInput.founder_research, has_company_research: !!draftInput.company_research },
        output: r.draft ?? {}, evidence: r.draft?.evidence ?? {},
        error_message: r.ok ? undefined : r.error,
      });
      return json({
        ok: r.ok, draft: safeDraft, source_role, stripped_seller_fields, refresh_diff, error: r.error,
        provider_mode: providerMode,
        ...(named?.ok ? { reconciliation, run_id: r.ok && draftRecorded ? draftRunId : null } : {}),
      });
    }

    // ---------------- edit an existing Brain (Company Brain page, Signals) ------
    //
    // THE one write path for edits. Same authorization as everything above (JWT
    // + workspace membership). Structured data is authoritative: the legacy
    // `icp` mirror and the radar's derived copies are reconciled on every save,
    // so the agent prompt, the lead compiler and the page read the same Brain
    // and a cleared value stops applying (planBrainUpdate). The version check
    // is atomic: the write only lands on the row version the plan was built
    // from, so a change in between returns 409 instead of being overwritten.
    if (action === "update") {
      const { data: row } = await admin
        .from("company_brain").select("profile, updated_at, onboarding_completed")
        .eq("workspace_id", workspace_id).maybeSingle();
      const current = row as { profile?: AnyObj; updated_at?: string; onboarding_completed?: boolean } | null;
      const plan = planBrainUpdate({
        existing: current ? (current.profile ?? {}) : null,
        currentUpdatedAt: current?.updated_at ?? null,
        expectedUpdatedAt: body.expected_updated_at,
        patch: body.patch,
        alreadyActive: current?.onboarding_completed === true,
      });
      if (!plan.ok) {
        const status = plan.reason === "stale" ? 409 : plan.reason === "brain_not_found" ? 404 : 400;
        return json({ ok: false, rejected_reason: plan.reason, detail: plan.detail ?? null, current_updated_at: current?.updated_at ?? null }, status);
      }
      // B2.2 PROVENANCE, decided here. A suggestion claim is re-derived from the
      // research runs THIS server reads for THIS workspace (never from the body);
      // anything it cannot prove is recorded as the person's own edit.
      const claim = parseProvenanceClaim(body.provenance);
      let runs: StoredResearchRun[] = [];
      if (claim?.source === "suggestion") {
        const { data: runRows } = await admin.from("company_brain_research_runs")
          .select("id, source_type, status, output, created_at")
          .eq("workspace_id", workspace_id).eq("status", "completed")
          .order("created_at", { ascending: false }).limit(10);
        runs = Array.isArray(runRows) ? runRows as StoredResearchRun[] : [];
      }
      const provenance = resolveUpdateProvenance({ profileBefore: current?.profile ?? {}, patch: body.patch, claim, runs });
      const written = await authorizedBrainWrite(admin, {
        workspaceId: workspace_id, actorId: userId, sessionId, permission: "edit",
        mode: "cas", profile: plan.profile, expectedUpdatedAt: current!.updated_at!,
        provenance,
      });
      if (written.outcome === "stale") {
        return json({ ok: false, rejected_reason: "stale", detail: "changed during save", current_updated_at: null }, 409);
      }
      if (written.outcome !== "ok") { const r = brainWriteRefusal(written.outcome); return json(r.body, r.status); }
      return json({
        ok: true, profile: plan.profile, updated_at: written.updated_at, applied_paths: plan.applied_paths,
        provenance: { kind: provenance.kind, research_run_id: provenance.kind === "research" ? provenance.ref : null, downgraded: provenance.downgraded },
      });
    }

    // ---------------- Step 4/5: save draft, then activate -------------------
    if (action === "save_draft" || action === "activate") {
      // Where a value came from is the server's to say (companyBrainFieldSources.ts).
      const patch = withoutClientFieldSources((body.patch ?? {}) as CompanyBrainV2Patch);

      // Phase 2 autosave: a save that carries `setup` (onboarding progress) is
      // VERSIONED. It names the version it builds on and lands only if that is
      // still the stored version, so two tabs or devices never overwrite each
      // other. A save without `setup` behaves exactly as before.
      const setup = body.setup === undefined ? null : parseSetupProgress(body.setup);
      if (setup && !setup.ok) return json({ ok: false, rejected_reason: "invalid_setup", detail: setup.reason }, 400);

      // Load existing profile AND its version for the origin-aware save boundary.
      const { data: existingRow } = await admin
        .from("company_brain").select("profile, updated_at").eq("workspace_id", workspace_id).maybeSingle();
      const existing = (existingRow?.profile as AnyObj) ?? {};
      const currentUpdatedAt = (existingRow as { updated_at?: string } | null)?.updated_at ?? null;
      const expectedUpdatedAt = typeof body.expected_updated_at === "string" ? body.expected_updated_at : null;
      if (setup && expectedUpdatedAt !== currentUpdatedAt) {
        // The client merges field by field against this copy and retries.
        return json({ ok: false, rejected_reason: "stale", current_updated_at: currentUpdatedAt, profile: existing }, 409);
      }
      // Versioned writes replace only the version read; everything else keeps
      // the upsert. Either way it is the AUTH-06 authorized writer, which
      // re-checks the caller's session, membership and role in the write's
      // own transaction.
      // A versioned save names the version it read: an existing row is replaced
      // only at that version (cas); no row yet means "create, unless another
      // device just did" (insert, stale on conflict) — never an overwrite. Both
      // are checked by the writer inside its locked transaction, after it has
      // re-checked the caller's session, membership and role.
      const versioned = setup !== null;
      // B2.2: set once the origin-aware boundary has validated the origin (below).
      let saveProvenance: BrainProvenance | null = null;
      const writeBrain = (w: { permission: "edit" | "activate"; profile: AnyObj; activate?: boolean }) =>
        authorizedBrainWrite(admin, {
          workspaceId: workspace_id, actorId: userId, sessionId, ...w,
          mode: !versioned ? "upsert" : currentUpdatedAt !== null ? "cas" : "insert",
          expectedUpdatedAt: versioned ? currentUpdatedAt : null,
          provenance: saveProvenance,
        });
      const staleDuringSave = () =>
        json({ ok: false, rejected_reason: "stale", detail: "changed during save", current_updated_at: null }, 409);

      // THE save boundary. A save with no declared origin is treated as an
      // automated refresh (fill-empty only) — a generic save_draft can never
      // silently apply an entire automated draft over confirmed fields. The
      // onboarding wizard declares `onboarding_seller_confirmation`; a manual
      // edit declares `manual_edit`; an approval declares
      // `approved_refresh_suggestions` with the reviewed version.
      const saveDecision = resolveOriginAwareSave({
        existing,
        patch: patch as Record<string, unknown>,
        origin: body.change_origin,
        // Validated inside resolveOriginAwareSave (invalid → treated as unknown).
        sourceRole: body.source_role as import("../_shared/companyBrainSourceRole.ts").SourceRole | undefined,
        approvedPaths: Array.isArray(body.approved_paths) ? (body.approved_paths as string[]) : undefined,
        confirmedPaths: Array.isArray(body.confirmed_paths) ? (body.confirmed_paths as string[]) : undefined,
        expectedUpdatedAt: typeof body.expected_updated_at === "string" ? body.expected_updated_at : null,
        currentUpdatedAt,
      });
      if (!saveDecision.ok) {
        return json({
          ok: false,
          rejected_reason: saveDecision.rejected_reason,
          effective_origin: saveDecision.effective_origin,
          message: saveDecision.rejected_reason === "stale_review"
            ? "The Company Brain changed since these suggestions were reviewed. Re-review before approving."
            : saveDecision.rejected_reason === "identity_conflict"
            ? "This change would create a conflicting seller identity. Resolve the company name/website first."
            : "Unrecognized change origin.",
        }, 409);
      }

      const result = applyBrainSave(existing, saveDecision.safe_patch as CompanyBrainV2Patch, { activate: action === "activate" });
      saveProvenance = provenanceForOrigin(saveDecision.effective_origin);
      // The person has just confirmed these values: record what each one rests on.
      if (body.run_ids !== undefined && saveDecision.effective_origin === "onboarding_seller_confirmation") {
        const loaded = await loadRuns(body.run_ids);
        if (!loaded.ok) return json({ ok: false, rejected_reason: "research_run_not_found" }, 404);
        result.profile = withFieldSources(result.profile, resolveFieldSources({
          profile: result.profile, reconciliation: reconcileResearch(loaded.runs), draft: loaded.runs.draft, nowIso: new Date().toISOString(),
        }));
      }
      if (setup) result.profile = withSetupProgress(result.profile, setup, new Date().toISOString());

      if (action === "activate" && !result.onboarding_completed) {
        // Refuse to mark a half-built Brain as ready — but keep the draft saved,
        // and hand back editable ai_inference suggestions for every missing slot
        // so the user confirms instead of inventing fields from scratch.
        const blockedWrite = await writeBrain({ permission: "activate", profile: result.profile });
        if (blockedWrite.outcome === "stale") return staleDuringSave();
        if (blockedWrite.outcome !== "ok") { const r = brainWriteRefusal(blockedWrite.outcome); return json(r.body, r.status); }
        return json({
          ok: false, activated: false, blocked_reasons: result.blocked_reasons, updated_at: blockedWrite.updated_at,
          completeness: result.completeness, profile: result.profile,
          suggested_fixes: buildActivationSuggestions(result.normalized, result.completeness),
          effective_origin: saveDecision.effective_origin,
          applied_paths: saveDecision.applied_paths,
          pending_review: saveDecision.pending_review,
        }, 200);
      }

      // NOTE: `signal_preferences` is NOT a column on `company_brain` — it lives
      // inside `profile` (applyBrainSave puts it there on activation, which is
      // where Radar reads it). Only real columns may appear on this row.
      // Activation ends onboarding: its progress record is no longer needed.
      if (result.onboarding_completed) result.profile = withoutSetupProgress(result.profile);
      // Activation sets onboarding_completed / onboarding_completed_at in the same
      // authorized write (owner/admin only); a draft save needs edit.
      const saved = await writeBrain({
        permission: action === "activate" ? "activate" : "edit",
        profile: result.profile, activate: result.onboarding_completed === true,
      });
      if (saved.outcome === "stale") return staleDuringSave();
      if (saved.outcome !== "ok") { const r = brainWriteRefusal(saved.outcome); return json(r.body, r.status); }

      if (result.onboarding_completed) {
        admin.from("activity_feed").insert({
          workspace_id, event_type: "onboarding_completed",
          title: "Company Brain activated",
          body: String(result.normalized.company.name || ""),
          metadata: { user_id: userId, confidence: result.completeness.confidence },
        }).then(() => {}, () => {});
      }

      return json({
        ok: true, activated: result.onboarding_completed, updated_at: saved.updated_at,
        completeness: result.completeness, profile: result.profile,
        effective_origin: saveDecision.effective_origin,
        applied_paths: saveDecision.applied_paths,
        pending_review: saveDecision.pending_review,
      });
    }

    // ---------------- read-only status -------------------------------------
    if (action === "status") {
      const profile = await loadProfile();
      const normalized = normalizeCompanyBrain(profile);
      return json({
        ok: true,
        completeness: computeCompanyBrainCompleteness(normalized),
        capabilities: { apify: apifyReady, firecrawl: firecrawlReady, llm: llmReady },
        provider_mode: providerMode,
      });
    }

    return json({ error: "unknown_action", action }, 400);
  } catch (e) {
    console.error("generate-company-brain-draft error", e);
    return json({ error: "internal_error", details: e instanceof Error ? e.message : String(e) }, 500);
  }
}));
