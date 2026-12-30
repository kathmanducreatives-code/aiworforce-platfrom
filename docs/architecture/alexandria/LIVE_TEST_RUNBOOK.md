# Alexandria: first live test and Brain TEST database

**Nothing here has been run.** Each part needs your approval and is run by you. After each part, send the output back and wait before the next one.

| | |
|---|---|
| Code | `c5821e0eb34b5b7123a8c15636b484299de6c89e` on `claude/agentory-audit-roadmap-64uq8n` |
| Hosted project (parts A and D only) | Brain TEST, `jekgwafobrzamoupehnn`. Never production (`ohsdatpvfdjdemstoiuj`) |
| Migration | `20261230120000_alexandria_purchases.sql`, SHA-256 `092146422036b9d0567aa34962cb08b67e42d58adc91f34f9edd15b03d498984` |

| Part | What | Kind | Cost |
|---|---|---|---|
| **A** | Preflight, including the workspace-joining check | Read only | 0 |
| **B** | Free contract check, on your Mac | Read only | 0 credits |
| **C1** | Two first calls, on your Mac | **Spends** | At most 1 credit |
| **C2** | The other ten tools | **Spends** | 64 credits expected with C1, 80 at most ($0.16) |
| **D** | Database rules on Brain TEST, everything still off | **Changes the database** | 0 |

B and C use no database, no hosted function and no customer data. D can wait until C is done.

## Setup

Run this inside your Agentory repository folder. It makes a separate folder, so your current work is not touched.

```bash
git fetch origin claude/agentory-audit-roadmap-64uq8n
```

```bash
git worktree add --detach ../agentory-alexandria c5821e0eb34b5b7123a8c15636b484299de6c89e && cd ../agentory-alexandria
```

```bash
git rev-parse HEAD && deno --version && shasum -a 256 supabase/migrations-held/20261230120000_alexandria_purchases.sql
```

**Expected:** the commit and the SHA-256 above, and Deno 2. All later commands run in this folder.

## A. Preflight (read only)

It uses the database password already in your Keychain.

```bash
AGENTORY_TEST_CONF="$HOME/.config/agentory/brain-test-db.conf" scripts/test-env/agentory-test-env run -- bash -c '{ echo "begin read only;"; cat docs/architecture/alexandria/pre.sql; echo "rollback;"; } | psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1'
```

**Expected:** every line marked "must be true" is `true`. The provider rule lists only apollo, leadocean and apify.

**The two lines starting with 1 answer the security question.** If the policy check says only `(user_id = auth.uid())` and the second line is `true`, any signed-in user can still join any workspace. That does not block B or C. It must be fixed before purchased data is stored for customers.

## Before B and C

1. In Firecrawl, create a **separate key** for this test. Do not use Agentory's key, and do not paste it in chat. The script asks for it with hidden input and never saves it.
2. Note the credit balance and the number on Firecrawl's usage page. Look there for LinkedIn, Instagram, TikTok or X charges too.
3. For C, an admin of the Firecrawl account must read and accept each provider's terms on Firecrawl's site. The first use counts as acceptance, so read them first. The `--terms-accepted` option only records that **you** did this. Remove any provider you do not accept: the script then refuses the stage and tells you, so ask me for a smaller plan.

## B. Free contract check (0 credits)

```bash
deno run --allow-net=api.firecrawl.dev --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --contract
```

**Expected:** 12 lines starting with `same`, then `All 12 are the same. Credits used: 0.`

**Stop if** any line differs, or it reports a cost. Send me the output. I correct the reviewed list first.

## C. First calls (spends credits)

See the plan first. This sends nothing and needs no key:

```bash
deno run --allow-read=scripts/alexandria-smoke scripts/alexandria-smoke/run.ts
```

**Expected:** 12 lines and `At most 64 credits ($0.127). Already used or held: 0. Hard limit: 80 ($0.158).` The questions are public companies in `inputs.example.json`. The job board names there are not verified: a wrong one gives an empty or failed answer.

**C1, at most 1 credit.** It asks you to type `SPEND 1`, then the key.

```bash
deno run --allow-net=api.firecrawl.dev --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --live=first --terms-accepted=companyenrich,lever-co
```

**Expected:** two lines and `Used or held in total: 1 of 80`. Compare with Firecrawl's usage page: it must show at most 1 credit more. **If it shows more, stop.**

**C2, the rest.** The two answers from C1 are reused, not bought again. It asks for `SPEND 64`, which includes C1.

```bash
deno run --allow-net=api.firecrawl.dev --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --live=all --terms-accepted=companyenrich,lever-co,predictleads,hirebase,greenhouse-io,ashbyhq-com,workable,sec-gov,firecrawl-trends
```

**Expected:** 12 lines and a total of at most 64. The test ends by itself if a price is higher than reviewed, or if an answer is lost.

**If you see `UNCLEAR`,** the printed option repeats that one request under the same id. Wait one minute, and do it within 24 hours. Add it to the same command in place of `--live`. If it stays unclear, take the real cost from the usage page.

**Send back:** `scripts/alexandria-smoke/out/report.json` (field names, counts and costs, no provider data) and the usage page numbers before and after.

```bash
cat scripts/alexandria-smoke/out/report.json
```

**Pass:** our total equals Firecrawl's; no price above the reviewed one; no unclear charge left; every answer is read or its rows are counted under a reason. This proves the calls and the prices. It does not prove quality: that is the paired 30-company test, approved separately.

**Undo:** spent credits cannot be returned. Delete the test key in Firecrawl. `out/` also holds the licensed answers and the spending record that enforces the 80 limit. Do not delete it or run from another folder during the test. When I confirm that the report is read and nothing is unclear, delete it:

```bash
rm -r scripts/alexandria-smoke/out
```

## D. Database rules on Brain TEST (changes the database)

Only after A passes. It adds columns, one table and functions. It rewrites no existing row, and existing functions keep working. The allowance stays zero and no function uses it.

```bash
AGENTORY_TEST_CONF="$HOME/.config/agentory/brain-test-db.conf" scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1 -1 -f supabase/migrations-held/20261230120000_alexandria_purchases.sql && echo APPLIED'
```

**Expected:** `APPLIED`. On any error nothing is applied (`-1` is one transaction). Then check, read only:

```bash
AGENTORY_TEST_CONF="$HOME/.config/agentory/brain-test-db.conf" scripts/test-env/agentory-test-env run -- bash -c '{ echo "begin read only;"; cat docs/architecture/alexandria/post.sql; echo "rollback;"; } | psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1'
```

**Expected:** 10 rows, all `t`. Then run part A again: the "4 ledger rows" lines must be the same as before, and "not applied yet" is now `false`.

**Rollback:** it refuses if an Alexandria purchase is recorded. None can be, at this stage.

```bash
AGENTORY_TEST_CONF="$HOME/.config/agentory/brain-test-db.conf" scripts/test-env/agentory-test-env run -- bash -c 'psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1 -f supabase/migrations-held/rollback/20261230120000_alexandria_purchases.down.sql && echo ROLLED BACK'
```

## Not in this runbook

- **No function is deployed.** Alexandria is not connected to any function yet (roadmap step 9), so there is nothing of it to deploy.
- **The social-link fix** does need a deployment. On Brain TEST it is part of `lisa-monitor`, `run-monitoring-scan`, `generate-company-brain-draft` and `setup-company-brain`; elsewhere also of `run-agent` and `firecrawl-scrape`. It needs its own approval and plan, because this branch also carries other undeployed work.
- No secret, flag or budget is changed, and no workspace gets an allowance.

## Clean up

Only after `out/` has been deleted as described in part C: this removes the folder with everything in it, without asking.

```bash
cd - && git worktree remove ../agentory-alexandria
```
