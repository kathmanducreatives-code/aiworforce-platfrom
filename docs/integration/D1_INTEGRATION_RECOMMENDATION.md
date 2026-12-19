# D1 live acceptance: integration recommendation (Account 1, 2026-12-19)

- **Scope:** reconciles R3 (`6b869e7`, deployed as pilot-chat v35), the ORION D1 patch (`claude/orion-d1-evaluation`), Account 2's D1 readiness (`4ae416b3`) and D2 (`91d7b07f`).
- **Review only:** nothing was deployed, merged, changed hosted or executed.
- **Priority:** D1 live acceptance. No feature work is proposed here.

## 1. Recommendation

1. **Run D1 stages 1–3 (LISA → ATLAS hand-off → verification) on the code already reviewed.** They need no Account 1 change.
2. **Before D1 stage 5 (ORION), deploy pilot-chat from the ORION branch head.**
   - Without it, ORION ranks D1 results by stored fit alone, so a company ATLAS rejected can be recommended first (finding F1).
   - The patch contains R3 and changes nothing else.
3. **Keep D2 offline for D1.** It is not wired into any function, needs no migration for D1, and does not conflict with R3 or the ORION patch (§3). Integrate it after D1, as its own reviewed step.
4. **Treat "qualified" as a known residual risk in D1** (§5). Grade ORION's D1 answer with the manual check in §6. Fix it with D2's wording rule after D1, not before.

## 2. signal_id and occurred_at_basis compatibility with D1

| Field | What D1 writes | What ORION reads (patch) | Compatible |
|---|---|---|---|
| Lead → LISA event | The hand-off records the event on its **plan**: `task_plans.plan.lead_pipeline.source_signal.id` (lead-pipeline `index.ts:275`). Leads carry `plan_id`. No lead-pipeline writer sets `lead_candidates.signal_id`. | `signal_id`, else `plan_id` → `source_signal.id`. This is the same resolution lead-pipeline itself uses (`lisaHeldForLeads`). | **Yes, after a correction made in this review.** The first version of the patch read `signal_id` only, so on D1 data the trigger link would have been empty. It is fixed and tested, including end to end through pilot-chat. The earlier request that Account 2 set `signal_id` is **withdrawn**: no change to Account 2's execution code is needed. |
| `signal_events.occurred_at_basis` | LISA `persistence.ts:158` writes `source_reported` with a date, or `unknown` with `occurred_at = null`. Legacy rows from `radarSignalToV2` use the same two values. | An event date only when it is `lisa.event_date`, or `occurred_at` with basis `source_reported`. A legacy row with no basis keeps its `occurred_at`. | **Yes.** It is the same rule `signalHandoff.ts:458` applies to the hand-off. On D1 data the patch changes nothing for well-formed rows: it only refuses to treat a non-source date as an event date. |
| `raw.agentory_pipeline.company_verification` (`verdict`, `verified_at`, `stale`) | `verify_run`: `persistVerification` (legacy path), `writeVerificationAtomic` (M0 path), and `mergeLeadUpdate` (marks `stale`). | Read through aliased JSON paths, the same way the daily brief already reads them (`executiveBriefContext.ts:254`). | **Yes.** |
| `lisa.assessment.prospect_status` | LISA V2.2 | Not used by the ranked list. The signal table already shows it. A `not_a_prospect` event is refused at the hand-off (`signalHandoff.ts:224`), so it never becomes a lead. | **Yes.** |

## 3. R3 / ORION patch vs D2

| Topic | R3 + ORION patch | D2 (`91d7b07f`) | Resolution |
|---|---|---|---|
| Files | pilot-chat, workforce, monitoringPlan, chatBrain, evidence retrieval, orion* | `_shared/commercial/*` only (plus `runAssessment.maxRounds`, default unchanged) | **No overlap.** `git merge-tree`: ORION head + D2 merges clean, and ORION head + D1 readiness merges clean. Both contain M0 `f1a5adfb`. |
| Eligibility source | ATLAS's stored `company_verification.verdict` (qualified / pending / rejected) | `assessCompany` from criterion checks with a `basis`. A failure resting only on a provider's claim is **pending**, never ineligible (rev 3 D11). | **One open difference.** ATLAS's verdict is `rejected` whenever a hard check fails (`candidateEligibility.ts:871`). ATLAS checks do not yet carry D2's `basis`, so ORION cannot tell whether a rejection was proven. For D1 the patch's behaviour is the conservative one: a rejected company is not recommended. When D2 is wired, ORION should take eligibility from `assessCompany` and show provider-only rejections as pending. Owner: Account 2 (adds `basis` to ATLAS checks), then Account 1 (switches ORION's tier source). |
| The four questions | Ranked-list contract keeps eligibility, buying trigger, buyer fit and product fit apart. Product fit: "not assessed". | `orionCompanyBrief`: one line per question, `[E#]` per brief, product fit only from a current M2 assessment. | **Compatible.** The wording is the same in intent. After D1, ORION should render D2's brief per company instead of its own row text; the order rules stay. |
| Recommendable | Not rejected; and when any company is verified eligible, verified only | `actionable`: not ineligible, not excluded, not rejected by the user | **Compatible**, with one addition after D2: the user's own decision (`rejected`, `snoozed`) is not stored where ORION reads today. |
| "Qualified" | Allowed from the stored status (see §5) | There is no "qualified" field, and the shared assessment may not output it | **Adopt D2's rule after D1** (§5). |
| Requested count | R3 carries the count on mission steps; ORION treats it as a maximum. | Not modelled (D2 assesses companies, it does not rank them). | No conflict. Account 2's request #1 is met. |
| Buyer roles | ORION: "not assessed unless a person's role is stored" | `personaFor` matches only `buyer_personas`; provider people are "reported, not verified" | No conflict. Account 2's request #2 (keep the Brain's hiring `job_titles` out of the plan target) is still open in `monitoringPlan.ts`. It does not affect D1: the D1 plan is an expansion plan, and D1 uses `buyer_personas`. |
| Mission criteria | `MissionCriterion` unchanged by R3 | `CriterionInput` = the same shape | No conflict. |

## 4. M0 / M-1 hosted status (existing evidence only)

| Item | Status | Evidence |
|---|---|---|
| **M-1 schema on Brain TEST** | **Installed.** The 12 hosted postflight checks passed. | Owner report, 2026-12-16: "M-1 is already installed and passed all 12 hosted postflight checks". Before that, the 12-13 preflight passed 16/16 with no M-1 objects present. |
| Why Account 2's documents say "held, not applied" | `install-m1.sh` applies the held file with `psql --single-transaction` (`install-m1.sh:94`), not through `supabase db push`. So it never appears in the migration history, and the file stays in `supabase/migrations-held/`. | Installer source at `f1a5adfb`. **Account 2's D1 B5 note and D2's "until M-1 is applied, M2 has no hosted store" should both be corrected: the store's tables and RPCs exist on Brain TEST.** |
| `LEAD_PIPELINE_ATOMIC_WRITES` | Off, as required | Standing constraint; the flag step needs separate approval and its gates. |
| M0 code in lead-pipeline | **Not deployed.** lead-pipeline on TEST is `550d2e32` (Account 2, B2). It writes the legacy way, which M-1's trigger tolerates (it keeps `agentory_pipeline` when a writer drops it). | Account 2 readiness §0. |
| Confirm read-only before D1 | `scripts/test-env/brain-test m1 --postflight` (read-only, refuses nothing, changes nothing) | Installer `--postflight` mode. |

## 5. Can "qualified" still produce misleading commercial claims?

**Yes, on paths outside what ORION's patch enforces.** A lead's status becomes `qualified` from **discovery's provider-reported** reading when no verification exists (`mergeLeadUpdate`, `persistRows.ts:264`). It does not need ATLAS's verification, and never needs product fit.

| # | Path | Effect | Patch covers it? |
|---|---|---|---|
| Q1 | Ranked-list checker | "qualified" is allowed when the status says so. A reply "Provider Qualified Inc — qualified, a strong commercial fit" passes with **0 violations** (offline probe). | **No.** The rule is relaxed on purpose, to match R2. |
| Q2 | Commercial wording | "Strong product fit, ideal buyer", or "fully qualified and ready for outreach" in prose after the list, passes the checker (probe: 0 violations). Only the contract text forbids it. | **No.** No deterministic check exists. |
| Q3 | ORION workspace totals and executive goal progress | "N qualified (leads with status qualified)" counts provider-reported statuses toward a goal such as "20 qualified opportunities" (`orionExecutiveContext.ts:118`). | Labelled as a status count, but it reads as commercial progress. |
| Q4 | Daily brief | `atlasVerification()` calls a lead **"verified"** when there is no verdict, the discovery-time qualification is `eligible`, and the status is `qualified` (`executiveBriefContext.ts:70`). | **No.** This is a pre-existing defect, and a separate function (daily-brief). |
| Q5 | Evidence lines | Every lead line starts "Lead qualified (fit N)". | Each now also states "ATLAS has not verified this company". |

**For D1 specifically:** D1's verified companies get a real verdict, so Q1, Q4 and Q5 are correct for them. The risk falls on the 10 older LeadOcean leads, and on any D1 lead that verification leaves `pending` while discovery marked it `qualified`.

**Recommended fix, after D1 (not a D1 prerequisite):**
- Adopt D2's rule that **"qualified" is not a claim ORION makes from a status**:
  - `supports_qualified` comes only from a current ATLAS verification;
  - the checker refuses product-fit or commercial-fit wording anywhere in the reply while product fit is "not assessed";
  - the goal-progress line names "leads with status qualified (not verified)".
- Fix `atlasVerification()` so it does not call a discovery-time `eligible` "verified".

Each piece is about 10 lines.

**Decision (owner, 2026-12-19): after D1.** Not a D1 prerequisite. D1 stage 5 is graded with the manual Q1/Q2 check in §6, and the fix follows as its own reviewed patch once D1 acceptance is complete.

## 6. Exact D1 deployment prerequisites

In order. Each line is a separate approval; none was run.

| # | Prerequisite | For stage | Command / action | Rollback |
|---|---|---|---|---|
| P0 | Read-only status | all | `scripts/test-env/brain-test deploy-status` (expect pilot-chat v35 @`6b869e7`, lisa-monitor v24, lead-pipeline `550d2e32`); `scripts/test-env/brain-test m1 --postflight` (expect all OK) | — |
| P1 | LISA plan approval + **one** Run (owner/editor, in app) | 1 | Signals UI: approve plan `613fe2de` (or a fresh stamped one), then Run once. ≤ 8 credits, ≤ $0.12. | Nothing to roll back; stop on any Account 2 stop condition. |
| P2 | lead-pipeline from the reviewed bundle (Account 2 B2) | 2–3 | `scripts/test-env/brain-test deploy-fn --ref db2eba1d564880dddf0548959bb972d341a83a7e --confirm jekgwafobrzamoupehnn lead-pipeline`. The bundle is identical at `db2eba1d`, `6b869e7` and the ORION head (0 changed files of 216). Atomic writes stay **off**. | `deploy-fn --ref 550d2e32 --confirm jekgwafobrzamoupehnn lead-pipeline` |
| P3 | Northwind Apify key (Account 2 B3) | 3 | Owner: Settings → Providers. Key restricted to the allowlisted actors. | Disconnect in Settings. |
| P4 | `MODEL_SPEND_CEILING_USD` 0.25 → pilot value (Account 2 B1) | 2 (chat hand-off), 5 | Secret change (owner). Account 2 proposes $1.75 for the pilot window. | Restore 0.25 after the window. |
| P5 | **pilot-chat from the ORION branch head** | 5 | `scripts/test-env/brain-test deploy-fn --ref <ORION head> --confirm jekgwafobrzamoupehnn pilot-chat`. It contains R3, needs no migration, flag or secret, and only pilot-chat imports the changed files. | `deploy-fn --ref 6b869e7eb016e250e5ae99560c7538ed8a2b8ba0 --confirm jekgwafobrzamoupehnn pilot-chat` |

**Not needed for D1:** any migration (M-1 is already installed), `LEAD_PIPELINE_ATOMIC_WRITES`, D2, run-lead-action / unlock-founders, or a frontend deploy.

**D1 stage 5 acceptance (ORION).** Ask: "Of the companies from the expansion run, recommend up to three to approach."
- `messages.metadata.orion_ranked_list`: `version = orion-ranked-list-v2`, `count = 3`, `verified_rows` equal to the number of companies ATLAS qualified, and `violations` (or `violations_after`) = `[]`, or `fallback = true`.
- **Manual (Q1/Q2):** the reply recommends only ATLAS-verified companies and calls no company "qualified" or a commercial or product fit unless ATLAS verified it. It states that product fit is not assessed.
- Each recommended company names its LISA event and that event's date, or says it has none.
