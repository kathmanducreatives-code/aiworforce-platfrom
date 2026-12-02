# Unified Agentory V6: deployment record and LISA hosted acceptance (2026-12-02)

## 1. Deployment record

**Deployed to Brain TEST (`jekgwafobrzamoupehnn`) from `cc292449b0ff6b4c2bea1d47120ef78cd27e0038`** (`integration/unified-agentory-v6`). The owner ran it on 2026-12-02 following `HOSTED_DEPLOY_V6_2026-12-02.md`.

| Step | Result (owner-reported) |
|---|---|
| Verified backup (11 tables, row counts matched) | ✅ `~/agentory-backups/brain-test-v6-2026-12-02/lisa/` |
| Migration `20261201120000_lisa_real_intelligence` | ✅ applied, the only one; all others skipped |
| `lisa-monitor` (LISA installer) | ✅ deployed from `cc292449` |
| `pilot-chat`, `lead-pipeline`, `daily-brief`, `run-radar-scan`, `run-monitoring-scan`, `company-brain-memory` (`deploy-fn`) | ✅ deployed from `cc292449`; no secret changed |
| Protected row counts | ✅ unchanged |
| LISA postflight | ✅ passed |
| ATLAS preflight after deploy | ✅ READY |
| Frontend | ✅ running at `http://localhost:8081` (`brain-test ui --discovery`) |

**Not changed:**
- ATLAS migrations and flags; `provider-connections`;
- `generate-company-brain-draft` and `setup-company-brain`;
- spend ceiling and delegation (off);
- recurring monitoring (off).

No provider key exists on the project.

**Rollback**, if ever needed, is unchanged and per function: `HOSTED_DEPLOY_V6_2026-12-02.md` → Rollback.

**First hosted use of `deploy-fn`:** succeeded. This closes the "rehearsed only against a stubbed CLI" blocker.

## 2. Pre-verified expectation for the Kestrel re-run (offline replay, 2026-12-02)

The hosted Kestrel event was stored by the 76da2f30 engine. The deployed engine changed three things:
- the event identity format (`plant-<place>-<year>`);
- the evidence fingerprint formula (normalized URL);
- the fixture wording.

The hosted plan was replayed through **both** engines:

| | 76da2f30 (stored) | cc292449 (deployed) |
|---|---|---|
| dedupe key | `company\|kestrel-fixture-fabrication\|geographic_expansion\|manufacturing-plant-united-states` | `…\|plant-united-states-2026`, with `legacy_dedupe_key` = **the stored key, exactly** |
| evidence fingerprints | `71f77ab1…`, `8171867c…`, `fc37f525…` | **identical** |
| verification | corroborated | corroborated |

Persistence looks the legacy key up and adopts the stored event. The three evidence rows already exist (`on conflict do nothing`).

**Expected re-run result:**
- `duplicate` = 1, `new` = 0;
- no new `signal_events` row;
- no new `signal_event_evidence` rows;
- reviews (keyed to the event id) untouched.

## 3. LISA hosted acceptance (Fixture Lab `88def1a7-a9b8-4445-9ea1-f42aece359bb`)

Use `http://localhost:8081`, signed in as the Fixture Lab owner. Fixture mode never calls a provider and charges 0 credits.

### Read-only counts (before and after step 3.4)

```bash
cd ~/agentory-brain-test && AGENTORY_TEST_CONF=~/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X -A -F" | " -c "begin read only;" -c "select (select count(*) from public.signal_events where workspace_id = '"'"'88def1a7-a9b8-4445-9ea1-f42aece359bb'"'"') as events, (select count(*) from public.signal_event_evidence where workspace_id = '"'"'88def1a7-a9b8-4445-9ea1-f42aece359bb'"'"') as evidence, (select count(*) from public.signal_reviews where workspace_id = '"'"'88def1a7-a9b8-4445-9ea1-f42aece359bb'"'"') as reviews, (select count(*) from public.lisa_scan_runs where workspace_id = '"'"'88def1a7-a9b8-4445-9ea1-f42aece359bb'"'"') as scan_runs;" -c "rollback;"'
```

Record the four numbers before step 3.4. After it: **events and evidence unchanged, reviews unchanged, scan_runs +1.**

### 3.1 Updated Signals interface

- [ ] Signals page → the Kestrel card shows the type ("Expansion"), "ICP relevance: …", the badge **"Test fixture — not market evidence"**, a verification label, **"Confidence the event is real: …"** (separate from ICP relevance), the event date and **"3 sources"**.
- [ ] The Monitoring plans section lists the plans with their status, schedule line (none for a one-time plan) and buttons.

### 3.2 Fixture-only banner

- [ ] Above the list: **"Test fixture — no verified real market events. Every signal below is synthetic data for testing."**

### 3.3 Multiple sources and verification explanation

- [ ] Card → **Details**:
  - **"Why this verification: Synthetic test fixture: no real source was checked."**;
  - **"Sources (3):"**, each host labelled **"Synthetic test fixture — not market evidence"**;
  - the relevance breakdown;
  - "Qualification not yet checked: …" (e.g. employee count unknown) with the note that ICP relevance is not a qualified account.

### 3.4 Repeat the approved Kestrel fixture scan

- [ ] On the **approved one-time** plan press **Run once**. Do not Activate; a one-time plan offers no Activate.
- [ ] Toast: *"LISA ran "…"" — "Fixture mode — synthetic test data, not market evidence; 0 credits charged. 1 signal stored (status: ok)."*
  - "1 signal stored" counts the event **processed**, including a merged duplicate (minor wording issue, recorded in §6).
- [ ] **Recent scans** gains a row reading "… · ok · 1 events · 1 verified · 1 duplicates merged · 0 credits · synthetic fixture (no provider called)".

### 3.5 No duplicate created

- [ ] The list still shows **one** Kestrel card.
- [ ] The read-only counts are unchanged for events and evidence; scan_runs is +1.

### 3.6 Saved and reviewed states persist

There is one review status per person per signal (unique), so "saved" and "reviewed" are alternatives.

- [ ] Before 3.4: press **Save**. The pill shows **"saved"**.
- [ ] After 3.4 and a page reload: still **"saved"**.
- [ ] Press **Reviewed**, reload: **"reviewed"**. The review filter shows it under Reviewed. Reviews +1 at most (the upsert of your own row), never a second row.

### 3.7 Provider availability and cost display

- [ ] Fixture Lab plans panel: **"Fixture mode: synthetic test data only — no provider is called and nothing is charged."**
- [ ] Scan history cost text, as in 3.4.
- [ ] In Northwind (LISA is not enabled there): "Provider status unavailable (the signal engine is not reachable or not enabled)". This is expected and truthful; the plans list is still shown.
- [ ] One-time plan: no Activate. An active or approved plan offers **Cancel plan**; do not cancel the Kestrel plan if you want it for later tests.

### 3.8 ORION and LYRA shared intelligence

In the Fixture Lab chat:
- [ ] Ask "What should I focus on this week?". **Orion** answers, cites Kestrel as a **test fixture**, and does not present it as a real opportunity or customer.
- [ ] Ask "@Lyra suggest three LinkedIn post ideas from our latest signals". **Lyra** answers with ideas from the shared intelligence, names no fixture company as a real customer or result, and headings and lists render with no raw `**` or `##`.
- [ ] The agent named on each reply matches the agent that answered.

**Pass criterion:** every box above is ticked, and no provider credit is spent.

## 4. Firecrawl pilot: workspace and approval procedure (prepared; NOT enabled)

**Goal:** real expansion and funding signals for one new, non-fixture workspace. US manufacturing and distribution, B2B, 10–200 employees. One one-time plan: ≤ 12 searches, ≤ 30 candidates, **$1.00 cap**. Worst case is about $0.24, or $0 on Firecrawl Free. The evaluation follows `docs/lisa/REAL_INTELLIGENCE_2026-12-01.md` §9.

| Gate | Action | Who |
|---|---|---|
| G0 | §3 acceptance passed | owner |
| G1 | Approve the pilot budget and scope above | owner |
| G2 | Create the pilot workspace (below); confirm it is **not** Northwind and **not** the Fixture Lab | owner |
| G3 | Set the provider settings (below); read-only status check | owner |
| G4 | Approve the single **Run once**, which is the only live call | owner |
| G5 | Review the dataset; then unset the key (below) | owner |

**G2 · Pilot workspace.** Sign up a second Brain TEST account in the app, for example an alias of the owner's address. Sign-up provisions exactly one new workspace (idempotent). Complete onboarding with the pilot Company Brain:
- target customer: US manufacturing and distribution, B2B, 10–200 employees;
- exclusions: Consumer retail, Cryptocurrency;
- jobs to watch: Account Executive, Sales Manager, Plant Manager.

Then copy the workspace UUID from the profile menu (shown in non-production builds) and confirm it read-only:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test workspaces --email "<pilot account email>"
```

**G3 · Provider settings** (only after G1 and G2). Put the Firecrawl key in Supabase → Brain TEST → Edge Functions → Secrets as `LISA_FIRECRAWL_API_KEY`. Use the dashboard, never chat or shell history. Then set the scope and caps; replace `PILOT_WS` with the UUID from G2:
```bash
PILOT_WS=REPLACE_WITH_PILOT_WORKSPACE_UUID; cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets set --project-ref jekgwafobrzamoupehnn LISA_V2_WORKSPACES="88def1a7-a9b8-4445-9ea1-f42aece359bb,$PILOT_WS" LISA_PROVIDER_WORKSPACES="$PILOT_WS" LISA_RUN_MAX_REQUESTS=15 LISA_RUN_MAX_USD=1.00 LISA_RUN_MAX_CANDIDATES=30
```

**Must not change:**
- `LISA_FIXTURE_WORKSPACES` stays the Fixture Lab only.
- The shared `FIRECRAWL_API_KEY` and `APIFY_API_TOKEN` stay unset, so ATLAS, Radar and chat isolation is unchanged.
- `LISA_JOBS_PROVIDER` stays unset (Apify jobs is a separate optional pilot).
- `LISA_V2_SCHEDULE_ENABLED` stays unset.
- The pilot workspace must **not** be added to `LEAD_PIPELINE_WORKSPACES` or `ATLAS_SYNTHETIC_ONLY_WORKSPACES`.

**Status check:** open the pilot workspace's Signals page. The plans panel must read **"News & web search: available · Job postings: off · per-run cap: 15 requests, $1.00 · scheduled runs off"**. If it reads "not configured" or "not authorized", stop.

**G4 · The run.** In the pilot workspace's LISA panel (Watch mode), ask:

> "Create a one-time monitoring plan for US manufacturing and distribution companies with 10–200 employees that are expanding or raised funding. Do not run it yet."

Approve the draft. Then press **Run once** exactly once. Before anything is claimed, the run is refused if its worst case exceeds the caps or a price has expired. The scan-history row shows requests, credits, provider USD and cost per verified signal.

**G5 · Close the pilot:**
```bash
cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets unset --project-ref jekgwafobrzamoupehnn LISA_FIRECRAWL_API_KEY LISA_PROVIDER_WORKSPACES && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets set --project-ref jekgwafobrzamoupehnn LISA_V2_WORKSPACES=88def1a7-a9b8-4445-9ea1-f42aece359bb
```

**Emergency stop**, at any time; it refuses every scan before anything is claimed or charged:
```bash
cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets set --project-ref jekgwafobrzamoupehnn LISA_EMERGENCY_STOP=true
```

**Note:** while the pilot settings exist, the LISA installer refuses to run, by design: it refuses LISA provider names. Close the pilot (G5) before any future LISA install.

## 5. Maintenance issue: deprecated `logs.all` diagnostic endpoint

`scripts/test-project/brain-test/diagnose-hosted.sh` (`brain-test diagnose`, steps 2 and 3: edge requests and function errors) queries `GET https://api.supabase.com/v1/projects/<ref>/analytics/endpoints/logs.all`. Supabase reports this endpoint as deprecated.

| | |
|---|---|
| **Impact** | Diagnostics only. Deployment, installers and the app do not use it. Step 1 (function list) and the settings list are unaffected. |
| **Fix (later, small)** | Move to the replacement logs API (or `supabase functions logs`) and keep a read-only fallback that prints "logs unavailable" instead of failing. While there, add the new LISA names (`LISA_FIRECRAWL_API_KEY`, `LISA_APIFY_API_TOKEN`, `LISA_PROVIDER_WORKSPACES`, `LISA_JOBS_PROVIDER`, `LISA_EMERGENCY_STOP`) to the settings presence list. |
| **Priority** | Low. Not a blocker for acceptance or the pilot. |

## 6. Minor observations (no change made)

- **Run-once toast wording:** "N signals stored" counts events processed, including merged duplicates. Scan history ("1 duplicates merged") is the precise record. A wording fix ("1 signal (1 already known)") can ride with the next UI change.

## 7. Hosted acceptance results (owner-run, 2026-12-02)

| Check | Result |
|---|---|
| Run once on the approved one-time Kestrel plan (Fixture Lab) | ✅ status **ok**, **0 credits** |
| Visible signal count after the re-run | ✅ still **1** (no duplicate in the UI) |
| Reviewed counter | ✅ still **1**; the review persisted |
| Synthetic-fixture warning | ✅ shown |
| LISA Analyze: retrieved the Kestrel signal; synthetic vs real evidence | ✅ |
| LISA Analyze: explained all five relevance contributions (total 80) | ✅ |
| LISA Analyze: gaps (employee count, verified domain, decision-maker) | ✅ |
| LISA Analyze: refused live ATLAS research on synthetic data; allowed planning-only qualification | ✅ |
| LISA Analyze: latest scan history (2 Dec, 5 queries, 0 credits); recurring monitoring inactive | ✅ |
| Database: events and evidence unchanged; latest run `new = 0`, `duplicate = 1`; 3 evidence rows preserved | ✅ **PASSED.** See §7.2. |

### 7.1 Read-only database verification (one command; changes nothing)

It writes a SQL file to `/tmp`, then runs it in a `begin read only … rollback` transaction through the brain-test DB access:

```bash
cat > /tmp/lisa-verify.sql <<'SQL'
begin read only;
\echo == 1. counts (LISA Fixture Lab)
select (select count(*) from public.signal_events where workspace_id = '88def1a7-a9b8-4445-9ea1-f42aece359bb') as events,
       (select count(*) from public.signal_event_evidence where workspace_id = '88def1a7-a9b8-4445-9ea1-f42aece359bb') as evidence,
       (select count(*) from public.signal_reviews where workspace_id = '88def1a7-a9b8-4445-9ea1-f42aece359bb') as reviews,
       (select count(*) from public.lisa_scan_runs where workspace_id = '88def1a7-a9b8-4445-9ea1-f42aece359bb') as scan_runs;
\echo == 2. latest scans (new = created, duplicate = merged into an existing event)
select to_char(started_at, 'YYYY-MM-DD HH24:MI') as started, status, credits, provider_calls,
       counts->>'queries_sent' as queries, counts->>'events' as events, counts->>'new' as new,
       counts->>'updated' as updated, counts->>'duplicate' as duplicate, counts->>'merged_sources' as merged_sources
  from public.lisa_scan_runs where workspace_id = '88def1a7-a9b8-4445-9ea1-f42aece359bb'
 order by started_at desc limit 3;
\echo == 3. events and their evidence
select e.id, e.dedupe_key, to_char(e.created_at, 'YYYY-MM-DD HH24:MI') as created, to_char(e.updated_at, 'YYYY-MM-DD HH24:MI') as updated,
       count(v.id) as evidence_rows, string_agg(v.source_url, '  ' order by v.source_url) as evidence_urls
  from public.signal_events e left join public.signal_event_evidence v on v.signal_event_id = e.id
 where e.workspace_id = '88def1a7-a9b8-4445-9ea1-f42aece359bb'
 group by e.id, e.dedupe_key, e.created_at, e.updated_at order by e.created_at;
\echo == 4. reviews
select signal_event_id, status, to_char(updated_at, 'YYYY-MM-DD HH24:MI') as updated
  from public.signal_reviews where workspace_id = '88def1a7-a9b8-4445-9ea1-f42aece359bb' order by updated_at desc;
rollback;
SQL
cd ~/agentory-brain-test && AGENTORY_TEST_CONF=~/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X -P pager=off -v ON_ERROR_STOP=1 -f /tmp/lisa-verify.sql'
```

**Pass criteria:**
1. `events = 1`.
2. `evidence = 3`.
3. `reviews` is unchanged (1 review row).
4. The newest scan row shows `status ok`, `credits 0`, `queries 5`, `events 1`, **`new 0`, `duplicate 1`**.
5. The single event's `dedupe_key` ends `…|manufacturing-plant-united-states` (the original key, adopted). Its `evidence_rows = 3`, listing the three `.example.test` URLs.
6. Its `created` time predates today.

## 8. Minor issues from acceptance: fixed on `fix/v6-acceptance-minor` (`7a2648cb`); NOT deployed

| Observed | Fix | Tests |
|---|---|---|
| The dashboard counts synthetic fixtures under Verified Signals | `signalCounters` excludes fixtures (new `fixtures` count) | `v6AcceptanceFixes` 1 |
| Today's Signal Brief presents the synthetic expansion as a priority | The brief excludes fixtures and shows "N test fixtures are listed below — synthetic data, not market evidence" | 2 |
| Duplicate case-insensitive exclusions in existing plans | The plan card de-duplicates for display (`uniqueTerms`). Stored plans are unchanged (no data rewrite) | 3 |
| Toast says "1 signal stored" | "No new signals · 1 already known (merged, no duplicate created)" | 4 |
| Analysis mentions three sources but gives one URL | Agents' signal briefs carry `evidence (N): [1] url (type) [2] … [3] …`; LISA Analyze lists every URL | 5 |
| Analysis doesn't report the merge count | Scan history for agents: "N processed (X new, Y merged into existing events — no duplicate created)" | 6 |

**Gates:** edge 10,528 / 0; frontend 865 / 0; build OK; `tsc` at baseline.

**Redeploy scope when approved:**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 7a2648cbadc9e05e70e628f1294cca54639b9db1 --confirm jekgwafobrzamoupehnn pilot-chat daily-brief lead-pipeline
```
Then restart the frontend from the same commit. No migration is involved.

### 7.2 Database-level deduplication: actual hosted results (CLOSED, PASSED)

**Hosted output (owner-run, 2 Dec 2026):**

| Table | Rows |
|---|---|
| `signal_events` | **1** |
| `signal_event_evidence` | **3** |
| `signal_reviews` | **1** |
| `lisa_scan_runs` | 4 |

**All three repeat scans on 2 December:** `status ok`, `credits 0`, `queries 5`, `events 1`, `new 0`, `updated 0`, **`duplicate 1`**.

**The event:** `0a493acd-b728-49ec-9a81-b745f9c7cf10`. The original dedupe key and its 30 November creation date are preserved, along with the three evidence URLs:
- `https://business-journal.example.test/kestrel-fixture.example.test/plant`
- `https://kestrel-fixture.example.test/press/new-plant`
- `https://trade-news.example.test/kestrel-fixture.example.test/expansion`

Its **Saved** status is preserved too.

This matches the offline replay in §2 exactly. **The database-level LISA fixture deduplication acceptance item is closed.**

## 9. Fix deployment: `7a2648cbadc9e05e70e628f1294cca54639b9db1` (verified 2026-12-02; owner runs it)

**Ancestry.** `7a2648cb` contains the deployed `cc292449`, plus `76da2f30`, `6b0f66cd`, `03bb72a4` and `4a4c1283`. `origin/fix/v6-acceptance-minor` (`9c72a9fc`) adds only docs on top.

**What changes on the host.** Bundles were built from both commits and compared byte by byte:

| Function | Change vs hosted `cc292449` |
|---|---|
| `pilot-chat` | **Code:** the `evidence (N)` line, new/merged scan counts, the LISA Analyze instruction. Nothing else. |
| `daily-brief` | Build stamp only. It imports only `isFixtureRow`, so the code is identical. |
| `lead-pipeline` | Build stamp only. It imports only `buildSignalAtlasHandoff` (unchanged), so the code is identical. ATLAS plan hashes and approval tokens are unaffected. |
| every other function | not redeployed |

**Not touched:** migrations, settings and secrets (`deploy-fn` writes none), ATLAS, the Fixture Lab and Northwind data, spend limits, provider restrictions.

**Rollback:** `deploy-fn --ref cc292449b0ff6b4c2bea1d47120ef78cd27e0038` for the same three functions, and the frontend back to `cc292449`.

## 10. Acceptance fixes deployed (owner, 2 Dec 2026) and one hosted failure

| Item | Result |
|---|---|
| Frontend | `7a2648cbadc9e05e70e628f1294cca54639b9db1`, running at `http://localhost:8082` |
| `pilot-chat` | deployed from `7a2648cb` |
| `daily-brief`, `lead-pipeline` | left at `cc292449`, intentionally: their code is identical (§9) |
| ATLAS preflight; LISA postflight | READY; passed |
| Verified real signals | ✅ 0 |
| Fixture excluded from today's brief | ✅ |
| Duplicate exclusions | ✅ shown once |
| Repeat scan | ✅ 1 merged duplicate, one Kestrel event, Saved preserved, 0 credits |
| LISA Analyze scan counts | ✅ 1 processed, 0 new, 1 merged, 5 queries, 0 credits |
| LISA Analyze evidence URLs | ❌ **FAILED.** "The signal records one evidence URL … the other two URLs are not present in the recorded signal." |

### 10.1 Root cause (traced; not a prompt problem)

**Path:** database → retrieval → serialization → Analyze context.

1. `lisa_record_signal` stores evidence **only** as `signal_event_evidence` rows. The event's `normalized_value.lisa` (`persistence.lisaBlock`) has **no evidence array**. That is by design; it is the canonical store.
2. `loadWorkforceIntelligence`, the loader behind pilot-chat's LISA, ORION and LYRA context, read only `signal_events` (projection `SIGNAL_COLUMNS`). It **never queried `signal_event_evidence`**.
3. `signalBrief` therefore found no evidence array and fell back to the event's single `source_url`. The `evidence (N)` line from fix 5 correctly printed `evidence (1)`.
4. The model reported exactly what it was given. **The 7a2648cb unit test missed this** because its fixture row carried an inline `lisa.evidence` array that real stored rows never have.

**Ruled out:**

| Suspect | Why it isn't the cause |
|---|---|
| RLS | pilot-chat reads with the service client. Members may also `select` evidence (`workforce_v2_security` keeps `grant select`). |
| Legacy representation | The Kestrel row is canonical (`signal_events`). |
| Context truncation | The brief had only one URL to render. |
| Deployment difference | `pilot-chat` at `7a2648cb` contains fix 5, which is why it printed "evidence (1)" rather than nothing. |

**The browser feed had the same gap.** `fetchSignalFeed` read only `signal_events`, so the card's Sources list was empty for every LISA event.

### 10.2 Fix: `fix/v6-acceptance-minor` @ `4847887a0aeefc800529de9ab4f2437c76a44b6a` (not deployed)

- **`signalHandoff.withEvidenceRows`:** a pure, in-memory join of stored evidence rows onto their events (`row.evidence`, plus `lisa.evidence` for LISA rows). It ignores rows of other events and workspaces and writes nothing. `signalBrief` prefers the stored rows.
- **`loadWorkforceIntelligence`:** one workspace-scoped `signal_event_evidence` read for the loaded events (`eq workspace_id`, `in signal_event_id`). A failed read degrades to the primary source.
- **`fetchSignalFeed` (browser):** the same join, so the card lists every source.
- **Card wording:** a fixture row now reads **"Fixture confidence (synthetic, not real-world): high"**. Real rows keep "Confidence the event is real".

**Unchanged:** the scoring engine, provider configuration, database records and ATLAS execution logic.

**Regression test:** `tests/edge-functions/_shared/lisa/evidenceRetrieval.test.ts`.
- It builds the event and its three evidence rows from the **real** `recordArgs` payload (the exact shape `lisa_record_signal` receives), plus another workspace's evidence row on the same id.
- It runs `loadWorkforceIntelligence` → `lisaSystemPrompt` and asserts that all three URLs, each marked `(synthetic fixture)`, are in the **final Analyze system prompt**, and that the foreign row is not.
- **Mutation-proven:** with the loader join removed, the test fails.
- `tests/frontend/signalCardEvidence.test.ts` covers the card.

**Gates:** edge 10,532 / 0; frontend 867 / 0; `tsc` at baseline (23); lint clean; build OK.

### 10.3 Deployment (owner, after approval)

Bundles were compared with build stamps ignored, from `7a2648cb` to `4847887a`:
- **only `pilot-chat` changed;**
- `daily-brief`, `lead-pipeline`, `lisa-monitor`, `run-radar-scan`, `run-monitoring-scan` and `company-brain-memory` are code-identical.

So: deploy `pilot-chat` and restart the frontend. There is no migration and no settings change.
