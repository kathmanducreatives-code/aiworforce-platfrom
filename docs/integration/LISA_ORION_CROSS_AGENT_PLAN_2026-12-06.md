# Brain TEST: LISA real scan, ORION intelligence, ATLAS free verification path and cross-agent workflow (2026-12-06)

**Status: prepared, NOT deployed, nothing configured or run.** Brain TEST `jekgwafobrzamoupehnn` and Northwind
`b808bdab-224a-4dff-84e1-35273cd2b2d7` only. Production is untouched. Every block needs the owner's approval.

**Deploy commit:** the tip of `claude/brain-v2-integration` that contains this document, written `<SHA>` below.
Get it with `git rev-parse origin/claude/brain-v2-integration`. It contains:

| Commit | What |
|---|---|
| `a27575f6` | **LISA yield fix**: real news headlines now produce events; per-query and per-hit diagnostics |
| `9f093746` | Native ATLAS verification (verify_plan / verify_run), chat intent, Lead Library Verify actions |
| tip | ORION: verification-aware ATLAS leads, LISA↔ATLAS company matching, agent coordination steps; scan diagnostics SQL |

## 1. What the LISA fix changes (`a27575f6`)

Northwind's first real scan sent 5 Firecrawl queries and stored 0 events, because every hit was dropped as `no_company`:

- The subject regex was case-sensitive. It needed a lowercase verb directly after the company name, so Title Case
  headlines ("Acme Breaks Ground…", "… To Invest …"), "Corp." names and wire datelines ("DAYTON, Ohio —") never matched.
- **Fix:**
  - case-insensitive event verbs, with the company name taken from the run of words before the verb;
  - datelines and adverbs stripped; generic or descriptive names ("A manufacturer") rejected;
  - the whole snippet lead also tried;
  - expansion phrases added: "plans a new", "adds a new", "unveils plans";
  - the location may come from another sentence of the same hit.
- **Diagnostics, no migration:** every pass now records `counts.queries` (the exact query, raw hits, error) and
  `counts.funnel` (up to 60 raw hits: title, URL, date, detected company, outcome).
- **Unchanged:** relevance never requires employee count, buyer role or product fit. Verification still requires ≥ 2
  independent publishers to count as corroborated.

## 2. Deploy (after approval)

```bash
cd ~/agentory-brain-test && git fetch origin && git checkout --detach <SHA> && npm ci
```
Preflight. Note the builds currently reported; they are the rollback targets:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test diagnose
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref <SHA> --confirm jekgwafobrzamoupehnn lisa-monitor daily-brief pilot-chat lead-pipeline
```
Turn on ATLAS's free verification path. It only plans; a run needs a workspace Apify key, which Northwind does not have:
```bash
cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets set --project-ref jekgwafobrzamoupehnn LEAD_PIPELINE_VERIFY_ENABLED=enabled
```
Frontend: `scripts/test-env/brain-test ui --discovery` from the same checkout.

Rollback: re-run `deploy-fn` with the build `diagnose` reported, and `supabase secrets unset LEAD_PIPELINE_VERIFY_ENABLED`.
No migration is involved.

## 3. LISA: one real scan (≤ $1, approval: "run the LISA scan once")

**Check before the scan (read-only):** caps `LISA_RUN_MAX_REQUESTS=12`, `LISA_RUN_MAX_USD=1.00`, `LISA_RUN_MAX_CANDIDATES=30`;
Northwind is in `LISA_PROVIDER_WORKSPACES`; `LISA_V2_SCHEDULE_ENABLED` is not set; credits ≥ 1:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --plans
```

**Prompt.** Until the root-level routing (`docs/architecture/WORKFORCE_ROUTING_2026-12-07.md`) is deployed, use the
Signals page → LISA panel → **Watch** chip. Watch always produces the monitoring draft. After that deploy, the same
text works in chat with or without @LISA, because the meaning (a scan for new events) decides:

> Prepare a one-time scan of US manufacturing companies for new plants and facilities, capacity expansion,
> funding rounds and hiring announcements in the last 90 days. Run it once only.

Expected reply: "Draft monitoring plan saved — nothing is running", with a one-time frequency. Then, on the Signals
page → Monitoring plans: **Approve**, and then **Run once** (the paid step, ≤ $1 cap).

Expected plan: deterministic, from the Company Brain (industry Manufacturing, geography United States). Five queries:
- expansion ×3: new plant or facility; distribution centre or warehouse opening; production capacity expansion;
- funding ×1;
- hiring ×1 (news only; job postings need Apify and are not collected).

Firecrawl news + web, about 20 credits, about $0.10 at the worst documented rate, inside the 12-request / 30-candidate /
$1 caps. Approve the plan, then press **Run once**. If the Brain's ICP names two industries, funding and hiring get one
query each per industry (7 queries, still under the caps).

Technology buying triggers (ERP/WMS selection, automation) have a collector, but the plan-to-watch mapping
(`lisa/orchestrator.ts` `categoriesFrom`) does not request it yet. That is a one-line follow-up after this scan, not
needed for it.

### Measuring the result (read-only)
```bash
cd ~/agentory-brain-test && AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -f scripts/test-project/brain-test/lisa-last-scan-diagnostics.sql
```
| Measure | Where |
|---|---|
| Provider requests, credits, errors | `lisa_scan_runs`: `provider_calls`, `credits`, `provider_errors`, `budget_refused` |
| Raw results per query | `counts.queries[*].hits` / `error` (exact query text) |
| Extracted candidates → events | `counts.hits → observations → events → new` |
| Rejection reasons | `counts.dropped` (by rule) and the per-hit `funnel` outcome: `no_company`, `stale`, `generic_name`, `duplicate`, … |
| Useful verified signals | the last section: `useful = true` (corroborated / self-reported / provider-structured, sourced, active, not a fixture), the same rule ORION uses before raising a signal |

**Result labels:**
- **Pass:** ≥ 1 useful signal.
- **Weak:** events stored, but all single-source. Re-run later; corroboration needs a second publisher.
- **Fail:** 0 events. The funnel shows the exact headlines and why each was dropped; send that output and the next fix is precise.

## 4. ORION: what changed and how to check it

ORION already has a deterministic, evidence-backed brief: `executiveBriefContext.ts` reads the data,
`executiveBrief.ts` synthesizes it, and `daily-brief` serves it to chat and the dashboard. It ranks with the Company
Brain's goals, exclusions and decisions, cites the rows it read, and never raises a single-source, stale, unsourced or
fixture signal. This commit closes three gaps:

1. **ATLAS leads are no longer presented as qualified on trust.** ORION now reads each discovery lead's verification
   verdict (not the whole raw row).
   - Unverified leads read "not verified yet: its company facts are provider-reported" and get low confidence.
   - Their next step is "ask ATLAS to plan a verification".
   - The summary says "10 leads (0 verified, 10 awaiting verification)"; it used to say "10 qualified leads".
2. **LISA signals connect to ATLAS leads.** A market signal names a company but has no account. It now backs the
   lead with the same normalized company name (for example "Harbor Fabrication" and "Harbor Fabrication Inc.").
3. **Recommendations name the agent that does the next step.** Each carries its evidence and opens the place where
   that agent's own approval gate lives:
   - "Ask ATLAS to verify N discovery leads";
   - "Ask ATLAS to research <company>" (only when the company is not already in the Library);
   - "Ask LYRA to draft a post on <signal>" (Turn into post on the Signals page; a draft, never published).

**Check:** in Northwind chat, "@ORION brief me on this week". Or open the dashboard brief.

## 5. Cross-agent workflow (product-native, nothing new to install)

| Step | Where | Spend |
|---|---|---|
| Company Brain: goals, ICP, exclusions | Company Brain page (existing) | none |
| LISA discovers real market signals | §3 scan | Firecrawl, ≤ $1 cap (≈ $0.14) |
| ORION analyses and prioritises | "@ORION brief me on this week" → priorities, sourced market changes, coordinated next steps | platform model wording only |
| ATLAS: a company already in the Library | Lead drawer → **Verify company**, or "@ATLAS Verify the ten companies from my previous discovery." → free plan; **blocked: Apify not connected**, with connection instructions | none (one interpretation model call) |
| ATLAS: a new company from a signal | "@ATLAS research <company>" → mission preview card. **Do not press Start**: Start is the paid step | none until Start |
| LYRA drafts content | Signals page → the signal → **Turn into post** → a `content_item` draft carrying `source_signal_id` | platform model only |

The `agent-collaboration` handoff ledger (proposals approved in one place) is the richer version of this, and it
already exists. It needs held migration `20261112120000_agent_collaboration.sql`, a deploy that `deploy-fn` does not
manage, and `AGENT_COLLAB_ENABLED` + `LISA_V2_ENABLED`. It is not required for this demonstration; enable it only by
a separate decision.

## 6. ATLAS free-path acceptance (no paid calls)

1. Chat: "@ATLAS Verify the ten companies from my previous discovery." Expect:
   - an ATLAS reply naming discovery `b7fad9b1…` and 10 companies;
   - "I will not search for new companies";
   - the verification card shows companies, gaps (exclusions open), LeadOcean 0, Firecrawl 0;
   - status **blocked**: "Apify is not connected for this workspace: connect your own Apify key in Integrations → Lead data providers";
   - no approval button.
2. Lead Library: select 3 companies → **Verify** → the same plan for those 3. In a lead drawer, **Verify company** → a plan for 1.
3. "Find 10 new manufacturers and verify them" is NOT treated as verification. It goes to the normal discovery card,
   which spends nothing without Start.
4. Afterwards, `provider_usage_ledger` has no new rows for Northwind:
   ```sql
   select provider, count(*) from provider_usage_ledger where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and created_at > now() - interval '1 day' group by 1;
   ```
   The leads' `updated_at` is unchanged.

## 7. Genuine blockers

- **Owner approvals:** the §2 deploy, the §2 secret and the §3 live scan.
- **Apify:** ATLAS's paid verification run and LISA's job-postings hiring source wait for the Apify account.
  LISA's hiring news still works through Firecrawl.
- **Brain TEST access:** this session cannot read Brain TEST's database or functions. Builds, secrets, credits and
  scan results are confirmed only by the commands above.
- **Free planning:** `verify_plan` makes one platform model call to re-read the original discovery request
  (≈ $0.01, platform OpenAI key). No provider spend.
