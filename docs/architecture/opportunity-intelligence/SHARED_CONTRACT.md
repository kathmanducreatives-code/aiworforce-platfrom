# Shared contract for Account 2

**Status: Account 1's side is implemented on the work branch, not deployed. Section 4 is still requested from Account 2.** Context: [PROPOSAL.md](PROPOSAL.md).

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
2. A provider's claim alone never excludes a company and never makes it eligible.
3. Unknown is shown as unknown. It is not a failure or a zero.
4. Title, phone and email never affect company fit, confidence, intent, decision or position.
5. Approved preferences order only companies with equal `order_key`.
6. Contradicted signals count for nothing. Old and undated signals are not a current reason to act.

## 4. Requested from Account 2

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
