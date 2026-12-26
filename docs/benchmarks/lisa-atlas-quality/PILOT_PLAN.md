# ATLAS live pilot: one company, then three

**Status: stage 1 approved and tried on 2026-12-26; blocked by Apify billing, $0 of Apify spent. Stages 2 and 3 not approved.** Each stage needs its own approval. Brain TEST only.

## Recommendation

Verify companies that are already saved. It needs no deployment and no flag change, buys no contacts and costs less than discovery. Test discovery only after both stages pass.

## Stages

| | Stage 1: one saved company | Stage 2: three saved companies | Stage 3: discover one new company |
|---|---|---|---|
| Purpose | Prove identity, facts and verdict on one real record | Prove that right and wrong companies are told apart | Prove search, record and website together |
| Company | Wisconsin Aluminum Foundry (`wafco.com`, about 143 employees stored) | Marmon Industrial Energy & Infrastructure (`marmoniei.com`), Swansons Welding & Fabrication (`swansonswelding.com`), Duke Cannon Supply Co (`dukecannon.com`) | US manufacturing, 11-200 employees, asked for 1 |
| Apify worst case | **$0.01739** | **$0.02539** | **$0.02639** |
| Model, estimate | $0.01 | $0.03 | $0.02 |
| Limit to approve | $0.03 Apify, $0.01 model | $0.04 Apify, $0.03 model | $0.04 Apify, $0.02 model |
| LeadOcean, Firecrawl, contacts | 0 | 0 | 0 |
| Needs deployment | No | No | Yes, this branch |
| Needs flags | No | No | `LEAD_PIPELINE_COMPANY_SEARCH`, `LEAD_PIPELINE_TWO_SOURCE_INDUSTRY`, `LEAD_PIPELINE_BUSINESS_MODEL_CHECK` |

Stages 1 and 2 together cost at most **$0.04278 of Apify** plus about $0.04 of model use. Discovering three companies instead of one has a worst case of $0.05039 of Apify and about $0.05 of model use.

Apify figures come from the real planner and are tested. Discovery buys twice the number asked for, because some fail. The model figures are estimates and exclude the call that reads the original request when planning.

## Before starting

0. The Apify account has no overdue invoice. Apify refuses every run while one is open.
1. The owner approves the stage, its companies and its limits.
2. The owner writes down the expected verdict for each company first, from its website. Agentory's answer is not shown until then.
3. Record provider and model spend, the four saved leads and the switch list.
4. The plan shown in the app names exactly these companies, no contact step, and a cost at or under the table. Otherwise stop.

**Model budget:** website reading in the lead pipeline is not counted by the $0.25 monthly model ceiling. It has its own limit per plan. The pilot would work while that ceiling is full, so approve the model limit knowingly.

## Expected answers to confirm by hand

| Company | Why it was chosen |
|---|---|
| Wisconsin Aluminum Foundry | First thought a clear fit. Checked before the run: probably too large |
| Swansons Welding & Fabrication | Small fabricator near the lower size limit |
| Marmon Industrial Energy & Infrastructure | Part of a large group, so size and identity need care |
| Duke Cannon Supply Co | Appears to sell to consumers, which Northwind excludes |

These are reasons for choosing them, not verified facts.

### Stage 1 expected answer, written before the run (2026-12-26)

| Fact | Expected | Source |
|---|---|---|
| Identity | Wisconsin Aluminum Foundry, `wafco.com`, Manitowoc | Its own website |
| Country | United States | Its own website |
| Industry | Manufacturing: aluminium and bronze castings | Its own website |
| Customers | Businesses, not consumers | Its own website |
| Size | About 900 to 1,100 employees, over the 200 limit. Stored value: 143 | Built In, AL Circle, LeadIQ. They disagree, none is the company itself |
| **Verdict** | **Not qualified.** Rejected or pending on size are both acceptable. "Qualified" is a failure | |

### Stage 1 result, 2026-12-26 14:57 UTC

| | |
|---|---|
| Outcome | **Not completed.** The company stayed pending. No quality result |
| Cause | Apify refused the first purchase: 403, "Too many outstanding invoices" |
| Apify spend | $0. The $0.00405 reservation was released |
| Website and model reading | Skipped, because identity was not proven |
| Retried | Once, after the owner reported payment. See below |
| Saved data | The lead now records the failed check. Its stored facts and verdict did not change |

**Second attempt, 15:01 UTC, after the owner reported the invoices paid:** same plan, same refusal, $0 of Apify spent, reservation released. Not retried again. The connected key was on Apify's FREE plan when it was added on 2026-12-19. Either the payment has not cleared, or it went to a different Apify account.

What worked: the plan named one company, stayed under the limit, bought no contacts, released the reservation and did not guess a verdict.

Faults to fix later:
- The screen says only "company records: refused". The real reason is stored but not shown.
- The app always asks to approve $0.25 Apify and $0.10 model. The lower limit for this run needed a temporary local edit, since undone. The screen should offer a limit close to the estimate.
- The app does not show which Apify account a key belongs to, so a billing problem is hard to trace.
- A second attempt replaces the first attempt's released reservation in the ledger. Nothing was charged, but the first row (`88c12839`) is gone.

## Pass

- Every company page and website belongs to the right company: 100%.
- No wrong company is "qualified" and no right one is "rejected". "Pending" is acceptable only with the missing fact named.
- Duke Cannon is not qualified. If it is rejected, the reason quotes its own website.
- Every size, country, industry and exclusion result opens to a source.
- An industry supported only by a provider's label is not reported as proven.
- Settled spend is at or under the limit, with no uncertain charge and no repeat purchase.
- No contact is bought, and nothing is sent.
- **Stage 3 also:** the industry needs both the company record and the website, and zero qualified is a valid result.

## Stop at once

- The plan shows a contact, LeadOcean or a cost above the limit.
- A result is attached to the wrong company.
- A charge has no receipt, or the same purchase starts twice.
- Any error after money was spent. Do not retry; read the ledger first.

## Undo

Stages 1 and 2 add verification results to saved leads. Earlier evidence and spend records stay. There is nothing to redeploy. Stage 3 is undone by unsetting its three switches and redeploying `857740db`.
