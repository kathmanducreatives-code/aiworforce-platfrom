# Alexandria: first live test and Brain TEST database

**Done on 30 December 2026, at `c5821e0e`:** part A passed. Part B found 11 of 12 the same and one difference in Hirebase's unit, now corrected (`ALEXANDRIA_PROVIDER_MATRIX.md`). Repeated at `c5dd759a`: 11 the same, Hirebase `unit_disputed`, all 12 safe to use, 0 credits. **Next: C1.** No paid call has been made.

Each part needs your approval and is run by you. After each part, send the output back and wait before the next one.

| | |
|---|---|
| Code | `acf37833ef5047fc74df87556621071015c34d22` on `claude/agentory-audit-roadmap-64uq8n` |
| Hosted project (parts A and D only) | Brain TEST, `jekgwafobrzamoupehnn`. Never production (`ohsdatpvfdjdemstoiuj`) |
| Migration | `20261230120000_alexandria_purchases.sql`, SHA-256 `092146422036b9d0567aa34962cb08b67e42d58adc91f34f9edd15b03d498984` |

| Part | What | Kind | Cost |
|---|---|---|---|
| **A** | Preflight, including the workspace-joining check | Read only | 0 |
| **B** | Free contract check, on your Mac | Read only | 0 credits |
| **C1** | Two first calls, on your Mac | **Spends** | At most 1 credit |
| **C2** | One Hirebase search for two jobs, to settle how it is billed | **Spends** | At most 8 credits |
| **C3** | The other nine tools | **Spends** | 64 credits expected with C1 and C2, 80 at most ($0.16) |
| **D** | Database rules on Brain TEST, everything still off | **Changes the database** | 0 |

B and C use no database, no hosted function and no customer data. D can wait until C is done.

## Setup

Run this inside your Agentory repository folder. It makes a separate folder, so your current work is not touched.

```bash
git fetch origin claude/agentory-audit-roadmap-64uq8n
```

```bash
git worktree add --detach ../agentory-alexandria acf37833ef5047fc74df87556621071015c34d22 && cd ../agentory-alexandria
```

```bash
git rev-parse HEAD && deno --version && shasum -a 256 supabase/migrations-held/20261230120000_alexandria_purchases.sql
```

**Expected:** the commit and the SHA-256 above, and Deno 2. All later commands run in this folder.

If the folder already exists from the first run, use this instead of `git worktree add`. It keeps your reports:

```bash
cd ../agentory-alexandria && git fetch origin claude/agentory-audit-roadmap-64uq8n && git checkout --detach acf37833ef5047fc74df87556621071015c34d22
```

## A. Preflight (read only)

It uses the database password already in your Keychain.

```bash
AGENTORY_TEST_CONF="$HOME/.config/agentory/brain-test-db.conf" scripts/test-env/agentory-test-env run -- bash -c '{ echo "begin read only;"; cat docs/architecture/alexandria/pre.sql; echo "rollback;"; } | psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1'
```

**Expected:** every line marked "must be true" is `true`. The provider rule lists only apollo, leadocean and apify.

**Result on 30 December:** all passed, and the policy is `none` with inserting `false`, so workspace joining is closed on Brain TEST. The ledger holds one uncertain Apify entry of 805, see the end of this page.

**The two lines starting with 1 answer the security question.** If the policy check says only `(user_id = auth.uid())` and the second line is `true`, any signed-in user can still join any workspace. That does not block B or C. It must be fixed before purchased data is stored for customers.

## Before B and C

1. In Firecrawl, create a **separate key** for this test. Do not use Agentory's key, and do not paste it in chat. The script asks for it with hidden input and never saves it.
2. Note the credit balance and the number on Firecrawl's usage page. Look there for LinkedIn, Instagram, TikTok or X charges too.
3. For C, an admin of the Firecrawl account must read and accept each provider's terms on Firecrawl's site. The first use counts as acceptance, so read them first. The `--terms-accepted` option only records that **you** did this. Remove any provider you do not accept: the script then refuses the stage and tells you, so ask me for a smaller plan.

## B. Free contract check (0 credits)

```bash
deno run --allow-net=api.firecrawl.dev --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --contract
```

**Expected:** 11 lines starting with `same`, one starting with `unit_disputed` for `hirebase/jobs/search`, then `All 12 are safe to use: 11 are the same, 1 has a known contradiction and is counted at the higher price. Credits used: 0.` The Hirebase line also quotes what the live entry says about its price.

**Stop if** any other line differs, the last line does not say "safe to use", or it reports a cost. Send me the output. I correct the reviewed list first.

## C. First calls (spends credits)

See the plan first. This sends nothing and needs no key:

```bash
deno run --allow-read=scripts/alexandria-smoke scripts/alexandria-smoke/run.ts
```

**Expected:** 12 lines and `At most 64 credits ($0.128). Already used or held: 0. Hard limit: 80 ($0.160).` The questions are public companies in `inputs.example.json`. On 30 December 2026 the employers' own public pages showed 14 open jobs on Lever (`outreach`), 244 on Greenhouse and 58 on Ashby. The Workable board could not be confirmed.

**Terms for C1, read on 30 December 2026.** An owner or administrator of the Firecrawl account must accept. The first use counts as acceptance.

| Applies to | Terms | What matters for C1 |
|---|---|---|
| Both | [Firecrawl third-party data terms 2.1.0](https://www.firecrawl.dev/terms/third-party-data/general/2.1.0) | What our software does counts as ours. Credits are not refunded |
| CompanyEnrich | [Schedule AF-1.0.0](https://www.firecrawl.dev/terms/third-party-data/companyenrich/AF-1.0.0), which includes [CompanyEnrich's own terms](https://companyenrich.com/terms-and-conditions) | Storing the data is allowed. Delete it within 30 days after the licence ends |
| Lever | No schedule on Firecrawl's page, so only Firecrawl's [general terms](https://www.firecrawl.dev/terms-of-service) were found | Published job ads, which Lever describes as publicly viewable. Internal test only |

This covers an internal test, not showing the data to Agentory's customers.

**Balance, before and after C1 (read only, 0 credits).** The key is typed hidden and is not stored:

```bash
bash -c 'read -rsp "Firecrawl test key (hidden): " K; echo; date; for u in credit-usage "credit-usage/historical?byApiKey=true"; do printf "header = \"Authorization: Bearer %s\"\n" "$K" | curl -sS -K - "https://api.firecrawl.dev/v2/team/$u"; echo; done'
```

The first line of the answer has `remainingCredits`. The second lists `totalCredits` for each key in each billing period. Nothing else may use this Firecrawl account between the two readings.

**C1, at most 1 credit.** It asks you to type `SPEND 1`, then the key.

```bash
deno run --allow-net=api.firecrawl.dev --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --live=first --terms-accepted=companyenrich,lever-co
```

**Expected:** two lines and `Used or held in total: 1 of 80`. Compare with Firecrawl's usage page: it must show at most 1 credit more. **If it shows more, stop.**

**C2, the billing question, at most 8 credits.** One Hirebase search for two jobs, and nothing else. Note the usage page just before and just after.

```bash
deno run --allow-net=api.firecrawl.dev --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --live=unit --terms-accepted=hirebase
```

**Expected:** one line. With two jobs returned, the usage page shows 8 credits more if billing is per job, or 4 if it is per call. We count 8 in both cases. A line starting with `CHECK` means Firecrawl stated less than that. **If the usage page shows more than 8, stop.**

**C3, the rest.** The answers from C1 and C2 are reused, not bought again. It asks for `SPEND 64`, which includes C1 and C2.

```bash
deno run --allow-net=api.firecrawl.dev --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --live=all --terms-accepted=companyenrich,lever-co,predictleads,hirebase,greenhouse-io,ashbyhq-com,workable,sec-gov,firecrawl-trends
```

**Expected:** 12 lines and a total of at most 64. The test ends by itself if a price is higher than reviewed, or if an answer is lost.

**If you see `UNCLEAR`,** the printed option repeats that one request under the same id. Wait one minute, and do it within 24 hours. Add it to the same command in place of `--live`. If it stays unclear, take the real cost from the usage page.

**Send back:** `scripts/alexandria-smoke/out/report.json` (field names, counts and costs, no provider data) and the usage page numbers before and after.

```bash
cat scripts/alexandria-smoke/out/report.json
```

**Pass:** our total equals Firecrawl's, except for a Hirebase difference shown by `CHECK`; no price above the reviewed one; no unclear charge left; every answer is read or its rows are counted under a reason. This proves the calls and the prices. It does not prove quality: that is the paired 30-company test, approved separately.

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

## The uncertain Apify entry (leave it as it is)

Apify entries count in units of $0.00001, so 805 is **$0.00805**, not 805 credits. It matches the run of 25 December 2026, 14:03 UTC, already recorded in `docs/release/2026-12-25-pre-apify-rc/RELEASE_CANDIDATE.md`: Apify's answer was lost, so the most it could have cost stays counted.

It is doing its job. It stops that same step from being bought again, counts only against its own mission, and does not touch Alexandria's limits or the migration in part D. Only Apify's console can show whether it was charged: look for a run started at that time.

To confirm that it is the same entry (read only):

```bash
AGENTORY_TEST_CONF="$HOME/.config/agentory/brain-test-db.conf" scripts/test-env/agentory-test-env run -- bash -c '{ echo "begin read only;"; echo "select created_at, updated_at, state, credits_reserved, credits_actual, left(idempotency_key, 60) as key_start from public.provider_usage_ledger where provider = \$\$apify\$\$ and state = \$\$uncertain\$\$;"; echo "rollback;"; } | psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1'
```
