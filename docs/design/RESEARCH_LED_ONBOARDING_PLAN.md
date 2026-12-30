# Research-led onboarding: audit, gaps and implementation plan

2026-12-29 · branch `feat/research-led-onboarding`, from canonical `d947153c` · **plan and offline prototype only**

Nothing was run on Apify, Firecrawl or a paid model. Nothing was deployed, and no setting changed. Scraper contracts were read from Apify's public listing pages, which is free.

> **Status, 2026-12-29: built on `feat/research-led-onboarding`, off by default (`VITE_RESEARCH_ONBOARDING=true`). Merged into the canonical branch 2026-12-30 (`b0168f62`), not deployed.**
> Rehearsed only with made-up provider answers. No Apify, Firecrawl or model call has been made.
>
> **To turn it on, in this order:** deploy `generate-company-brain-draft` (no migration), then build the frontend with the flag. The screens need the new function; the old screens work with either.
>
> **Found and fixed while building**
> - The older draft code fills gaps with software-sales templates (RevOps buyers, "Facilities Manager" as an exclusion). Drafts made by this flow never do, because the person is told what each suggestion rests on. The older flow is unchanged.
> - The finish screen was skipped, because the refreshed "complete" status redirected first. Fixed in both flows.
>
> **First research, decided 2026-12-30:** a new account gets 10 credits once, added when its owner authorizes the reading (`firstResearchCredits.ts`). Off unless the server setting `FIRST_RESEARCH_CREDITS=true`. Once per person, recorded on the sign-in account, because a member can delete a workspace and its ledger with it. Needs a confirmed email, an account under 30 days old, and a workspace with no credit history or finished Brain. At most 50 grants per UTC day, checked before each grant, so simultaneous requests can pass it slightly. No migration. A person with several email addresses can still get it several times.
>
> **Still open:** one live check of the LinkedIn reader's output; the older `research_company` and `research_founder` requests still reserve no credits.

## 1. The answer

**Most of the workflow is already built, but the LinkedIn half cannot work today.** Website reading, drafting, evidence, activation and safe saving all exist and should be reused. Three things stop the experience you described:

1. The setup screens have no field for the company's LinkedIn page.
2. If they did, the read would almost certainly fail. The first scraper needs LinkedIn login cookies we never send. The second expects a list and we send text.
3. Facts, suggestions and disagreements are told apart during research, then flattened into "confirmed by founder" when saved.

No new research system is needed. The fix is one scraper swap, a stricter contract around the existing calls, and a new set of screens.

## 2. The scraper question

You described one Apify scraper that takes both a website and a LinkedIn URL. **One does exist in the repo: `pvalyou/company-record`.** It is connected only to funding checks on leads, not to Company Brain.

| Scraper | Accepts | Where it is used | Evidence | Price per company | Verdict for onboarding |
|---|---|---|---|---|---|
| `curious_coder/linkedin-company-scraper` | LinkedIn URLs, **plus required login cookies and browser id** | Company Brain, first choice | 0 runs on our account. Publicly 0 successes in the last 30 days | Free | **Remove.** We never send cookies, and should not |
| `apimaestro/linkedin-company-detail` | `identifier`, **a list** | Company Brain, backup | 0 runs on our account. Our code sends `identifier` as text | $0.005 | **Remove.** The input does not match its contract |
| `harvestapi/linkedin-company` | `companies`: list of LinkedIn URLs | Lead research | Approved and proven here, 7–15 s. Publicly over 99.8% successful in 30 days | $0.004 + $0.00005 start | **Use this for LinkedIn** |
| `pvalyou/company-record` | Domain, website URL, LinkedIn URL or name | Lead funding checks | Two real records in the repo. A company it has not seen takes minutes: one read here passed 10 minutes | $0.005 basic (our catalog still says $0.02) | **Optional, later.** Too slow and too little used to block a first session |
| Firecrawl map + page reads | Website URL | Company Brain | Working path, 1 Firecrawl credit per page | About 9–11 Firecrawl credits | **Keep for the website** |

**Recommendation:** keep Firecrawl for the website and use `harvestapi/linkedin-company` for LinkedIn. The user still enters both URLs in one step. This is better than the single scraper for a first session because each source returns in seconds, shows its own page and quote, and can fail without losing the other.

`company-record` classifies companies with AI. Its categories, customer types and market figures must be treated as suggestions, never as facts. It is worth a later trial as a "deeper profile" that arrives after activation.

## 3. What already supports the workflow

| Step you asked for | Today | Where |
|---|---|---|
| 1. Enter website and LinkedIn | Website only | `GuidedSetup.tsx`; `CompanyForm.linkedin_url` exists with no input |
| 2. Authorize research | Founder profile only | `consent === true` on `research_founder`; none on `research_company` |
| 3. Collect with approved providers | Website works; LinkedIn does not | `companyWebsite.ts`, `companyLinkedIn.ts` |
| 4. Generate a full draft | Works | `generateBrainDraft.ts`, under the model spend ceiling |
| 5. Fill the fields | Works, sources not shown | `mapDraftToV2` |
| 6. Confirm suggestions, ask what is missing | Data exists, screens ignore it | `needs_confirmation`, `missing_fields`, `suggested_fixes` |
| 7. Review and activate | Works | `activate`, version checks, role checks |

Reused as they are: page choice and classification, tagged claims, the refusal to invent proof, the eight activation requirements, origin-aware saving, version checks, role checks, autosave, stored research runs and the offline fixture mode. The 175 existing tests in this area pass.

## 4. Exactly what is missing

Severity: **A** blocks the experience, **B** makes it untrustworthy, **C** is quality.

| # | Gap | Severity | Evidence |
|---|---|---|---|
| 1 | No company LinkedIn field in setup | A | Only the founder's profile can be entered |
| 2 | LinkedIn scrapers do not match their contracts | A | Section 2 |
| 3 | A new workspace has no credits | A | Credits are granted only to approved beta workspaces, and a gated read is refused without them |
| 4 | Company research has **no spend gate** | A | A code comment says the credit system covers it. `research_company` calls the providers directly and never reserves a credit |
| 5 | No time limit, charge cap or run id on Apify calls | A | Plain request: no `maxTotalChargeUsd`, no timeout |
| 6 | A double click or reload pays twice | A | No reuse of a stored run, no idempotency key |
| 7 | LinkedIn is skipped when Firecrawl is unavailable | B | Early return `firecrawl_not_configured` |
| 8 | LinkedIn failure is silent | B | The reply holds only `company_linkedin: null`, with no reason |
| 9 | Disagreements are never noticed | B | Offline check: a website for one company and a LinkedIn page for another merged into one draft with no warning |
| 10 | The draft trusts research sent by the browser | B | `draft` reads `company_research` from the request, not from stored runs |
| 11 | Sources are lost on save | B | Everything becomes `founder / "Confirmed during onboarding."` |
| 12 | Built-in generic suggestions look researched | B | "Founder / CEO", "Head of Sales" shown as the AI draft. The draft reply does not report fixture mode |
| 13 | LinkedIn details misread | B | Offline check: member count 48 saved as team size although the declared band is 11–50. First office saved as location although headquarters is another city |
| 14 | **The chosen goal never reached the recommendations** | B | It was saved, but in words ("Find qualified companies") where the dashboard looks up codes (`find_leads`), so everybody got the general suggestion. *Corrected: an earlier version of this plan said the goal was not saved. Fixed with `goalCode()`.* |
| 15 | Company LinkedIn URL is not saved | C | No field for it in the company block |
| 16 | Product facts are read, then dropped | C | Features, use cases, pricing and integrations never reach positioning |
| 17 | Activation help is ignored | C | `suggested_fixes` is returned and not shown |
| 18 | The finish screen is skipped | C | The redirect fires before `setActivated(true)` |
| 19 | Pages are read one after another | C | Up to 10 sequential reads |

Gaps 4–6 matter beyond onboarding: any editor of a workspace can trigger these reads repeatedly today.

## 5. How a value is labelled

| Label | Meaning | Rule |
|---|---|---|
| **From your website / LinkedIn** | A stored page or profile says it | Needs a run id, a URL and the supporting text. Set by the server |
| **Suggested** | A model or built-in rule proposed it | Always shows its basis. Never counts as confirmed until a person confirms |
| **Sources disagree** | Two sources give different values | Neither is chosen. The user picks one or writes their own |
| **Not found** | No source says it | Left empty and asked about if it matters |
| **Confirmed by you** | A person accepted or typed it | Keeps the original source beside the confirmation |

Rules for disagreements:

- Compare name, website domain, headquarters, founding year, description of customers, and size. Ignore formatting differences.
- **Different website domain on the LinkedIn page:** stop and ask "Is this your company?" before drafting. This catches a wrong URL.
- Size uses LinkedIn's **declared band**. Member count is never used as staff.
- LinkedIn's industry and the product category are different things. They are shown separately and are not a disagreement.
- Goals, customer profiles, buying signals and exclusions are **always suggestions**, even when the site strongly implies them.

**Storage without a schema change:** the Brain profile is JSON and already has an `evidence` block. Add `evidence.fields[path] = { kind, run_id, url, confirmed_at }`. The server builds it from stored runs and ignores what the browser claims, using the approach `resolveUpdateProvenance` already takes. The normalizers must carry this key through.

## 6. The experience

Five stages, one decision at a time. The prototype shows all of them.

1. **Start.** Two fields: website and LinkedIn page. LinkedIn is optional.
2. **Authorize.** The same card shows what will be read, by which provider, and the most it can use. Pressing the button is the authorization. It covers this one run.
3. **Research.** One line per source with its real state. No invented percentages. Findings appear when their source returns.
4. **Review the draft.** Settle disagreements first. Every other value shows its source, opens to its evidence, and can be edited.
5. **Confirm.** Goals, customers, buying signals, exclusions, then only the questions research could not answer.
6. **Activate.** One summary, then the shared Brain goes live for all four agents.

If something fails:

| Situation | What the user sees |
|---|---|
| LinkedIn fails | Website draft continues. Size and headquarters are listed as not found. Retry needs a new authorization |
| Website fails | LinkedIn draft continues with fewer facts and more questions |
| Both fail | One short description, then suggestions built from it |
| Thin website | Says only the homepage was readable, and does not state a category |
| No credits | Says so before anything runs, with setup by hand as the way forward |

## 7. Implementation phases

No database migration is planned. Each phase is a separate change with its own tests.

### Phase 1: make research safe and correct (server)

- `companyLinkedIn.ts`: use `harvestapi/linkedin-company` through the existing `buildCompanyEnrichmentInput` and `normalizeCompanyActorItem`. Remove the other two defaults. Read the declared size band and the headquarters entry.
- `research_company`: accept `sources: ["website"]` or `["linkedin"]`, so the screen makes two independent calls with real states. Without the parameter it behaves as before.
- Require `authorization: { id, accepted_at, max_credits }`. Refuse without it.
- Reserve and settle through `authorizeProviderCall` / `settleProviderCall`. The key is workspace + source + normalized URL + authorization id, so a double click cannot pay twice. Before reserving, reuse a completed run of the same URL from the last 30 days.
- Apify: time limit, `maxItems`, `maxTotalChargeUsd`, run id and actual cost recorded. Firecrawl: 8 pages, 3 at a time, time limit per page.
- Return per source `{ status, run_id, reason, retryable, reused }`.

### Phase 2: make the draft honest (server)

- `draft` accepts `run_ids` and loads the research itself, for this workspace only. Browser-sent research is no longer used for sources.
- New pure module `companyBrainReconcile.ts`: takes stored runs and returns facts, disagreements and missing fields.
- Mark each drafted value as source, model suggestion or built-in rule. Return `provider_mode`.
- Copy features, use cases, pricing and integrations into positioning with their pages.
- `save_draft` / `activate`: write `evidence.fields` on the server.
- Fix the goal: match the saved words to the codes the recommendations use (`src/lib/workflows/goalCode.ts`). Save the company LinkedIn URL and founding year.

### Phase 3: the screens

- Replace the six `GuidedSetup` steps with the approved prototype, behind a flag that is off by default.
- Reuse autosave, version merging, `buildSavePatch` and the activation path. Research run ids go into saved progress, so a reload resumes without paying.
- Show `suggested_fixes` when activation is refused. Fix the skipped finish screen.
- Keep "Set up by hand".

### Phase 4: controlled live check (needs separate approval)

- Offline rehearsal on fixtures, then one company on TEST with a stated cap.
- Turn on for new workspaces only after you approve the result. **Existing Brains, Northwind included, are never re-researched automatically.**

### Later, optional

- Trial `company-record` as a background "deeper profile", with every AI-classified value shown as a suggestion.

## 8. Cost of one onboarding

| Item | Most it can use | Basis |
|---|---|---|
| LinkedIn | $0.00405 | Published price, 1 company + 1 start |
| Website | 9 Firecrawl credits | 1 map + 8 pages at 1 credit each. The dollar value depends on your Firecrawl plan and is not set in the code |
| Draft | One model call, up to 3,000 output tokens | Existing limit, under the $0.25 workspace ceiling |
| Retry | A new authorization | Nothing retries on its own |

I have no measured cost for a full live run. Phase 4 would give one.

## 9. Tests

- **Contract:** the exact input sent to each provider, checked against its published schema. This is the test that would have caught gap 2.
- **Money:** no authorization, no credits, double click, reload, time-out, cap reached, reuse of a stored run.
- **Truth:** disagreement, wrong company, thin site, one source missing. A suggestion can never be saved as a fact. A forged source from the browser is ignored.
- **Isolation:** a run id from another workspace is refused. A viewer cannot research.
- **Screens:** desktop, phone, keyboard, reduced motion, reload at every stage.
- The 175 existing tests stay green.

## 10. Rollback

Phases 1–2 keep the old request shape working, so the current screens are unaffected until the flag is on. Turning the flag off restores today's setup. `evidence.fields` is ignored by older code. Function deploys keep the previous version recorded for rollback.

## 11. Decisions needed

1. **Look and flow:** approve the prototype, or say what to change.
2. **LinkedIn scraper:** approve switching Company Brain to `harvestapi/linkedin-company`.
3. **Who pays for the first research:** new workspaces have no credits. **Decided 2026-12-30:** 10 credits, once per person, through the existing credit system (see the status note).
4. **Live check and deploy:** asked for separately, after phases 1–3 pass offline.
