# D1: minimal-cost live Apify acceptance plan (prepared 2026-12-23; NOT started)

- **Scope:** one company (AmericanMaid Plastics Inc., signal `fbe1521b`), Brain TEST
  `jekgwafobrzamoupehnn` only, workspace Northwind.
- **Constraints:** no contact enrichment, no outreach, no monitoring, no other company searches, and
  no production changes.

## Criteria to meet BEFORE activating Apify (all must hold)

| # | Criterion | How it is checked |
|---|---|---|
| C1 | The offline suite is green on the deploy commit | `deno test tests/edge-functions`: 0 failed, including `tests/edge-functions/discovery/*` (43 tests) |
| C2 | Refusal diagnostics are live: a refusal shows Apify's status and type and reports $0 | the deploy commit contains `runErrors.safeProviderMessage`; offline R1–R3 pass |
| C3 | The Apify account can run `harvestapi/linkedin-company` | Owner, in the Apify console (free): Billing → the plan's usage limit is not reached and paid actors are allowed; the token used in Agentory is a full (not scoped/read-only) API token; the actor page shows the actor can be run on this account (no rental needed, or rented) |
| C4 | The pinned build exists | Owner or Account 1: the actor's Builds tab lists `0.0.46` (otherwise Account 1 reviews and pins a new build, then the C1 tests run again) |
| C5 | The spending limits are set | plan caps: Apify **$0.25**, LeadOcean **0** (the plan uses none); the per-run `maxTotalChargeUsd` equals each step's worst case (offline F3) |
| C6 | The baseline is recorded | model meter, credits, LeadOcean remaining and Apify connection state (`d1-spend-snapshot.sh`) |
| C7 | Separate approvals | (a) the lead-pipeline deploy, (b) the paid run of the exact plan hash shown |

## Steps

### 0. Free checks (owner, Apify console): C3, C4

No Agentory calls.

### 1. Deploy (after approval C7a)

```bash
cd ~/Projects/agentory-d1 && git fetch origin
scripts/test-env/brain-test deploy-fn --ref <deploy-commit> --confirm jekgwafobrzamoupehnn lead-pipeline
scripts/test-env/brain-test deploy-status --ref <deploy-commit> lead-pipeline
```

- **Boot check:** a no-auth POST returns 401.
- **Rollback:** `--ref 6c93d839`, the version live now.

### 2. Plan ($0, planning only)

- In the test app: Signals → Showing unverified → AmericanMaid → Qualify with ATLAS → Open the
  discovery plan. Set Apify $0.25 and LeadOcean records 5, then Apply and re-plan.
- **Expect:**
  - status `ready`;
  - steps `apify.company_lookup` (≤5 records, $0.02005) then `apify.linkedin_company_record`
    (≤1 record, $0.00405);
  - worst case **$0.0241**, LeadOcean 0;
  - no interpretation model call.

### 3. One paid run (after approval C7b of that plan hash)

- **Expected actual** if exactly one company matches: **≈ $0.0081** (2 × $0.00005 + 2 × $0.004).
- **Hard maximum:** $0.0241.

### 4. Immediately after the run

- Run the spend snapshot.
- Read the step reasons.
- Record each outcome's evidence.

## Stop rules

| Outcome | Action |
|---|---|
| Refused (4xx) | **Stop.** The step reason now names Apify's type, for example `actor-is-not-rented` or `not-enough-usage-to-run-paid-actor`. Charged $0. Fix the account and get a new approval before a second attempt. Never retry automatically. |
| 5xx / dropped / unknown charge | **Stop.** Counted at its worst case and never re-bought. Wait for Apify's receipt (a free re-read on the next request). |
| Ambiguous / not found | **Stop.** Nothing qualifies and no record is bought. Report the candidates seen. Do not search other names. |
| Identified, then record read | **Stop.** Report the result. |
| Total Apify actual > $0.0241 | **Stop** and investigate; this should be impossible because the provider-side cap is `maxTotalChargeUsd`. |

## Acceptance criteria for the live run (pass = all)

1. Apify's actual spend is ≤ the approved $0.0241, and the ledger rows end `settled` (or `released` for a
   refusal). Nothing is bought twice.
2. LeadOcean uses 0 records (953 remain). Platform credits are unchanged unless the plan priced them.
3. Exactly one lookup and at most one record run, with no other company searched.
4. The identity outcome is one of `identified` / `ambiguous` / `not found`, with the LinkedIn page and
   record name stated. It is never guessed.
5. If identified:
   - the employee band, HQ country and industry come from the **provider record**;
   - eligibility on the REQUIRED 10–200 rule is stated with its evidence id;
   - the article's industry and Kansas plant stay "source stated".
6. The lead (if saved) carries `signal_id = fbe1521b-0cad-496e-991d-b818f0a6b474` and
   `workspace_id = Northwind`, with no contact fields. Nothing is written to any other workspace.
7. The run report separates:
   - **verified:** record-proven identity, size and HQ;
   - **provider-reported:** industry labels;
   - **source-stated:** article facts;
   - **unknown.**
8. The model meter moves by only the planning and advice calls (cents or less), within the
   $0.2466 headroom.
9. The real Apify response type (refusal or success) is recorded into the fixtures, replacing the
   representative shapes.

## Budget

| Item | Worst case | Expected |
|---|---|---|
| Apify company lookup | $0.02005 | $0.00405 (1 row) |
| Apify company record | $0.00405 | $0.00405 |
| LeadOcean | 0 records | 0 |
| Model (planning/advice) | < $0.002 | ≈ $0.0003–0.0017 (measured on 12-19 and 12-23) |
| **Total** | **≈ $0.026** | **≈ $0.009** |

After the pilot, `MODEL_SPEND_CEILING_USD` goes back to 0.25 (with approval).
