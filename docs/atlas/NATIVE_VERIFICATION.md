# Native ATLAS verification of existing leads

`lead-pipeline` actions `verify_plan` / `verify_run` (`_shared/leadPipeline/verifyService.ts`,
`verifyExisting.ts`). They verify companies that ATLAS has already discovered. They never search for new
companies, never buy LeadOcean records and never call Firecrawl.

## Flow

1. Choose the companies to verify:
   - `selection.plan_id`: the companies from one previous discovery (this is what the chat card sends);
   - `lead_ids` or `account_ids`: the Lead Library's Verify actions (at most 25);
   - `pending_batch.limit`: the newest pending companies from the latest discovery.
2. `verify_plan` (free). It:
   - loads the workspace's own `lead_pipeline` leads;
   - re-reads the discovery's original request against the CURRENT Company Brain and builds the criteria;
   - finds each company's open gaps;
   - reuses valid stored or cached evidence, judged with per-fact freshness windows (identity and HQ 365 days, size 90, industry and business model 180);
   - plans what to buy and gives the worst-case cost. It needs a workspace Apify key and the owner's spending limits (defaults: Apify $0.25, model $0.10).
   - It returns a signed approval. The approval is bound to the workspace, the exact lead IDs, the criteria hash, the steps and the limits, and expires after 24 hours.
3. The owner approves in the card.
4. `verify_run` (admin or owner only). Before anything is bought, it checks the approval again: it refuses the run if the Company Brain changed, the criteria changed, the discovery changed, the hash was tampered with or the workspace differs. Then it:
   - reads the LinkedIn company record (identity, HQ, size, declared industry);
   - reads the official website (up to 3 pages), only for companies whose identity matched;
   - runs a grounded model reading of who the company sells to;
   - applies the shared engine: geography, size, industry and exclusions;
   - writes the verdict, the status and the evidence together.

   Apify calls go through the provider ledger with idempotency keys. Replaying an approval, or calling
   again after a 202, adopts the earlier run and never buys again.

## Evidence rules

| Fact | Status |
|---|---|
| LeadOcean label | provider-reported (never decides an exclusion) |
| Industry on the identity-matched LinkedIn record | source-backed |
| LinkedIn industry plus an agreeing grounded website | corroborated |
| LinkedIn and website disagree | contested → pending review |
| Website says the company sells mainly to consumers | consumer-retail exclusion fails → rejected |
| Mixed audience | pending, until evidence shows the primary audience |
| Generic label ("Manufacturing") | cannot pass an exclusion → unknown |
| Identity conflict (the record names another website) | pending; the website is not read |

An exclusion passes only on the company's own words or its declared LinkedIn industry. The reason then
reads "…; not an exhaustive check". A crypto screen therefore says what it read, and never claims that
the company was screened comprehensively.

## Persistence

All writes are updates, scoped by `workspace_id` and `id`, and each must change exactly one row. Lead,
account and contact IDs never change. The results are stored as follows:

- the verification at `lead_candidates.raw.agentory_pipeline.company_verification`;
- the qualification at `raw.agentory_pipeline.qualification` and `statuses.qualification`;
- the lead status, which follows the verdict (new / qualified / rejected only; a person's own status is never changed);
- the facts at `accounts.raw.agentory_pipeline.company_facts`, merged fact by fact, where the stronger status wins.

A later discovery does not override a verification that is still fresh (the record was read within the
last 90 days). A failed or empty reading never replaces a valid earlier one.

## Switches

`LEAD_PIPELINE_VERIFY_ENABLED=enabled` (lead-pipeline and pilot-chat), together with the existing
`LEAD_PIPELINE_ENABLED` and `LEAD_PIPELINE_WORKSPACES`. The cross-run cache (`discovery_evidence_cache`,
held migration) is optional. Even without it, evidence stored on the lead makes a second plan cost $0
while that evidence is valid.
