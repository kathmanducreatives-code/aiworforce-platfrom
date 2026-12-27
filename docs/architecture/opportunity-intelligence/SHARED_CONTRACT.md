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
2. A provider's claim alone never makes a company eligible, never fails a required rule and never excludes. **Owner's decision, 27 December 2026:** when only a stored label or text matches a Company Brain exclusion, the answer is "qualify further", with the label as the reason. A match on the company itself, its website, a keyword in its name or its stored place still excludes.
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

Nothing is open between the two accounts.

Your frontend change in `src/lib/orchestration.ts` is on the release branch. The frontend line (`claude/agentory-canonical`, and `claude/outreach-order-ui` cut from it) was not merged here and should take that change when it is.
