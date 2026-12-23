# Product and Intelligence layer: readiness report (2026-12-23)

Scope: ORION, Company Brain, the dashboard and agent coordination. Offline only: no paid provider
call, no deploy, no hosted database, secret or flag change. Branch `claude/product-intelligence`.

## 1. Repository state, audited (not from earlier estimates)

- Default branch `launch/hardening` (`d46474e4`, 2026-11-24). **Nothing since is merged.** Every
  line of work lives on an unmerged branch:

  | Branch | Head | Holds |
  |---|---|---|
  | `claude/d1-discovery-readiness` | `d9388e71` | Account 2: D1 discovery, structured hand-off `51565526`, run sheets |
  | `claude/orion-d1-evaluation` | `a289898f` | ORION: verification-first ranked list, D1 evaluation |
  | `claude/d2-commercial-intelligence` | `91d7b07f` | Account 2: D2 four-question assessment (offline, not wired) |
  | `claude/named-company-qualification` | `6c93d839` | named-company fix; **deployed as lead-pipeline v25** |

- **Correction to an earlier assumption:** `6c93d839` is *not* in Account 2's D1 branch
  (`git merge-base --is-ancestor` fails). Hosted lead-pipeline v25 was built from a commit that no
  D1 branch contains. This branch merges all four lines cleanly (no conflicts), so it is the first
  tree that holds everything that is deployed or about to be.

## 2. Unfinished core product functionality (found by the audit)

| # | Gap | Status |
|---|---|---|
| G1 | ORION was **asked** for "why it matters" and a "recommended action" (prompt only). Nothing built them from records and nothing checked the reply. There was no "why now" at all. | **Done** (section 3) |
| G2 | A pre-start Apify refusal reported the **worst case** while the ledger held **$0**, and kept only the error class (`ApifyRefusal`). The AmericanMaid cause was lost. | **Done** |
| G3 | Observation authority used the **wall clock**, so 6 size tests broke on 2026-12-23 (fixture date + 90 days). | **Done** |
| G4 | D2 four-question assessment (`commercial/*`) is not wired into ORION; product fit is "not assessed". | **Remaining**: needs a hosted store (M-1) and Account 2's adapter (section 6) |
| G5 | Dashboard (`executiveBrief`, `daily-brief`) does not show the recommendation cards. | **Remaining**: cards are in the reply metadata; UI work not started |

## 3. What was implemented

### 3.1 Recommendation cards: `_shared/orionRecommendations.ts` (pure, $0)

One card per company in ORION's ranked-list table, in that table's order and under its rules:

- **Why it matters:**
  - ATLAS's stored eligibility verdict (never a new score), plus the Company Brain goals that share a content word with what is stored about the company (shown as "shares: ohio", never as proof).
  - The goals come from profile goals, `founder.first_help_goal` and approved `goals` / `sales_priority` memory, read through the same membership-checked `SharedBrainContext`.
  - Generic goals ("grow revenue") never link.
  - A Company Brain exclusion that matches makes the company not recommendable and names the rule.
- **Why now:** the company's buying trigger, with its date, the date's basis and its age. In order of preference:
  - the LISA event behind the hand-off lead (`signal_id`);
  - otherwise the latest signal about the same company.

  | Status | Meaning |
  |---|---|
  | `recent` | 30 days or less |
  | `this_quarter` | 90 days or less |
  | `old` | older; not current |
  | `undated` | no event date recorded; never proof of a current trigger |
  | `none` | no trigger stored |

  Synthetic and contradicted signals are never a trigger.
- **Next step:** department, whether it needs approval, and whether it spends provider credit.
  - verify (ATLAS) when the company is unverified or the verification is stale;
  - watch / re-check (LISA, no spend) when the trigger is missing, old or undated;
  - find the buyer (ATLAS, paid), and then LYRA drafts an approach **for review; nothing is sent**.
  - A rejected or excluded company gets no step.

**pilot-chat wiring:** on a recommendation ask (`evaluate_recommend`) with a ranked-list contract:
- the cards go into ORION's facts;
- the reply is checked by `checkRecommendationAnswer` for three things:
  - each recommended company has all three parts;
  - there is no urgency claim without a recent trigger;
  - no step contacts anyone.
- On a violation there is one regeneration, which also carries the ranked-list violations.
- If the order is right but a part is still missing, the stored cards are appended. If the order is
  still wrong, the stored order is shown and the cards are appended.
- Metadata: `orion_ranked_list.recommendations`.
- Kill switch: `AGENTORY_ORION_RECOMMENDATION_CARDS=off`. It defaults to on wherever the ORION evidence context is already on, which is a hosted flag left unchanged.

### 3.2 Run failure reporting: `leadPipeline/runErrors.ts`

- `ApifyRefusal.startedNothing` is true for refusals where nothing started: allowlist, build or schema checks, Apify's definite refusal of the start (its reservation is released), and a ledger budget refusal.
- It is **false** where a run of this plan may exist: ledger `charge_uncertain` or `in_flight`, and an in-flight run with a different input. The `async-start-dropped` scenario holds this: the worst case stays counted.
- `failedChargeUsd` returns $0 only when nothing started.
- `failureNote` keeps the error kind **and** its message, on one line, capped at 240 characters, with token-shaped strings redacted.
- Used by: named-company lookup, job / company / post search, signal collection.

### 3.3 Observation clock: `candidateObservation.ts`

- Authority is judged as of `observed_at`.
- The evidence graph still judges freshness against its own `now`; a regression test proves this.

## 4. Test results (this branch, offline, synthetic data)

| Suite | Result |
|---|---|
| Full edge suite `tests/edge-functions` | **11,054 passed, 0 failed** |
| `orionRecommendations.test.ts` (new) | 9 passed |
| `orionD1Evaluation.test.ts` (2 e2e tests updated, 3 new) | 25 passed |
| `runFailureReporting.test.ts` (new) | 4 passed |
| `tests/edge-functions/_shared/leadPipeline/` | 430 passed |
| Frontend hand-off tests (Deno) | 13 passed |
| `deno check`: lead-pipeline, pilot-chat, lisa-monitor, provider-discovery, run-agent | all OK |

### 4.1 Full suite

- Before these fixes, on the merged tree: 6 clock failures (G3).
- After the first pass: 11,053 passed and 1 failed (`async-start-dropped`, caused by my refusal change; fixed as described in 3.2).
- Final run: 11,054 passed, 0 failed (2m21s).

### 4.2 Workflows exercised end to end through pilot-chat

Only the network is faked; $0; no function or provider was called (asserted).

1. A D1-shaped workspace:
   - LISA events, hand-off leads linked by plan, and ATLAS verdicts of qualified, pending and rejected;
   - the question "recommend the three best to approach";
   - result: verification-first order, the cards in the prompt, a correct three-part answer passes with no regeneration.
2. The same workspace with an answer that has no "why now" or "next step", twice:
   - ORION's correct order is kept and the stored cards are appended;
   - the rejected company never gets a card.
3. **Isolation:** another workspace's verified lead, its signal and its Brain goal are in the same tables. None of them reaches this workspace's cards (the fake REST layer applies `eq` filters).
4. **Permissions:** a user who is not a member gets no evidence, no ranked list and no cards.

### 4.3 Evidence integrity

- Every `[E#]` on a card points into the turn's own sample; a trigger outside the sample is named without an `[E#]`.
- No card says "qualified" or that a company is a "strong fit". Eligibility is ATLAS's stored verdict; product fit stays "not assessed (M2)".

### 4.4 Shared memory and agent hand-offs

Covered by suites that already exist and that pass on this tree:
- LISA → ATLAS structured target (`namedCompanyQualification`, D1–D5, H1–H5);
- ORION memory offers (`orionMemoryOffer`);
- Brain proposals and memory model;
- frontend hand-off flows (13).

The cards add one new read of shared memory (Brain goals and exclusions). It goes through the same membership-checked retrieval.

## 5. Remaining implementation (priority order)

1. **Wire D2** into ORION's product-fit line (G4). This needs:
   - the M-1 migration on Brain TEST;
   - an adapter from stored `company_verification` checks, LISA signals and people to `CompanyAssessmentInput`.
   The cards are built so D2 can replace the eligibility line without changing the checker.
2. **Dashboard** (G5): show `orion_ranked_list.recommendations` cards in the daily brief / ORION panel.
3. **Hosted acceptance** of the cards on Brain TEST (deploy pilot-chat). This needs approval.
4. **Merge plan:** four unmerged lines on `launch/hardening` that hosted already depends on. Recommend merging `claude/product-intelligence` (or its parts in order) after review.

## 6. Account 2 dependencies

- **D2 adapter inputs.** Account 2 owns `commercial/*`. Account 1 can supply:
  - `criteria` from `criteriaStrength` over the Brain;
  - `checks` from `company_verification`;
  - `signals` as the card's `WhyNow` shape (id, kind, event_date, date_basis, verification).

  Please confirm the `SignalIn` mapping, and say whether `buyer_personas` comes from the Brain profile or from M2.
- **Structured target:** please confirm that `qualification_target.basis` keeps the values `linked_account` / `company_site` (used as the identity basis) and that an unproven domain stays an alias.
- **Branch base:** please rebase or merge D1 work onto a tree that contains `6c93d839` (this branch does), so the deployed lead-pipeline v25 has a source branch.
- **Refusal wording:** the run sheet should now record `stopped` verbatim; it carries the cause.

## 7. Blockers that need live Apify access

1. **The AmericanMaid refusal cause.** The new `failureNote` will record it on the next run. It cannot be learned offline.
2. **Actor output shapes:**
   - `searches` output of the company-record actor;
   - the job, post and decision-maker actors against current builds.
   Fixtures are synthetic.
3. **Live identity resolution** of named companies (ambiguity and not-found rates).
4. **Decision-makers** (`accountDecisionMakers`, paid, owner/admin): the "find the buyer" next step cannot be accepted end to end without it.
5. **Real trigger dates.** "Why now" quality depends on how often LISA sources report a date; this can be measured only on live discovery.
