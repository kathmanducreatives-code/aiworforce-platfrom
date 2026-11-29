# Company Brain onboarding reappears after completion (Brain TEST, 2026-11-29)

**Account:** `owner@lisa-fixture.example`

**Workspaces on that account:**
- **Onboarded:** the LISA fixture workspace, `88def1a7-a9b8-4445-9ea1-f42aece359bb`.
- **Duplicates from the same signup:** `3f97dbf7…`, `596f4fd0…` and `b51a622e…`, all with `onboarding_completed = false`.

**Symptom:** after a reload or a new sign-in, the app opened Company Brain onboarding at Step 1 of 6, 0%.

## Confirmed root causes

Each cause was reproduced, verified in code, and fixed.

| # | Where | Defect | Effect |
|---|---|---|---|
| 1 | `provision_workspace_for_user` (`supabase/migrations/20260929120000_lock_down_definer_rpcs.sql`) | Checks for a membership, then inserts, with nothing serialising concurrent callers | Concurrent first-session calls each see "no workspace" and each create one. **Reproduced on real Postgres + PostgREST:** 10 concurrent calls created 2 workspaces in one round. |
| 2 | `WorkspaceProvider` (`src/contexts/WorkspaceContext.tsx`) | Its resolve effect depended on the `user` **object**. At sign-in `useAuth` sets it twice, from `onAuthStateChange` and from `getSession()`, with different identities. React StrictMode runs the effect twice. The `SIGNED_IN` listener adds a tick. `cancelled` only drops a result; the RPC still runs. | Several concurrent `provision_workspace_for_user` calls at signup, which with defect 1 gives **four workspaces in milliseconds**. The same effect re-resolved on every `TOKEN_REFRESHED`. |
| 3 | `getCurrentWorkspaceId()` (`src/lib/orchestration.ts`) | `.select('workspace_id').eq('user_id', …).limit(1).maybeSingle()` with **no ORDER BY**, and `if (error \|\| !data)` it **provisioned** | With four memberships, any reload, restart or token refresh could pick an empty duplicate. A transient read error could create another workspace. |
| 4 | No persisted selection | Nothing remembered which workspace the user was in | The arbitrary pick in defect 3 was made again after every reload, restart, port change or re-login. |
| 5 | `destinationForUser()` (`src/pages/Auth.tsx`) | Read `company_brain` with **no workspace filter** and `.limit(1)`, and sent the user to onboarding on any error | RLS returns all four Brains, and an arbitrary one, usually incomplete, sent an onboarded user to Step 1 at **every sign-in**. |
| 6 | `OnboardingGate` (`src/components/OnboardingGate.tsx`) | `completed = !!data?.onboarding_completed` | A **failed** Company Brain read (no data, not loading) looked like "not onboarded" and redirected to Step 1. |
| 7 | `/onboarding/company-brain` (`src/pages/OnboardingCompanyBrain.tsx`) | Opened at Step 1 even for an already-onboarded workspace | Once redirected, the wizard looked like onboarding had been lost. |

**Why onboarding reappeared.** Defects 3–5 chose one of the three empty duplicates as the active workspace, or read its Brain. Its `company_brain.onboarding_completed` is `false`, so the gate sent you to the wizard (defect 7 then showed Step 1). Your LISA workspace and its Brain were never changed.

**Why four workspaces.** Defect 2 produced about four concurrent provisioning calls at signup. They were 2 StrictMode effect runs, 1 more from the `user` identity change, and 1 from the `SIGNED_IN` listener. Defect 1 then let each call create a workspace. The auth trigger (`handle_new_user`) creates only the profile; `provision_workspace_for_user` is the only code that creates a workspace.

**Port changes.** A different localhost port is a different browser origin with empty storage. Before the fix this made no difference, since nothing was stored. After the fix, the fallback selects the onboarded workspace on any port.

**Recent workspace initialization requests.** No table records provisioning calls. The diagnostic shows creation and membership timestamps instead, which is how the four-in-milliseconds signature is visible.

## Fix

**Database: held migration `20261129130000_workspace_provisioning_idempotent`** (rollback in `rollback/`). It replaces the function body only:
- `pg_advisory_xact_lock(hashtextextended('provision_workspace_for_user:' || user, 0))` serialises check-and-insert per user. Ten concurrent calls create one workspace and all return it.
- The default for a user with memberships is deterministic: an onboarded Brain first, then a workspace the user created, then the oldest membership (ties broken by id).
- The caller check, grants, seeded Brain row and agents are unchanged.
- There is no one-workspace-per-user restriction; invitations still add workspaces.
- No row is changed.

**Frontend:**
- **`src/lib/workspaceResolve.ts`:**
  - Reads all memberships, ordered, plus each Brain's onboarding status.
  - A failed read **throws** (`WorkspaceReadError`) and never provisions.
  - It provisions only when the read succeeded and found nothing.
  - It is single-flight per user, so concurrent callers make one request.
- **`src/lib/workspaceSelection.ts`:**
  - Selection order: the stored choice if the user is still a member, then the only workspace, then the onboarded one, then one the user created, then the oldest.
  - The choice is stored per user in `localStorage` (`agentory.activeWorkspace.v1.<userId>`). It survives refresh, browser restart, dev-server restart, token refresh and sign-out followed by sign-in.
  - An intentional choice is never overridden. A stale one falls back deterministically.
- **`WorkspaceProvider`:**
  - Resolves **per user id**, not per user object, so a token refresh never re-resolves or switches.
  - A failed re-read keeps the active workspace.
  - Exposes `workspaces` and `selectWorkspace()`.
  - Development or Brain TEST only: `window.__agentoryWorkspace = { workspaceId, selectionReason, workspaces }`.
- **`OnboardingGate` + `src/lib/onboardingGateDecision.ts`:**
  - Loading states for auth, workspace and Brain render a loader.
  - A failed read shows "Your Company Brain couldn't be loaded — nothing was reset" with Retry.
  - **Only** a successful read of the active workspace saying `onboarding_completed = false` redirects.
- **`Auth.tsx`:** sign-in goes to the dashboard when **any** of the user's workspaces is onboarded, and on a read error. The gates then decide from the active workspace.
- **Onboarding page:** an already-onboarded workspace is sent to the dashboard. An intentional restart (`?restart=1`) and a just-finished activation are unaffected.
- **Profile menu:** shows the active workspace. On non-production targets it also shows the workspace UUID and a switcher when there are several, each marked "set up" or "not set up".

`getCurrentWorkspaceId()` now delegates to the same resolver, so the old provision-on-error path no longer exists.

## Regression results

These are the 11 required cases. "Mounted" (real GoTrue + browser) tests could not run in this container because Docker is not available; the command to run them locally is below.

| # | Requirement | Where | Result |
|---|---|---|---|
| 1 | New signup creates exactly one workspace | `tests/db-contract/workspaceProvisioning.contract.test.ts` (real DB) | ✅ |
| 2 | 10 concurrent initializations create one workspace | same file (real PostgREST, 3 rounds) and `tests/frontend/workspaceSelection.test.ts` (single-flight: 1 RPC) | ✅ (it **failed before the fix: 2 workspaces**) |
| 3 | Completed onboarding persists after refresh | `workspaceSelection.test.ts` (per-user stored choice), gate decision | ✅ |
| 4 | …after logout and login | the stored key is per user and is not purged at sign-out; `Auth.tsx` destination | ✅ |
| 5 | …after frontend restart and port change | storage survives restart; an empty-storage origin falls back to the onboarded workspace | ✅ |
| 6 | Duplicates do not cause a wrong redirect | pure (any order); real DB with the hosted four-workspace shape (resolver under RLS); provisioning default | ✅ (the provisioning default **failed before: the oldest, not the onboarded one**) |
| 7 | Legitimate multi-workspace selection | intentional choice kept; stale choice falls back; invitation keeps multi-membership (real DB) | ✅ |
| 8 | A temporary Brain failure does not reset onboarding | gate decision (`error`, not a redirect); a failed membership read throws with **0 provisioning calls**; a failed Brain-status read gives `null`, not "incomplete" | ✅ |
| 9 | Loading states never redirect | gate decision for auth, workspace and Brain loading | ✅ |
| 10 | The LISA workspace keeps its plans and fixture configuration | real DB: plan intact, nothing created or moved; fixture flags are untouched (no code reads or writes them) | ✅ |
| 11 | Northwind and LISA stay isolated | real DB: Northwind is not among the candidates; another user's stored id is never selected | ✅ |

Full suites:
- Frontend: 844/844 (two existing tests that pinned the old gate source were updated to the new decision module, with the same assertions in intent).
- Edge functions: 10,444/10,444.
- DB-contract lane: 501/501, on real Postgres and PostgREST.
- `tsc` is at the 23-error baseline. ESLint shows no new errors (`orchestration.ts` went from 33 to 30).

Mounted browser suite (real GoTrue sign-up, sign-out and sign-in in Chrome). Run it on a machine with Docker:

```bash
POSTGREST_BIN=$(which postgrest) BRAIN_E2E_DENO_FLAGS="--allow-run --allow-write" tests/db-contract/run-with-gotrue.sh tests/browser/brainCacheSession.browser.test.ts
```

## Getting the fix

In `~/agentory-brain-test`:

```bash
git fetch origin claude/brain-v2-integration
```

```bash
git checkout claude/brain-v2-integration && git pull --ff-only origin claude/brain-v2-integration
```

```bash
npm ci
```

## Recovery: back into the completed LISA workspace without repeating onboarding

Nothing below writes to your data. Steps 1 and 4 are read-only. Step 2 needs your approval and replaces one function body.

**1. Read-only workspace report.** It lists every workspace on the account with creation times, role, `onboarding_completed`, `setup_status`, whether a profile is saved, a data inventory per workspace with EMPTY or HAS DATA, the LISA secret names, and which workspace provisioning returns as the default.

```bash
scripts/test-env/brain-test workspaces --email owner@lisa-fixture.example
```

**2. Install the provisioning fix on Brain TEST (requires approval).** It is one transaction and changes the function body only. Row counts are verified unchanged, duplicates are untouched, and a rerun is a no-op.

```bash
scripts/test-env/brain-test workspaces --email owner@lisa-fixture.example --install --confirm jekgwafobrzamoupehnn
```

**3. Restart the local app on the new code.** No server deploy is needed: the workspace and onboarding fixes are front-end code.

```bash
scripts/test-env/brain-test ui
```

Sign in as `owner@lisa-fixture.example`. With no stored choice yet, the resolver selects the onboarded workspace and remembers it. Confirm in either place:
- the profile menu shows "LISA Fixture Lab" and `88def1a7-a9b8-4445-9ea1-f42aece359bb`;
- or the browser console:

```js
window.__agentoryWorkspace
```

Expect `workspaceId: "88def1a7-…"` and `selectionReason: "onboarded"`; after the first load the reason becomes `"stored"`.

If the browser had already been pointed at a duplicate by hand, pick **LISA Fixture Lab** in the profile menu's workspace list, once; it is then remembered.

**4. Verify persistence.** Reload, restart `brain-test ui`, and sign out then back in. Each time you should land on the dashboard in the LISA workspace, with no onboarding. Then run the report again; it should show "provisioning fix: INSTALLED" and the same four workspaces.

The LISA fixture flags (`LISA_V2_WORKSPACES`, `LISA_FIXTURE_WORKSPACES`) still name `88def1a7-…`. Nothing in this fix reads or changes them, and no workspace was created.

## Duplicate-workspace assessment and cleanup proposal (NOT executed; needs separate approval)

The report's "data inventory" classifies each duplicate. Rehearsed on a local copy of the hosted shape, the three duplicates came out EMPTY: no conversations, messages, plans, subjects, signals, leads, tasks or memory, an empty Brain profile, and no other members. Their only rows are the workspace, the owner membership, the empty `company_brain` row, and the seeded agents.

**Option A (recommended, reversible): detach the owner from the empty duplicates.** The workspaces and their rows stay, so this is undone by re-inserting the membership. They disappear from the switcher and can never be selected. Run only after reviewing the report, as one transaction that **refuses** anything not EMPTY:

```sql
begin;
-- Guard: each target must be EMPTY, owned only by this user, not onboarded, and not the LISA workspace.
do $$
declare w uuid; uid uuid := (select id from auth.users where lower(email) = 'owner@lisa-fixture.example');
begin
  foreach w in array array['3f97dbf7-4769-4736-bdfb-45dd190a6d1d','596f4fd0-7c65-430f-8657-752b662b38d3','b51a622e-5bb3-41eb-a8fd-a4d4313872c0']::uuid[] loop
    if w = '88def1a7-a9b8-4445-9ea1-f42aece359bb' then raise exception 'refusing: that is the LISA workspace'; end if;
    if exists (select 1 from public.company_brain where workspace_id = w and (onboarding_completed or profile <> '{}'::jsonb)) then raise exception 'refusing: % has a Brain', w; end if;
    if exists (select 1 from public.workspace_members where workspace_id = w and user_id <> uid) then raise exception 'refusing: % has other members', w; end if;
    if exists (select 1 from public.conversations where workspace_id = w)
       or exists (select 1 from public.monitoring_plans where workspace_id = w)
       or exists (select 1 from public.signal_events where workspace_id = w)
       or exists (select 1 from public.lead_candidates where workspace_id = w)
       or exists (select 1 from public.tasks where workspace_id = w) then raise exception 'refusing: % has data', w; end if;
  end loop;
end $$;
delete from public.workspace_members
 where user_id = (select id from auth.users where lower(email) = 'owner@lisa-fixture.example')
   and workspace_id in ('3f97dbf7-4769-4736-bdfb-45dd190a6d1d','596f4fd0-7c65-430f-8657-752b662b38d3','b51a622e-5bb3-41eb-a8fd-a4d4313872c0');
-- Expect exactly 3 rows. If not, ROLLBACK.
commit;
```

Undo for Option A (re-attach):

```sql
insert into public.workspace_members (workspace_id, user_id, role) select w, (select id from auth.users where lower(email) = 'owner@lisa-fixture.example'), 'owner' from unnest(array['3f97dbf7-4769-4736-bdfb-45dd190a6d1d','596f4fd0-7c65-430f-8657-752b662b38d3','b51a622e-5bb3-41eb-a8fd-a4d4313872c0']::uuid[]) w on conflict do nothing;
```

**Option B (irreversible): delete the empty duplicate workspaces.** Not proposed until Option A has been in place through a full acceptance pass. It needs a reviewed list of the dependent tables (agents, company_brain and others) and a backup first.

Option A is not required for correctness. With the fix, the duplicates are never selected unless chosen by hand. It only removes them from the switcher.

## Coordination

- **LISA monitoring target fix (f22aca76)** and its held migration `20261129120000` are unchanged. The two migrations are independent.
- **ATLAS V5:** no ATLAS code was touched.
- The new migration was added to the DB-contract bootstrap (`held_signals` group) next to `20261129120000`.
