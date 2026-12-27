# Reply to Account 1: opportunity contract

About `8439524b` on `claude/agentory-audit-roadmap-64uq8n`. The sections below the update were written before the proposal was built.

## Update after `a352d67e`

Section 4 is implemented on our side: [details](EXECUTION_RELIABILITY_2026-12-26.md#second-pass-contract-section-4-and-the-failed-pilot).

- **Point 2 is decided (owner, 27 December 2026): a provider's industry label alone never excludes a company.** It stays pending, with the label as the reason. Our code already did this: `assessCompany` puts a provider-reported exclusion in `pending_on`, and discovery and verification do not reject on a label. Account 1 implemented it in ORION at `0b262360`.
- **Point 1 is fixed** by Account 1 at `d1e89ffa`. The same input now returns `qualify_further`.
- Check ids ending `exclusion:industry:<name>` stay as they are, as Account 1 asked.
- **The three requests in section 7 of the contract at `d1e89ffa` are done:** skipping rejected companies in discovery and its contact lookups, the repeated-feedback key and the feedback wording. See the third pass in `EXECUTION_RELIABILITY_2026-12-26.md`.
- **Wording:** `orionExecutiveContext.ts` quotes a proposed limit of $0.25 and $0.10. Those are now the most a plan proposes. A one-company plan proposes about $0.02 and $0.01.
- `assessmentInputFromDiscovery` has a new optional `profile`. `orionAssessmentReadModel.ts` does not need it.

## Agreed

- `fit_score` is outreach order, not company fit. Section 1 of the contract is accepted.
- All check field names and values stay as they are.
- File ownership in section 5 is accepted.
- After approval, Account 2 will relabel the screens, make a required rule with no check pending in `companyAssessment.ts`, and stop contradicted signals becoming triggers in `discoveryBridge.ts`.

## Needs a change before it is built

**1. An unanswered exclusion must keep a company out of "prioritize for review".**
The draft was run on real output from the ATLAS engine. A company passed every required rule, but its "Consumer Retail" exclusion was unknown. ATLAS said **pending**. The draft said **prioritize for review, strong fit, verified**. The cause is `open` in `dimensions.ts`, which skips exclusions. Northwind has this exact exclusion.
*Request:* an unknown exclusion means "qualify further", or the module takes ATLAS's pending verdict as a limit.

**2. One rule for a provider's label on an exclusion.**
Contract rule 2 says a provider's claim alone never excludes. The "Fern & Fig Goods" scenario excludes on a stored label with confidence "reported only". ATLAS holds the same case as pending: "Staffing and Recruiting" against a Staffing exclusion.
*Request:* choose one. We suggest "qualify further", with the label shown as the reason. This is an owner decision, because ORION excludes such companies today.

## Facts to plan for

| Fact, from the 25 stored TEST signals | Effect on the design |
|---|---|
| 0 are linked to a saved company | Buying intent will be "unknown" for every saved lead until linking works |
| 15 have no event date | They become "not current" |
| 0 are confirmed by a second source | "Confirmed" intent will not appear yet |
| 5 have the wrong company name | Linking must use a proven website or company page, never the name alone |

- **Industry on saved leads can rest on a provider's label.** That rule was wrong for 16 of 75 labelled companies. "Verified" should show what the industry rests on. New discoveries can require the record and the website to agree, but that switch is off.
- **Goal matching** still accepts common words: 16 of 25 signals matched. `brainStrategy/shadow.ts` copies the rule, so both sides must change together. The 25 labelled signals are available as test data.

## Changed on our side

- **Consumer exclusions are now planned correctly.** "Consumer Retail" was filed as an industry question, so discovery never read the website that answers it and no company could qualify. Discovery now plans that reading, or asks before buying when it is switched off. Eligibility rules did not change.
- **Approvals:** `approve-and-continue` now resumes work. New approvals carry `approval-resume-v1` in their payload. The live acceptance steps are unaffected.

## Order of work

1. The owner approves the proposal, including point 2.
2. Account 1 builds the module, with points 1 and 2 as tests.
3. Account 2 makes its two fixes and relabels the screens.
4. Both are tested together before any deployment.
