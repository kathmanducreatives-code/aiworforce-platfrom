# Adaptive Intelligence Development — milestone record (2026-12-24)

Branch `claude/agentory-intelligence-integration`. Everything below was built and tested **offline**.

**Constraints held throughout:**
- Spend: Apify $0, Firecrawl $0, paid models $0. The $0.25 model ceiling is unchanged.
- Operations: no deployments, no secret or feature-flag changes, no hosted migrations.

**Synthetic data:** every company, page, model reply and search result in the acceptance tests is synthetic. The tests prove *behaviour*. They are **not** evidence of live accuracy.

---

## Priority 1 — Adaptive LISA research planning (`bb383383`)

LISA now plans its research from the Company Brain when a plan is **drafted**.
- **Storage.** The research plan (`lisa-research-1`) is saved in `target.scope.research`.
- **Execution.** The run executes exactly the stored queries.
- **Estimate.** The approved search estimate is counted from the same list.
- **Model refinement.** Optional, behind the code flag `LISA_RESEARCH_MODEL`, which defaults off and is not set on any hosted project.
  - The model can only *replace* drafted queries, never add more.
  - Every rewrite is validated.
- **Legacy plans** keep their approved template queries.

**Acceptance:** five synthetic customers through one code path, plus pilot-chat drafting with the flag on and off. See `tests/edge-functions/_shared/lisa/adaptiveResearch*.test.ts`.

---

## Priority 2 — ATLAS: discover → verify → qualify → assess

### What was missing (found by driving the chain end to end)

| # | Gap | Effect before |
|---|---|---|
| G1 | `verify_plan {plan_id}` refused any discovery with more than 25 companies (`too_many`) | A broad discovery (≈90 saved) could not be verified by its own plan at all |
| G2 | Exclusions stated in the **request** (`checkExcludedTypes`) could only pass on proof that the company is *not* each type | No broad request with exclusions could ever qualify a company; every one stayed pending |
| G3 | The grounder's codes have no "sells physical goods to businesses" value | A B2B manufacturer's validated quote naming business buyers was "not strong enough" over the unstated *delivery* trait, so the consumer exclusion never passed |
| G4 | A provider **label** naming an excluded industry rejected the company (`screenWorkspaceExclusion` failed on *plausible* items) | Rejection by someone else's tag, in discovery, before any evidence was read |
| G5 | The exclusion screen ignored the company's own quote | A self-described staffing agency or crypto firm with a clean business-model code passed |
| G6 | `industryStatus` counted a website that matched the **requested** industry as corroborating the **record's** label | "Corroborated: the LinkedIn record ("Retail") and the website agree" for a manufacturer's site |
| G7 | The D2 bridge marked only record-actor HQ/size/identity checks as proven | Verification's website and record findings reached ORION as *provider-reported*: verified companies looked pending, a website-proven exclusion did not exclude |
| G8 | The D2 bridge assumed `company_facts.industry.value` is a list; after verification it is a string | ORION's assessment read model **threw** on any verified lead |
| G9 | The stored-row → `VerifyLead` mapping was inline in `lead-pipeline/index.ts` | No test could exercise the real mapping |

### What changed

- **Bounded, advancing batches (G1).**
  - `selection: { plan_id, batch: 1–25 }` takes only that discovery's leads still awaiting a verdict: qualification pending and no fresh verification.
  - Leads are taken oldest first. `pickVerificationBatch` in `verifyService.ts` is pure and shared.
  - The plan reports `batch: { size, remaining, after_this }`. When nothing is left it returns `status: "complete"`.
  - A lead whose verification ended *pending* drops out, so the batches always advance.
  - The hosted reader pre-filters in SQL, then applies the same function.
- **One standard for every exclusion (G2).** Where the vocabulary can't decide, a request exclusion is screened exactly like a Company Brain exclusion. The engine uses the company's own proven words and decides consumer exclusions by who the company sells to.
- **Who buys, from the company's own validated words (G3).** A grounded quote validated verbatim that names business buyers (and no consumers) now passes the consumer exclusion. This applies only when the sole unstated traits concern delivery or AI.
- **Evidence, not labels (G4, G5):**
  - a company's own proven statement naming the excluded industry → **rejected**;
  - a provider label alone → **review**, with the reason "not proven";
  - the company's own validated quote mentioning the industry → **review** (mentioning crypto is not being a crypto firm);
  - a provider label **and** the company's own quote agreeing → **rejected**, citing both.
- **Corroboration is of the record's own value (G6).** If the website agrees only with the requested industry, the result is **contested** (review).
- **Verified checks weighed by the existing authority rules (G7).**
  - Fresh-verification checks go through `evidenceAuthority.authorityForEvidence`, the same rules verification used: `li_record_declared_industry` for identity-matched records, and `grounded_website_statement` for grounded readings or Firecrawl.
  - Verified evidence keeps its kind (`website` with its quote, `verification_record`).
  - A stale or superseded verification counts as provider-reported.
- **G8** fixed. **G9:** the mapping now lives in `leadPipeline/verifyLeadRows.ts`, used by the hosted handler and the tests.

### Acceptance (`tests/edge-functions/discovery/broadQualification.test.ts`, 8 tests)

Every step is real code, with fakes only at the provider boundary:
- review-only broad discovery on 40 synthetic companies;
- one Workbench plan;
- batched `verify_plan`/`verify_run` with a fake Apify record, synthetic websites and a synthetic grounder;
- persistence;
- the D2 assessment.

**Proven on this data:**
- 32 saved leads are verified in four batches (10/10/10/2) that cover every lead exactly once. No company record is bought twice. Afterwards the plan reports `complete`.
- **Precision:** every qualified company is a truly valid one, and each rests on a verified HQ, a source-backed or corroborated industry, and a consumer exclusion passed by its own words. No off-ICP kind ever qualifies.
- Consumer retailers are rejected on their own websites.
- Four adversarial cases, where label and website disagree:

  | Case | Outcome |
  |---|---|
  | "Manufacturer" label, sells to homeowners | **rejected** |
  | "Manufacturer" label, a self-described staffing agency | **review** |
  | "Manufacturer" label, self-described crypto mining | **review** |
  | "Retail" label, supplies businesses | **not** rejected by the label |

- D2 marks verified companies **eligible on proven evidence**, with the website quote attached. The disguised consumer is **ineligible**, excluded by the consumer exclusion. Pending companies are never upgraded, and synthetic data stays flagged.
- Only the company-record and website actors run: no LeadOcean, no Firecrawl, no people or decision-maker research. Spend stays within the approved caps. Another workspace is refused.

**What stays pending, and why (honest outcomes, not defects):**

| Company | Why it stays pending |
|---|---|
| Distributors labelled "Wholesale Distribution" | That label doesn't establish *industrial* distribution, and the grounder emits no industry claim |
| Companies with no size band | The record doesn't establish their size |
| Companies with no HQ | The record doesn't establish their headquarters |
| Software companies | "Software" doesn't formally rule out manufacturing |

These are review items. None is falsely qualified.

### Behaviour changes to confirm

1. **Discovery no longer rejects on a provider label that names an excluded industry.** Such companies are saved for review with the reason stated, and verification then decides. Three atlas-sim scenarios (Coinvault) and one unit test from 2026-12-04 were updated. A real batch will have more companies to verify, each bounded and approved.
2. **Request exclusions can now pass.** They are screened against the company's own evidence, with "not an exhaustive check" in the reason, exactly as Company Brain exclusions already were.

### Website readers — evaluation (no provider added)

| Reader | Where | Used for | Transport |
|---|---|---|---|
| LISA source reader | `lisa/providers.ts` (`/v2/scrape`, LISA's own key) | the original source of a signal (event facts) | Firecrawl |
| Legacy business-model verifier | `businessModelVerifier.ts` (route `firecrawl / web_evidence`) | run-agent business-model claims | Firecrawl `/map` + pages |
| ATLAS verification | `leadPipeline/businessModelCheck.ts` (`PageFetcher`, `apifyPageFetcher`) | business model / exclusions in `verify_run` | Apify Website Content Crawler (workspace key) |

**Finding:** the three readers differ only in **transport**. Each turns page text into an evidence registry and runs the same grounded classifier (`groundedClaims.ts`). Each produces items weighed by **one** authority rule, `grounded_website_statement`, whose sources are `grounded_evidence_evaluation` and `firecrawl`. The D2 bridge now uses that rule for all of them.

**Recommendation: consolidate on the existing `PageFetcher` seam, not on a provider.**
1. Keep `PageFetcher` as the only page-reading interface for company websites. `apifyPageFetcher` is one adapter; a `firecrawlPageFetcher` would be a second, using the same ledger, caps and grounding.
2. Move the legacy verifier's page collection behind that interface, then retire its Firecrawl-specific `collect`.
3. LISA's source reader reads *news sources*, not company websites. Keep it separate; its company-level facts already reach ATLAS through `lisa_grounded_company_statement`.

**Not implemented here.** Adding Firecrawl to `verify_run` would change which provider verification calls, and the verify service promises "never Firecrawl". That needs an owner decision on transport and billing (workspace Apify key or platform Firecrawl key), so nothing was changed.

### Remaining blockers (P2)

- **Industry from the website.** The grounder classifies only *who buys*. It emits no industry claim, so a distributor's own words can't establish "industrial distribution". This needs a grounded industry claim, a model-prompt change, so it's left for a decision.
- **Batch scan limit.** The hosted batch reader scans at most 500 pending leads of one discovery. A persistent cursor belongs to Priority 4.
- **Not deployed.** lead-pipeline v26 and pilot-chat v40 run `08d81031`. No hosted behaviour changed.
- **Synthetic only.** No live Apify record, website or grounder output was used.
