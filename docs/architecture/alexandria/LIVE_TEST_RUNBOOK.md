# Alexandria: first live test and Brain TEST database

**Done on 30 December 2026, at `c5821e0e`:** part A passed. Part B found 11 of 12 the same and one difference in Hirebase's unit, now corrected (`ALEXANDRIA_PROVIDER_MATRIX.md`). Repeated at `c5dd759a`: 11 the same, Hirebase `unit_disputed`, all 12 safe to use, 0 credits. **C1 passed** at `acf37833`: 1 credit on our record, on the balance (8112 to 8111) and on the test key. Its results are explained under C1. **C2 passed** on 31 December at `025c39be`: 8 credits on the balance (8111 to 8103), on the test key and on our record. **C3 passed** on 31 December at `7bc44173`: 50 credits, 8103 to 8053, 59 in total on every count, 11 of 12 tools answered, nothing unclear. What it changed: `POST_SMOKE_TEST_REVIEW.md`. **The first ten companies (E2)** ran on 31 December at `0eaecd80`: 169 credits and $0.041 used or held. See `FIRST_TEN_REVIEW.md`. **Next: E3, free. No purchase is open.**

Each part needs your approval and is run by you. After each part, send the output back and wait before the next one.

| | |
|---|---|
| Code | `641c664bd003dd353b4a14697b094ac9ae9eb4f1` on `claude/agentory-audit-roadmap-64uq8n` |
| Hosted project (parts A and D only) | Brain TEST, `jekgwafobrzamoupehnn`. Never production (`ohsdatpvfdjdemstoiuj`) |
| Migration | `20261230120000_alexandria_purchases.sql`, SHA-256 `092146422036b9d0567aa34962cb08b67e42d58adc91f34f9edd15b03d498984` |

| Part | What | Kind | Cost |
|---|---|---|---|
| **A** | Preflight, including the workspace-joining check | Read only | 0 |
| **B** | Free contract check, on your Mac | Read only | 0 credits |
| **C1** | Two first calls, on your Mac | **Spends** | At most 1 credit |
| **C2** | One Hirebase search for two jobs, to settle how it is billed | **Spends** | At most 8 credits |
| **C3** | The other nine tools. **Done, 50 credits** | Spent | 59 in total. The script cannot pass 80 |
| **C4** | Reread everything, with quality counts | Read only, offline | 0 |
| **D** | Database rules on Brain TEST, everything still off | **Changes the database** | 0 |
| **E1** | 30-company test: names, profile, truth | Free, offline | 0 |
| **E1a** | Instead of E1: the automated reference, without truth sheets | Free, offline | 0 |
| **E2** | The first ten companies. **Done, do not repeat** | **Spends** | At most 415 credits and $0.20 of Apify |
| **E3** | The judges and the score | Free, offline | 0 |
| **E4** | The other twenty. **Needs a higher Apify limit first** | **Spends** | At most 1,295 credits and $0.72 with E2 |

B, C and E use no database, no hosted function and no customer data. D can wait until C is done.

## Setup

Run this inside your Agentory repository folder. It makes a separate folder, so your current work is not touched.

```bash
git fetch origin claude/agentory-audit-roadmap-64uq8n
```

```bash
git worktree add --detach ../agentory-alexandria 641c664bd003dd353b4a14697b094ac9ae9eb4f1 && cd ../agentory-alexandria
```

```bash
git rev-parse HEAD && deno --version && shasum -a 256 supabase/migrations-held/20261230120000_alexandria_purchases.sql
```

**Expected:** the commit and the SHA-256 above, and Deno 2. All later commands run in this folder.

If the folder already exists from the first run, use this instead of `git worktree add`. It keeps your reports:

```bash
cd ../agentory-alexandria && git fetch origin claude/agentory-audit-roadmap-64uq8n && git checkout --detach 641c664bd003dd353b4a14697b094ac9ae9eb4f1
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

**Expected before any purchase:** 12 lines and `At most 64 more credits ($0.128). Already used or held: 0. Together at most 64. Hard limit: 80 ($0.160).` After C1 and C2: see C3. The questions are public companies in `inputs.example.json`. On 30 December 2026 the employers' own public pages showed 14 open jobs on Lever (`outreach`), 244 on Greenhouse and 58 on Ashby. The Workable board `workable` does not seem to exist, so the test now asks for `blueground`, the board in Firecrawl's own example.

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

**What C1 showed.** Prices and dates were read correctly. All 14 jobs were left out because of this test, not the provider:

- The script gave LISA no roles to look for, so every recent job was refused. It now has three, in `inputs.example.json`.
- Seven jobs were posted more than 60 days earlier. They are still open, but an old post is not a new hiring signal. The count now says `outside_date_window`, not "expired".
- LISA's own limit is 30 days. Alexandria used 60 by mistake and now uses LISA's number.
- The script read Outreach's jobs as GitLab's. Nothing was kept, so nothing was recorded wrongly. Each answer is now read as the company its question named, and the product code refuses a mismatch.

For the website, the report did not say why none was chosen. The free step below does.

**Reread the stored answers (0 credits, offline, no key):**

```bash
deno run --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --reread
```

**Expected:** `read` for each stored tool, with the credits recorded, then `3 stored answers read. Nothing was sent, bought or changed.` (2 before C2.) For Lever: `kept 1, companies 0; left out: 9 outside_date_window, 4 not_a_watched_role`. For the website: the reason, and where the known address stands among the suggestions. For Hirebase: `kept 1, companies 1`, then `billing: 1 listed + 1 folded duplicates, times 4 = 8 credits; 2 asked for`, then the names of the company fields. The result is in `out/reread.json`; `report.json` is not touched.

**C2, the billing question, at most 8 credits.** One Hirebase search for two "Plant Manager" jobs in the United States from the last 30 days, and nothing else. Read the balance just before and a few minutes after.

Terms: [Schedule CD-1.0.0](https://www.firecrawl.dev/terms/third-party-data/hirebase/CD-1.0.0). Use in our own apps and agents is allowed. Reselling the data, or building a competing job or company data product, is not. Answers served from a cache may not be shared or compiled into lists for others. An owner or administrator of the Firecrawl account must accept it.

```bash
deno run --allow-net=api.firecrawl.dev --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --live=unit --terms-accepted=hirebase
```

It must show one line with `"limit":2` and `"days_ago":30`, then `At most 8 credits ($0.016). Already used or held: 1.` Only then type `SPEND 8`.

**Result:** one job with one duplicate folded into it, one company, 8 credits everywhere. The charge is per posting and duplicates count. `ALEXANDRIA_PROVIDER_MATRIX.md` has the readings that were ruled out and the one that one purchase cannot exclude. **Do not repeat C2.**

**C3 is done. Do not repeat it.** The procedure is kept as a record. **Result:** 50 credits. SEC Form D failed free of charge, because the filing number we asked for does not exist. That was our example, not the provider.

**C3 as approved, the other nine tools, at most 55 more credits ($0.11).** The answers from C1 and C2 are reused, not bought again. That holds until 6 January for Lever and 7 January for Hirebase. After that they cost up to 9 again and the preview says so.

| Tool | Question | Credits | What a good answer looks like |
|---|---|---|---|
| PredictLeads events | GitLab | 10 | Events with an article address and a date. Few or none may be kept: only expansion news counts here |
| PredictLeads openings | GitLab | 10 | Openings, "first seen" where no posting date exists |
| Greenhouse | GitLab | 5 | 100 of about 243 jobs. About 10 kept, 143 `on_further_pages`, 65 `outside_date_window`, 25 `not_a_watched_role` |
| Ashby | Ashby | 5 | About 53 jobs, none kept: 46 `outside_date_window`, 7 `not_a_watched_role` |
| Workable | Blueground | 5 | 10 jobs read, the rest `on_further_pages` |
| SEC Form D search | Anduril Industries | 5 | Filings under that exact name, others as `other_company` |
| SEC Form D | One known filing | 5 | `kept 0, companies 0` is right: this answer is kept as it came |
| Trends, over time | "warehouse automation", US | 5 | Same |
| Trends, related | Same | 5 | Same |

The job board counts are from the employers' own public pages on 31 December and change daily. An answer with an unknown company can be free, so the total may be below 64. An empty list still costs its price.

**Terms for C3, read on 31 December 2026.** An owner or administrator of the Firecrawl account must accept. The first use counts as acceptance.

| Applies to | Terms | What matters for C3 |
|---|---|---|
| All nine | [Firecrawl third-party data terms 2.1.0](https://www.firecrawl.dev/terms/third-party-data/general/2.1.0) | As for C1 |
| PredictLeads (2 tools) | [Schedule BK-1.0.0](https://www.firecrawl.dev/terms/third-party-data/predictleads/BK-1.0.0), which includes [PredictLeads' own terms](https://predictleads.com/terms_and_conditions) of 15 December 2026 | Storing, use by an AI assistant and showing to signed-in customers are allowed. Not allowed: resale as it is, an API or download of it, pages open to anyone |
| Greenhouse, Ashby, Workable | No schedule on Firecrawl's page, so only its [general terms](https://www.firecrawl.dev/terms-of-service) were found | Published job ads. Internal test only until Firecrawl answers question 9 |
| SEC (2 tools) | No schedule on Firecrawl's page. Public US register | The notice names company officers. They are removed before anything is saved |
| Firecrawl Trends (2 tools) | **No terms found** | Internal test only. The code refuses it for customers until question 2 is answered |

If you do not accept one of these, do not run C3: ask me for a smaller plan.

**1. Free, offline.** Update the folder as in Setup, then run the reread above. Send me its output.

**2. Preview, 0 credits, no key:**

```bash
deno run --allow-read=scripts/alexandria-smoke scripts/alexandria-smoke/run.ts
```

**Expected:** three lines starting with `kept` (CompanyEnrich, Lever, Hirebase), nine with a price, then `At most 55 more credits ($0.110). Already used or held: 9. Together at most 64. Hard limit: 80 ($0.160).` **Stop if any number differs.**

**3. Free contract check:** repeat part B. It must end with `All 12 are safe to use`.

**4. Balance** (command under C1). It should say 8103 if nothing else used the account.

**5. C3, spends at most 55 credits.** Only after approval. It asks for `SPEND 55`, then the key.

```bash
deno run --allow-net=api.firecrawl.dev --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --live=all --terms-accepted=companyenrich,lever-co,predictleads,hirebase,greenhouse-io,ashbyhq-com,workable,sec-gov,firecrawl-trends
```

**Expected:** 12 lines, three with `reused`, and `Used or held in total:` at most `64 of 80`. **6.** Wait a few minutes and read the balance again: at least 8048.

**The test ends by itself** if a price is higher than reviewed, an answer is lost, or the approved total would be passed. **You stop and send me the output** if it asks for a number other than 55, shows `UNCLEAR` or `CHECK`, or the balance falls by more than our total says. Do not run it a second time.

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

### C4. Reread after C3 (0 credits, offline, no key)

It reads the answers already on your Mac with the corrected mappers and prints counts of quality. It sends nothing and changes no stored answer. It writes only `out/reread.json`.

**1.** Update the folder. This keeps `out/`:

```bash
cd ../agentory-alexandria && git fetch origin claude/agentory-audit-roadmap-64uq8n && git checkout --detach 641c664bd003dd353b4a14697b094ac9ae9eb4f1
```

**2.** Reread:

```bash
deno run --allow-read=scripts/alexandria-smoke --allow-write=scripts/alexandria-smoke/out scripts/alexandria-smoke/run.ts --reread
```

**Expected:** 11 times `read`, once `released   sec-gov/filings/form_d: no stored answer to read`, one line `same company, two tools: predictleads + greenhouse-io: …`, and last `11 stored answers read. Nothing was sent, bought or changed.` The recorded credits add up to 59.

- SEC search: `6 fund_named_after_company`.
- Greenhouse: about 143 `on_further_pages`, as in C3.
- Trends: `points 53`, `weeks.unfinished 1`; and `rising 3, top 12`. `kept 0` is right there: search trends are no company signals.
- PredictLeads jobs: `people_fields_kept` counts recruiter details stored by the older version. They stay on your Mac and go when `out/` is deleted.
- If you see `skipped`, you have your own `inputs.json`. Tell me, and do not delete it.

**3.** Paste both reports into the chat **as text**. Attachments have not reached me. They hold counts, field names and costs, and no provider data:

```bash
cat scripts/alexandria-smoke/out/reread.json
```

```bash
cat scripts/alexandria-smoke/out/report.json
```

**Undo:** nothing to undo. To go back: `git checkout --detach 7bc441733f84a1cd7a7c90f304251e415d0227f9`.

**Not open yet, needs your separate approval:** one Form D call with a filing that exists, at most 5 credits. The preview now shows `At most 5 more credits ($0.010). Already used or held: 59. Together at most 64.` It rises from 6 January, when stored answers begin to expire. Do not run `--live`.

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

## E. The 30-company test

Why, the limits and the costs: `QUALITY_BENCHMARK_PLAN.md`. Every command in this part runs in one folder:

```bash
cd scripts/alexandria-bench/paired
```

Everything you fill in goes into `out/`. Git ignores that folder. `--no-prompt` makes Deno refuse anything the command does not list, such as your environment variables, without asking you.

### E1. Prepare (free, offline)

The list, the customer profile and three empty sheets exist (31 December 2026). What is left is the truth.

**1. A page for each person.** It holds the links and that person's own sheet, and works offline. The six companies you added have search links only.

```bash
for n in a b; do deno run --no-prompt --allow-read=../../.. review.ts --sheet=out/truth-$n.json --companies=out/companies.json > out/review-$n.html; done; ls -l out
```

Person A opens their page like this. Send `out/review-b.html` to person B, who opens it on their own computer:

```bash
open out/review-a.html
```

**2. Each person works alone.** Per company: open the links, write down website, country and size with the page where you saw them, and tick the box. "Unknown" is a good answer. For a company of 11 to 50 people, look for a real number of staff. The page says what is still missing, and works out the fit.

- **Save often:** the button downloads the sheet. To go on another day, put the file into `out/` (step 3) and make the page again (step 1).
- **Start with the first ten.** Step 4 can check those alone, before you do the other twenty.
- **An AI may look for more sources.** It may not write an answer or tick a box. Do not talk about answers before both are done.

**3. Put the saved sheets into `out/`.** It asks before it replaces the older one:

```bash
mv -i ~/Downloads/truth-a.json out/truth-a.json
```

```bash
mv -i ~/Downloads/truth-b.json out/truth-b.json
```

If the browser added a number, like `truth-a (1).json`, use the newest file.

**4. Is there enough evidence?** This shows counts only, never what the other person wrote. For the first ten:

```bash
deno run --no-prompt --allow-read=../../.. paired.ts --companies=out/companies.json --truth=out/truth-a.json,out/truth-b.json --part=first
```

For all 30:

```bash
deno run --no-prompt --allow-read=../../.. paired.ts --companies=out/companies.json --truth=out/truth-a.json,out/truth-b.json
```

**Expected:** "Both sheets are ready." If coverage is too low, both people go on searching alone. If agreement is too low, send me the output first: then a question was unclear. **Nobody changes an answer to match the other person.**

**5. Settle the differences together**, when both have approved all 30:

```bash
deno run --no-prompt --allow-read=../../.. review.ts --settle=out/truth-a.json,out/truth-b.json --companies=out/companies.json > out/review-settled.html && open out/review-settled.html
```

Agreed answers are filled in, and everything else is open with both answers side by side. Read the sources again, decide, tick every company and save.

```bash
mv -i ~/Downloads/truth-settled.json out/truth-settled.json
```

**6. Check all three sheets:**

```bash
deno run --no-prompt --allow-read=../../.. paired.ts --companies=out/companies.json --truth=out/truth-a.json,out/truth-b.json,out/truth-settled.json
```

**Expected:** "The truth sheets are usable." Send me the output. It holds counts and company ids, and at most a country or size where the list was wrong.

### E1a. Instead of E1: the automated reference (free, offline)

AI researches the answers in two separate passes and a script checks every quote. How and why: `../REFERENCE_DATA.md`. **It is not human-reviewed truth**, and every output says so. E1 stays as it is for when people review the answers.

**1. Your list.** Eight companies were replaced on 31 December 2026, with your approval. This keeps a copy, changes only those names, and can be run twice without harm:

```bash
cp -n out/companies.json out/companies.before-2.json; deno eval 'const f="out/companies.json",d=JSON.parse(Deno.readTextFileSync(f)),n={c02:["Tormach","Danuser"],c05:["AGAR Machining & Welding","Tofutti Brands"],c07:["Zocdoc","Owlet"],c09:["Cerebral","Electromed"],c10:["Better Health Physical Therapy","HealthLynked"],c20:["Zion Transport","Toppoint Holdings"],c25:["Albion Construction","Range Impact"],c30:["Northline Growth","Specificity"]};let k=0;for(const c of d.companies){const x=n[c.id];if(!x)continue;if(c.name===x[0])c.name=x[1];if(c.name===x[1])k++;console.log(c.id,c.name)}Deno.writeTextFileSync(f,JSON.stringify(d,null,1));console.log(k===8?"ALL 8 CORRECT":"SEND ME THIS OUTPUT")'
```

**Expected:** eight lines (Danuser, Tofutti Brands, Owlet, Electromed, HealthLynked, Toppoint Holdings, Range Impact, Specificity), then `ALL 8 CORRECT`. **Undo:** `cp out/companies.before-2.json out/companies.json`. For people's truth sheets (E1), make new ones after this change.

**2. Check the reference.** The research runs in the cloud session. On your Mac you only check the file it delivers, `reference/reference.json`:

```bash
deno run --no-prompt --allow-read=../../.. automated.ts --check=reference/reference.json --companies=out/companies.json --part=first
```

**Expected when it is good enough:** "The first ten hold up." Otherwise it lists what is missing. Without `--part=first` it checks all 30, which the paid test needs.

If a line says that a person must decide, open `reference/manual-review.json`. It shows the quotes. Send me your choice with the reason; nobody else fills it in for you.

For E2, use `--automated=reference/reference.json` in place of `--truth=…`. Everything else stays the same, including the typed amount. For the score in E3, use this in place of `paired.ts --truth=… --score=…`:

```bash
deno run --no-prompt --allow-read=../../.. automated.ts --check=reference/reference.json --companies=out/companies.json --score=out/results.json --websites=out/websites.json
```

**Before the score: the web addresses (free, opens public pages, no key).** An answer that differs from the known website is looked at first. It counts as right only if the sites prove that they are one company (`../REFERENCE_DATA.md`):

```bash
deno run --no-prompt --allow-read=../../.. --allow-write=out --allow-net websites.ts --results=out/results.json --reference=reference/reference.json
```

**Expected:** one line per differing address, and `Written to out/websites.json`. "Not proven" counts as wrong. Without this step the score stops and names the addresses. With people's truth sheets, use `--truth=out/truth-settled.json` here and add the same `--websites=out/websites.json` to their score.

A test that was started one way cannot be finished the other way. The two judges in E3 are still people: this mode replaces the truth sheets, not them.

### E2. The first ten companies (DONE on 31 December 2026, do not repeat)

**First: can Apify run anything? Free, read only.** On 26 December it refused every run with "Too many outstanding invoices", also after a payment. The token is typed hidden and is not stored:

```bash
bash -c 'read -rsp "Apify token (hidden): " K; echo; for u in me me/limits; do printf "header = \"Authorization: Bearer %s\"\n" "$K" | curl -sS -K - "https://api.apify.com/v2/users/$u"; echo; echo "@@"; done' | deno eval 'const [m,l]=(await new Response(Deno.stdin.readable).text()).split("@@").map(s=>{try{return JSON.parse(s)}catch{return {}}});const d=m.data,a=d?.effectivePlatformFeatures?.ACTORS,c=l.data,left=c?c.limits.maxMonthlyUsageUsd-c.current.monthlyUsageUsd:null;if(!d)console.log("NOT CHECKED:",m.error?.message??"no answer");else{console.log("Account:",d.username,"\nPlan:",d.plan?.id,"| paying:",d.isPaying);console.log("Runs allowed:",a?.isEnabled??"not stated",a?.isEnabled===false?"| "+a.disabledReason:"");console.log("Left this month: $"+(left===null?"?":left.toFixed(2)));console.log(a?.isEnabled===true&&left>=0.21?"APIFY LOOKS USABLE":"DO NOT START THE TEST")}'
```

**Expected:** `APIFY LOOKS USABLE`. The account name must be the one you paid for. With `DO NOT START THE TEST`, open the Invoices tab under Billing in Apify's console. This reads Apify's own answer about the account, which is a strong sign and no guarantee. If the first run is refused all the same, the test stops there: one request, no charge, no Firecrawl credits.

**Read only, no key.** It shows the plan and what is still missing:

```bash
deno run --no-prompt --allow-read=../../.. run.ts
```

**Expected:** `At most 1170 credits ($2.34) and $0.72 of Apify` for everything, and that it will not start as a whole. That limit concerns the other twenty. The first ten cost at most 290 credits and $0.20.

**Spends, with the automated reference.** Your list has no job boards or SEC checks, so only two providers need accepted terms ([CompanyEnrich](https://companyenrich.com/terms-and-conditions), [PredictLeads](https://predictleads.com/terms_and_conditions), read again on 31 December 2026):

```bash
deno run --no-prompt --allow-net=api.firecrawl.dev,api.apify.com --allow-read=../../.. --allow-write=out run.ts --live=first --automated=reference/reference.json --terms-accepted=companyenrich,predictleads
```

It asks you to type `SPEND 290 CREDITS AND $0.20`. Any other amount: stop and send me the output.

**Who may see the answers:** you, and judges who work for you or on your behalf. Do not publish `out/judge.json` or put it on an open page.

**Spends, with people's truth sheets instead.** Read the terms of each provider first, and leave out any you do not accept: the script then stops and names it. Remove `greenhouse-io` and `sec-gov` if you added no job board or SEC check. For another job board system, use the provider name the script asks for.

```bash
deno run --no-prompt --allow-net=api.firecrawl.dev,api.apify.com --allow-read=../../.. --allow-write=out run.ts --live=first --truth=out/truth-a.json,out/truth-b.json,out/truth-settled.json --terms-accepted=companyenrich,predictleads,greenhouse-io,sec-gov
```

It shows the highest cost, asks you to type that amount, and then asks for the Firecrawl test key and the Apify token. Both stay hidden and are never saved.

**Expected:** one `done` line per company, the total used, and "Finished". Compare the total with the usage pages of Firecrawl and Apify, and send me the output.

- **"STOPPED":** do not start it again. Send me the output. Nothing that was already answered is bought twice.
- **"UNCLEAR" with `--recover=`:** run this within 24 hours, with the id and provider from that line. It is free if Firecrawl finished the request, and costs at most its own price if the request never arrived.

```bash
deno run --no-prompt --allow-net=api.firecrawl.dev --allow-read=../../.. --allow-write=out run.ts --recover=PASTE_ID --terms-accepted=PASTE_PROVIDER
```

**Undo:** purchases cannot be undone. To stop in the middle, press Ctrl+C once: the request that was on its way may still be charged, and stays counted at its highest price.

### E3. The judges and the score (free, offline)

Run everything in `scripts/alexandria-bench/paired`. Nothing here needs a key or can buy anything. `evaluate.ts` and the last step open public pages from your computer; the others use no network.

**1. What a script can check.** Replace `NEW_BALANCE` with the credits Firecrawl shows now and `APIFY_USED` with the dollars Apify shows for 31 December. Without them, leave the last three options out.

```bash
deno run --no-prompt --allow-read=../../.. --allow-write=out --allow-net evaluate.ts --reference=reference/reference.json --before=8053 --after=NEW_BALANCE --apify-used=APIFY_USED
```

**Expected:** websites, fits, one line per claim, tools, spending, failed requests, and which results are still possible. Everything it prints can be sent to me. `out/evaluation-private.json` holds provider answers: **do not send or upload it.**

**2. The judges' pages.** Two people, each with their own page. They must work for you or on your behalf, because the pages hold licensed data. An AI may not answer for them.

```bash
deno run --no-prompt --allow-read=../../.. judge.ts --sheet=out/judge.json --save-as=judge-a.json > out/judge-a.html && deno run --no-prompt --allow-read=../../.. judge.ts --sheet=out/judge.json --save-as=judge-b.json > out/judge-b.html && open out/judge-a.html
```

Each person fills in every line alone and presses Save. The second page is `out/judge-b.html`. Then bring both files back:

```bash
mv -n ~/Downloads/judge-a.json ~/Downloads/judge-b.json out/ && ls out
```

If step 1 listed failed requests, open `out/failures.json` and set `right` to `true` or `false` for each: does "we called it" fit the answer? With none, leave the file as it is.

**3. Collect and score.**

```bash
deno run --no-prompt --allow-read=../../.. --allow-write=out run.ts --collect=out/judge-a.json,out/judge-b.json
```

```bash
deno run --no-prompt --allow-read=../../.. --allow-write=out --allow-net websites.ts --results=out/results.json --reference=reference/reference.json
```

```bash
deno run --no-prompt --allow-read=../../.. automated.ts --check=reference/reference.json --companies=out/companies.json --score=out/results.json --websites=out/websites.json
```

Send me the output of the last command. It holds counts and no provider answers. (With people's truth sheets instead of the reference: `paired.ts --companies=out/companies.json --truth=out/truth-a.json,out/truth-b.json,out/truth-settled.json --score=out/results.json`.)

If I correct how an answer is read, this works the results out again from the stored answers, free:

```bash
deno run --no-prompt --allow-read=../../.. --allow-write=out run.ts --rebuild
```

### E4. The other twenty

The script refuses `--live=rest` today, because it can cost more Apify than the $0.30 you approved. My advice for now is not to run it: see `FIRST_TEN_REVIEW.md`. It needs your approval, a new limit and a new commit.

### Clean up after E

Only when the test is finished and scored. `out/` holds licensed provider answers and the names of real companies. Look first, then delete:

```bash
ls -la out
```

```bash
rm -r out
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
