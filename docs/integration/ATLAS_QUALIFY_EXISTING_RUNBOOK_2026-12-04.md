# ATLAS · qualify the existing ten Northwind companies (runbook + handoff, 2026-12-04)

**Goal:** qualified real companies. Qualify the 10 LeadOcean companies already stored. Do not source new ones.

**Path:** a bounded operator script on the owner's Mac. No deploy, no new discovery, and nothing written to
the database until you apply a reviewed SQL file. Production is untouched.

## Reconciliation (ATLAS review ↔ shared research evaluation)

| Question | Decision |
|---|---|
| Identity, HQ, employee size | **Apify company record** (`harvestapi/linkedin-company`, $0.004/company). It is the only source the authority rules accept as proof of these. |
| Business model, website, buying triggers | **Firecrawl** reads the company's own pages (home, /about, /customers). The existing grounder (`modelGrounder`, gpt-5.6-luna) quotes them. Firecrawl news search finds trigger *candidates*: timing hints, never proof. |
| Qualification engine | One engine: `qualifyCompany → evaluateEligibility`, the same one lead-pipeline runs. The script adds no engine. It only feeds evidence in. |
| Website evidence for an unproven company | Refused. Pages are read only for companies whose record **proved** identity (domain or LinkedIn match). A record naming a different website is a conflict: nothing from it is used, and the company stays pending. |

The ATLAS review file (`ATLAS_FIRST_REAL_DISCOVERY_REVIEW_AND_QUALIFICATION_PLAN_2026-12-04.md`) is not in the
repository. This runbook follows its findings as relayed by the owner.

## Defects fixed (shared code; covered by tests)

1. **Generic "Manufacturing" no longer passes a Consumer Retail exclusion.** A generic sector label returns `unknown`.
   The company's own pages decide:
   - consumer → **excluded**, even when the company makes its own products;
   - business customers, accepted by the grounder → pass;
   - mixed, contradicted or not strong enough → **review** (`unknown`).
2. **Person location is kept apart from company HQ.** The contact's location is stored on the contact as `provider_reported`. It is never used as the account's HQ.
3. **Managing Director / CEO is classified `chief_executive`, not founder.** Founder titles still classify as founder.
4. **Identity is checked before any website evidence is attached** (above).
5. **Each company fact carries a status:** `verified` (company record with proven identity), `provider_reported`, or `unknown`.

Code: `candidateEligibility.ts`, `decisionMaker/roleFamily.ts`, `leadPipeline/{pipeline,multiProvider,projection}.ts`.
Tests: `firstRealBatchDefects.test.ts`, `qualifyExistingOperator.test.ts`. The deployed lead-pipeline does not have these fixes
until the owner approves a Brain TEST redeploy. The script runs them locally.

## Two separate spending scopes

| Scope | What | Hard cap (refused above) | Expected |
|---|---|---|---|
| 1 · Apify | Company record for every lead with a LinkedIn company URL, in one batched run | **$0.50** | about $0.04 |
| 2 · Firecrawl + model | ≤3 pages per proven company, one grounding call each, one news search each | **$2.00** | about $0.30–0.60 at $0.01/credit |

Each scope runs as its own command, with its own key and its own cap. The cap is checked before every page, search and model call.
A scope that already ran refuses to run again unless you pass `--force`. Nothing else spends.

## Commands (owner's Mac, repo root)

Get the code:

```bash
git fetch origin claude/brain-v2-integration && git checkout claude/brain-v2-integration && git pull --ff-only
```

Work folder (outside the repo, so nothing gets committed):

```bash
export Q="$HOME/atlas-qualify-$(date +%Y%m%d)" && mkdir -p "$Q"
```

**0 · Export the ten leads (read-only):**

```bash
scripts/test-env/agentory-test-env run -- psql -w -qAt "$TEST_DB_URL" -f scripts/test-project/brain-test/qualify-existing/export-leads.sql > "$Q/leads.json"
```

```bash
python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(len(d),'leads;', sum(1 for x in d if x['linkedin_url']),'with LinkedIn;', sorted({c['criterion_id'] for x in d for c in x['stored_checks']}))" "$Q/leads.json"
```

The last list shows the criterion IDs the leads were checked against. If any are missing from
`scripts/test-project/brain-test/qualify-existing/northwind-criteria.json`, step 3 stops and prints the entry to add.
Fill in its value from the Company Brain ICP.

**Scoped keys.** Create a new key for this run in each dashboard, with the narrowest scope available:
- **Apify:** Settings → API & Integrations → new token with *limited permissions*, allowed to run only the actor `harvestapi/linkedin-company`.
- **Firecrawl:** a new API key. Delete it after the run.
- **OpenAI:** a new key in a project with a monthly budget of about $2. Model access only.

Keys are typed into the terminal, never into chat or files:

```bash
read -rs APIFY_API_TOKEN && export APIFY_API_TOKEN
```

**1 · Apify scope (cap $0.50):**

```bash
deno run --allow-read --allow-write --allow-env --allow-net=api.apify.com scripts/test-project/brain-test/qualify-existing/qualify.ts apify --dir "$Q" --max-usd 0.50
```

```bash
unset APIFY_API_TOKEN
```

**2 · Firecrawl + model scope (cap $2):**

```bash
read -rs FIRECRAWL_API_KEY && export FIRECRAWL_API_KEY
```

```bash
read -rs OPENAI_API_KEY && export OPENAI_API_KEY
```

Optional: set your plan's real price per Firecrawl credit. The default of $0.01 is conservative, so it stops early rather than late:

```bash
export FIRECRAWL_USD_PER_CREDIT=0.01
```

```bash
deno run --allow-read --allow-write --allow-env --allow-net=api.firecrawl.dev,api.openai.com scripts/test-project/brain-test/qualify-existing/qualify.ts research --dir "$Q" --max-usd 2
```

```bash
unset FIRECRAWL_API_KEY OPENAI_API_KEY
```

`--include-unproven` reads the websites of companies without a proven record. These reads are review-only and never admitted.
`--no-triggers` skips the news search.

**3 · Qualify (no spend, no network):**

```bash
deno run --allow-read --allow-write scripts/test-project/brain-test/qualify-existing/qualify.ts qualify --dir "$Q"
```

This writes three files:
- `$Q/report.md`: one row per company with identity, HQ, size, business model (quote), verdict and open gaps;
- `$Q/qualified.json`: the full checks and evidence;
- `$Q/apply.sql`: updates only, scoped to Northwind, existing rows only.

**4 · Inspect, then apply (TEST only):**

```bash
cat "$Q/report.md"
```

```bash
grep -c "^update" "$Q/apply.sql"
```

```bash
scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -f "$Q/apply.sql"
```

```bash
scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -f scripts/test-project/brain-test/atlas-pending-leads-evidence.sql
```

`apply.sql` does three things:
- writes the shared engine's verdict into `lead_candidates.raw.agentory_pipeline` (`qualification`, `statuses.qualification`, `operator_qualification`);
- sets `status = 'qualified'` for eligible companies only;
- adds `company_facts` with per-fact status to the account.

Contacts are not touched. No outreach, enrichment or scheduling is triggered.

## What to expect honestly

- A company with **no LinkedIn company URL** gets no record. Its identity stays unproven, its site is not read, and it stays pending.
- **Industry**, beyond the business-model screen, is shown as the record's self-declared label. If the ICP has a hard
  industry criterion, the leads stay pending on it until the owner approves the proposed LinkedIn self-declared industry rule.
- Spend: Apify reports the worst case for the items bought, because run-sync returns no charge. Firecrawl and the model are metered per call
  (`$Q/research.json` → `meter`).

## Handoff to ATLAS

1. After the run, ATLAS reads `$Q/report.md` and `qualified.json`. The owner shares them; they hold no secrets.
   Confirm each verdict against ATLAS's preliminary research (3 strong B2B, 1 size concern, 3 consumer, 3 unknown/mismatch).
2. Any disagreement goes to the engine's evidence, not to a hand edit of the verdict.
3. Follow-up, only if the run proves useful: fold the script's flow into lead-pipeline as a "verify held pending leads" action.
   It would use the same calls, the plan-hash approval and the ledger. Not needed to get these ten qualified.
