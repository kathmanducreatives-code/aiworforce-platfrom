# Hosted acceptance findings at `8b49289d`

> **Update 2026-12-26:** the release candidate was repinned to `d39f43d0` and deployed to Brain TEST. See `ORION_BRAIN_ACCEPTANCE_2026-12-26.md` for what followed.

**Date:** 2026-12-25. **For:** Codex and Account 2.
**Base of these fixes:** `d632f982` (`claude/pre-apify-acceptance-fixes`), which is itself on `8b49289d`.

Nothing was deployed, migrated, enabled or paid for. This session has no read access to Brain TEST (SQL and logs both answer "permission denied"), so hosted facts below are marked **to check**, with the query to run.

## 0. Update: hosted result and release candidate

**Hosted check passed at the UI level** (owner, Northwind TEST, `8b49289d`). Ignoring the unreviewed Framery signal returned HTTP 200 and moved the count from 0 to 1. No reason was given, no pattern was suggested, "Send for review" stayed disabled, and credits stayed at 19. Recording works on TEST, so the earlier zero most likely means no counted verdict had been given; Q1 can confirm it. **Q1–Q3 are still pending.**

That decision was recorded by the old code. Events are append-only, so it will not gain a company or trigger from the fixes.

**`4dc51f20` does not contain `44ecf99d`:** both branch from `d632f982`. They are merged, without conflicts, at:

`d39f43d05369ac38cd4140de44a8121a77f9d12e` on `claude/agentory-audit-roadmap-64uq8n`

- Against `claude/pre-apify-rc` (`f937d9fa`), it differs only in the ten files of `44ecf99d`. `claude/pre-apify-rc` can fast-forward to it.
- **The release manifest pins `4dc51f20`. Deploying that SHA leaves these fixes out.** Account 2 or Codex needs to change the pinned SHA in `RELEASE_CANDIDATE.md` (sections 1, 3, 4 and the stamps in 4 and 6). This session did not edit that file.
- The function list and order do not change. Only `company-brain-memory` bundles the server fix, and it is already in the release. No migration, secret or flag.
- The review-writer and failure-logging fixes are frontend only. They must also reach `claude/agentory-canonical`, if that becomes the frontend.
- Regression on the merge: edge 11,330 / 0 failed; frontend 958 + 16 / 0 failed; tsc 23; eslint 1,258; build ok. Ten database contract files pass, including `fencedWrite` on PostgREST 12.2.3. The full contract suite was not rerun on the merge.

**After deploying, one $0 check:** Save or Ignore an unreviewed LISA signal. The response should include `identity`, and `features.trigger` should be LISA's category.

## 1. Learning count stays at zero

**What the count is:** the number of `brain_decision_events` rows for the workspace in the last 120 days. Nothing filters it, so zero means no row was written.

**Do reviews reach the recorder? In code, yes.** Save and Ignore call `record_decision`. A contract test on real Postgres and PostgREST stores LISA signals with `lisa_record_signal`, records two decisions and finds two rows. A missing company identity does **not** block recording.

**Why it can still be zero on TEST (to check, in this order):**

| # | Cause | How to tell |
|---|---|---|
| 1 | Only "Mark reviewed" was used. It is neutral by design and records nothing | Q1: no `saved` / `ignored` rows |
| 2 | The reviews were made before the function, migration and frontend were in place. There is no backfill | Q1: `last_review` is older than the release |
| 3 | The signal already had that verdict (for example Saved, then Saved again) | Q1 |
| 4 | The served frontend predates W7 | No `company-brain-memory` request on Save |
| 5 | The reviewer is a viewer (403), or the request failed | Status of that request; after this fix, the console says `signal decision not recorded: <reason>` |

If the decision table were missing, the tab would say learning is unavailable, not show zero.

**Do stored signals have a company identity? Not as an account link.** LISA never sets `signal_events.account_id`. It stores the name and domain in `normalized_value`. Two defects followed, both fixed here:
- **Company:** decisions on LISA signals learned no industry, location or size. The recorder now matches the stored domain to an account in the same workspace. A name alone is never matched.
- **Trigger:** LISA stores `growth` / `recent_funding` / `funding_signal`, none of which is a trigger name, so the trigger could be lost. The recorder now reads LISA's own category first.

These fixes improve what a decision teaches. They do not by themselves explain or change a zero count.

The response now carries `identity`: `account`, `domain_matched`, `domain_unmatched`, `name_only` or `none`.

## 2. `tool-availability` and the auth lock

**`tool-availability`:** the function is in the repo but was not deployed on Brain TEST when that was last recorded (acceptance plan §10). The browser reports it as a CORS error and the app falls back to built-in defaults, so tool status on TEST is a default, not a reading.
- `d632f982` stops every component repeating the failed call.
- The release manifest (section 9) recommends not deploying it yet: it reads global keys, not each workspace's connection. It needs a signed-in user, reads only whether keys are present, and calls no provider.
- It checks `FIRECRAWL_API_KEY`, not LISA's `LISA_FIRECRAWL_API_KEY`, so it can say Firecrawl is not configured while LISA can use it.

**Auth lock:** `Auth.tsx` awaited a query inside `onAuthStateChange`, which can wait on the lock its caller holds until auth-js takes the lock over after 5 seconds. `d632f982` fixes this and retries a stolen lock. Added here: saving a review reads the local session instead of making a `getUser()` network call under the lock. RLS still requires `user_id = auth.uid()`. The cause is from reading the code and auth-js; the warning was not reproduced in a browser.

## 3. ORION and stored ATLAS evidence

**Verified offline, $0.** `orionStoredAtlasQualification.contract.test.ts` stores rows exactly as ATLAS's verifier writes them (synthetic companies), reads them through real PostgREST and builds ORION's cards:
- Qualified in ATLAS is eligible on proven evidence in ORION. Pending and rejected are never eligible.
- Another workspace's data is not read, and no request leaves for a model or provider.
- Breaking one JSON path makes the test fail.

**Not verified:** the real rows on TEST. Q3 shows whether they hold the fields. A lead verified before `b0845d25` may lack them and will correctly read "pending". Seeing it in ORION's chat needs a model call, so that waits for the paid evaluation.

## 4. Read-only checks for Codex (Brain TEST only)

Replace `:ws` with the workspace id.

```sql
-- Q1: reviews by verdict, and decisions recorded
select status, count(*), max(updated_at) as last_review from public.signal_reviews where workspace_id = :ws group by 1;
select count(*), max(decided_at) from public.brain_decision_events where workspace_id = :ws;
```

```sql
-- Q2: company identity on stored LISA signals
select normalized_value->'lisa'->>'category' as category, count(*) as total, count(account_id) as linked,
       count(normalized_value->>'company_domain') as with_domain, count(normalized_value->>'company_name') as with_name
from public.signal_events where workspace_id = :ws and actor_key = 'lisa_v2' group by 1;
```

```sql
-- Q3: stored ATLAS verification fields ORION reads
select id, raw#>>'{agentory_pipeline,company_verification,verdict}' as verdict,
       raw#>>'{agentory_pipeline,qualification,decided_by}' as decided_by,
       raw#>>'{agentory_pipeline,company_verification,version}' as version,
       raw#>>'{agentory_pipeline,company_verification,record,identity}' as identity,
       raw#>>'{agentory_pipeline,company_verification,stale}' as stale
from public.lead_candidates where workspace_id = :ws order by created_at desc limit 20;
```

**Then one $0 check:** as an editor, Ignore a signal that has no verdict yet. Expect a 200 from `company-brain-memory`, one new row, and the Learning count up by one.

## 5. File ownership

| Area | Owner | Here |
|---|---|---|
| `brainStrategy/decisionSubject.ts`, `decisionActions.ts`, `useSignalReviews.ts` | This session | Changed. In `decisionSubject.ts`, Account 2's lead branch (`leadSourceSignalId`) is kept as is |
| `signalReviews.ts` | Shared | `currentUserId` only |
| `Auth.tsx`, `useAuth.tsx`, `WorkspaceContext.tsx`, `authLockRetry.ts`, `useToolAvailability.ts` | `d632f982` | Not changed. This session's duplicate fixes were dropped |
| `evidence/retrieve.ts`, `leadPipeline/*`, `lisa/*` | Account 2 | Not changed; contract test only |

Account 2 has not confirmed this split; its session is not reachable from this account.

## 6. Release impact

- **Function:** `company-brain-memory`. **Frontend:** rebuild. No migration, secret or flag.
- `d632f982` has its own deployment needs, including `lead-pipeline`.

## 7. Correction to the Codex handoff

The handoff said TEST has no Firecrawl key. That is true of `FIRECRAWL_API_KEY`, but the acceptance plan records `LISA_FIRECRAWL_API_KEY` as **set, with LISA in provider mode**. A LISA scan on TEST can therefore spend money. Confirm fixture mode before H4.
