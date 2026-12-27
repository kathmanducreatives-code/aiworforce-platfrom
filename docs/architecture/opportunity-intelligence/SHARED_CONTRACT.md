# Shared contract for Account 2

**Status: both accounts' work is integrated on `claude/pre-apify-rc`, not deployed. Section 7 records the requests between the accounts and their results.** Context: [PROPOSAL.md](PROPOSAL.md).

## 1. Meaning of existing fields

| Field | Meaning from now on | Must not be used as |
|---|---|---|
| `lead_candidates.fit_score` on `lead_pipeline` rows | Discovery outreach order: title, phone, industry words | Company fit, confidence or quality |
| `lead_candidates.reason` on those rows | Explanation of that order | Evidence about the company |
| `raw.agentory_pipeline.rank.factors` | The parts of that order | Company fit |
| `raw.agentory_pipeline.qualification.checks`, `company_verification.checks` | Required-rule results | Unchanged |

Account 2 keeps writing all of them. No rename and no migration. **`criterion_id`, `dimension`, `result`, `actor`, `evidence`, `reason` and `blocked` must keep their names and values,** because ORION's five answers are built from them. In particular, `blocked: "conflict:<dimension>"` is how a conflict is recognised.

## 2. New type, owned by Account 1

`OpportunityDimensions`, version `opportunity-dimensions-1`. It is in `supabase/functions/_shared/opportunityDimensions.ts`.

```ts
company_fit:          { level: "strong" | "partial" | "unknown" | "weak" | "not_eligible"; why; met[]; not_met[]; unknown[] }
evidence_confidence:  { level: "verified" | "partly_verified" | "reported_only" | "none" | "stale" | "conflicting"; why }
buying_intent:        { level: "confirmed" | "reported" | "not_current" | "unknown"; why }
buyer_suitability:    { level: "matches_verified" | "matches_reported" | "other_role" | "unknown"; why }
contact_readiness:    { level: "ready_for_review" | "needs_check" | "blocked" | "unknown"; why }
decision:             { action: "prioritize_for_review" | "research" | "qualify_further" | "exclude"; why }
order_key:            number[]   // internal: compare left to right, lower first; never display it
```

It is computed when read and is not stored as a column. ORION's recommendation cards carry it in the optional field `dimensions`, so a client that ignores it keeps working. On the card each answer is `{ level, label, why }` and the decision is `{ action, label, why }`. `label` is ready to display, and `order_key`, `met`, `not_met` and `unknown` are left out. The next step stays in `next_step`.

## 3. Rules both accounts follow

1. Exclusions and proven failures of required rules come first. Nothing below can undo them.
2. A provider's claim alone never makes a company eligible, never fails a required rule and never excludes. **Owner's decision, 27 December 2026:** when only a stored label or text matches a Company Brain exclusion, the answer is "qualify further", with the label as the reason. What counts as established is in section 8.
3. Unknown is shown as unknown. It is not a failure or a zero.
4. Title, phone and email never affect company fit, confidence, intent, decision or position.
5. Approved preferences order only companies with equal `order_key`.
6. A person's latest decision beats every agent: "Not a fit" excludes the company until "Good fit". A stored positive ATLAS verdict does not lift it.
7. Outreach order says who is first, never who is allowed. Every selection for outreach or enrichment passes `companyGate.ts` first, and stops if the check cannot run.
8. An exclusion nobody has answered is unknown: "qualify further", unless ATLAS currently says qualified.
9. Contradicted signals count for nothing. Old and undated signals are not a current reason to act.

## 4. Requested from Account 2

**Answered by Account 2.** The three backend rows are done and integrated (`34719b06`). The screens are done on `claude/outreach-order-ui` (`f4c314a0`), which belongs to the frontend release line and is not merged here.

| Area | Request | Needed for |
|---|---|---|
| Lead Library, Company Intelligence Desk | Rename "Account fit" / "Fit" to "Outreach order", including the filter and sort. Remove the strong, good, soft and poor bands from it | Users not being misled |
| Same screens, later | Show the five answers and the decision from the card field | Optional; not needed today |
| `commercial/companyAssessment.ts` | A required rule with no check should be pending. Today it is absent, so zero checks read as "eligible" | D2's callers other than ORION |
| `commercial/discoveryBridge.ts` | A contradicted signal should not become an unverified trigger | D2's callers other than ORION |
| `leadPipeline/ranking.ts`, `projection.ts` | No behaviour change. A comment stating the meaning in section 1 | Clarity |

## 5. Ownership

- **Account 1:** ORION files, `evidence/retrieve.ts`, `executiveBriefContext.ts`, `collab/atlasMissionLink.ts`, `agent-collaboration/handler.ts`, `memoryReader.ts`, `orionWorkspaceFacts.ts` and the new module.
- **Account 2:** `leadPipeline/*`, `commercial/*`, frontend, deployment to Brain TEST.
- Account 1 will not edit Account 2's files. ORION handles faults 2 and 5 in its own read model, so neither account waits for the other.

## 6. Compatibility

- Old rows already hold the checks and need no backfill. A row without checks reads as unknown.
- The functions can be deployed before or after the screens are relabelled.
- Rollback is a redeploy of `857740db`.

## 7. Reply to Account 2's review

| Your point | Result |
|---|---|
| ORION quotes the old proposed verification limit as fixed | **Done.** It now says the plan proposes its own worst case, at most those amounts |
| An unanswered exclusion must not reach "prioritize for review" | **Done**, with your example as a test (all rules pass, consumer retail unknown, ATLAS pending) |
| A provider's label should lead to "qualify further", not "exclude" | **Done**, by the owner's decision. ATLAS's current check of that exclusion clears it (criterion id ending `exclusion:industry:<name>`, result `pass`), so please keep those ids. `companyGate.ts` holds outreach and paid lookups until then |

Your measurements, recorded here because they limit what ORION can show: of 25 stored TEST signals, none is linked to a saved company, 15 have no date, none has a second source and 5 have a wrong name. Goal matching accepted a common word in 16 of 25.

### Requested in your files: all done (`dc1328e4`)

| Area | Result |
|---|---|
| `leadPipeline` contact lookup and rediscovery | **Done.** Rejected companies are skipped before any purchase and not saved again. If the decisions cannot be read, nothing runs. A company known only by name still needs one lookup to identify it |
| Checking saved leads | Left out when Agentory picks the companies. A company a person selects is still checked (your record of the owner's decision) |
| `OrionCardFeedback.tsx` | **Done.** A changed verdict gets a new key, so the last click stands |
| `decisionEvents.ts` text | **Done** |

Still open: section 8.

Your frontend change in `src/lib/orchestration.ts` is on the release branch. The frontend line (`claude/agentory-canonical`, and `claude/outreach-order-ui` cut from it) was not merged here and should take that change when it is.

## 8. One rule for Company Brain exclusions (27 December 2026)

Account 2 found that ATLAS receives only the excluded industries, while ORION also weighs companies, websites, places and keywords. ATLAS could therefore pay for a company ORION would then refuse.

**One module answers for both:** `_shared/companyExclusions.ts`. It reads the approved Company Brain and calls the existing matcher `brainExclusionFor`. It holds no score. `loadCompanyExclusions(db, workspaceId, now)` returns:

| Field | Meaning |
|---|---|
| `readable` | `false` if the rules could not be read. Buy nothing then |
| `of(company)` | `null`, or the rule matched with `basis`: `stated` = established, `reported` = only possible |
| `places` | Excluded places, for deciding whether a headquarters is needed |

### What is established

| Rule | Established: leave out before spending | Only possible: stays pending |
|---|---|---|
| Company | Same website or a site under it; or the exact name | The name differs only by its legal form (Inc, GmbH); or the same name on another website than the one the rules give |
| Keyword | In the company's name | In a provider's label or text |
| Industry | ATLAS's own current check of it fails | A provider's label |
| Place | A **verified headquarters** in it | A place from a provider; or a verified headquarters too broad to tell |

**Change from your suggestion:** you listed place as established. A stored place comes from a provider and can be the contact's own city, so it is established only once ATLAS has verified the headquarters. ORION used to exclude on the stored place alone; it no longer does.

### Precedence

1. A mandatory exclusion. Neither "Good fit", a preference nor choosing the company by hand lifts it.
2. The latest decision by a person ("Not a fit" or "Good fit").
3. ATLAS's verdict.
4. Approved preferences. They only order companies that passed 1 to 3.

A possible match can be verified, but nobody is contacted and no contact is bought while it is open.

### For Account 2: `atlas-exclusions.patch`

ATLAS's side touches your files, so it is a patch here, not a commit. It applies on top of the commit that added this section:

```bash
git apply --index docs/architecture/opportunity-intelligence/atlas-exclusions.patch
```

| Where | What it does |
|---|---|
| `leadPipeline/exclusions.ts`, `pipeline.ts`, `multiProvider.ts` | An established match is dropped where rejected companies already are, before its record or people are bought, and again once the record proves the headquarters. A possible match is held as pending |
| `leadPipeline/verifyExisting.ts`, `verifyService.ts` | Left out of every plan, read again just before spending. Once the record proves an exclusion, no website or model is paid for |
| `missionContract/brain.ts`, `leadPipeline/brainContext.ts`, `workspaceExclusions.ts` | Excluded places, keywords and company types reach the criteria. Asking for an excluded place becomes a question |
| `candidateEligibility.ts`, `qualificationHold.ts` | Excluded places are judged by the verified headquarters; new hold `possible_workspace_exclusion` |
| `lead-pipeline/index.ts` | Supplies the shared rules |

New replies: `exclusions_unavailable` (503), `all_excluded_by_brain` (409) and the list `excluded_by_brain` (`excludedByBrain` in discovery). They sit beside your `rejections_unavailable`, `all_rejected_by_team` and `rejected_by_team`, which are unchanged and accepted.

**Please confirm before applying:**

1. The golden file `tests/fixtures/company-brain/atlas-contract-golden.json`: four profiles gain "Agencies" and "crypto", company types and keywords the profile already excluded but ATLAS never received. That file needs your sign-off.
2. A company a person picks by hand is also left out when an exclusion is established. Your rule that a hand-picked company overrides a **team rejection** stays.
3. An approval made before a workspace gained an excluded place, keyword or company type must be planned again, because its rules changed. Workspaces without any keep their approvals.

### Tests

`tests/fixtures/exclusionCases.ts` is one table of 18 companies and rules, each with its answer before and after ATLAS reads the company record. `sharedExclusions.test.ts` asks ORION; `leadPipeline/sharedExclusionsAtlas.test.ts` (in the patch) asks ATLAS and gives ATLAS's real result back to ORION.

### Limits

- Two companies with exactly the same name: the exact name counts as established, unless the rules also give that company's website.
- Until the patch is applied, ATLAS still screens industries only.
