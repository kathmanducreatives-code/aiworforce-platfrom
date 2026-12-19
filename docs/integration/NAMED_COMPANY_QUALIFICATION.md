# Named-company qualification: fix for the D1 stage 2b blocker

**Owner:** Account 1 (mission interpreter). **For:** Account 2 (lead-pipeline deploy, D1 run sheet).
**Branch:** `claude/named-company-qualification`: `3c3c4072`, merged with Account 2's
`51565526` (structured target), and reconciled (§7).
**Status:** implemented and regression-tested offline. **Not deployed.** Deploying is Account 2's
decision on Brain TEST (`jekgwafobrzamoupehnn`) only.

## 1. The blocker (run sheet, stage 2b)

"Qualify AmericanMaid Plastics Inc. as a customer" and "… against our ICP" returned 422
`not_approvable`. The v4 interpreter's schema had no field for a named company, so the model
filed both the company name and the task as `unsupported` REQUIRED items. No `known_companies`
requirement existed for Apify to prove. Apify was connected and was never the problem.

## 2. What changed

| Layer | Change |
|---|---|
| Interpreter (`missionContract/interpret.ts`) | The v4 schema gains `named_companies: [{span, name}]`. A name is admitted only if the request contains it as written. A name-only company becomes REQUIRED `known_companies` with its identity marked **to be researched** (`to_resolve`), never treated as verified. |
| Task vs. ICP | "Qualify … as a customer / against our ICP" is recorded as a `qualification_objective` merge, not a requirement. The ICP is the Company Brain's REQUIRED rules, applied as before and unchanged. `contractProblems` checks that such a merge contains only task words plus the company's own words. |
| Identity-only guard (`contractModeDeps.ts`) | If the only REQUIRED rule left is the company's identity (no ICP rule; Brain exclusions do not count), the request is **asked** ("Which industry, location, size or signal must a customer match?"), never run. Proving who a company is never makes it qualified. |
| Planner (`strategy.ts`) | New capability `apify.company_lookup` (role `discover_companies`, proves `identity`). Named companies start the chain lookup → `apify.linkedin_company_record`. A chain that cannot find a company by name (e.g. LeadOcean people search) is refused, by name. |
| Executor (`namedCompanyLookup.ts`, `multiProvider.ts`) | `harvestapi/linkedin-company` (`apify_linkedin_company_details`, already allowlisted) with `{searches: [names]}`, `maxItems = 5 × names`. The worst case is priced in the plan, reserved in the ledger and capped by the approval, as for every Apify step. |
| Eligibility (`candidateEligibility.ts`) | `known_companies` by name also passes when the names are equal **ignoring case, punctuation and trailing legal form** ("Harbor Molding Inc." = "Harbor Molding"). There is no prefix or fuzzy matching: "Acme" ≠ "Acme Labs". |

### Ambiguity: never guess, never merge

| Lookup result | Outcome |
|---|---|
| Exactly one LinkedIn company page with the same name key | **resolved**. Its record is re-read by URL and checked against the Brain's REQUIRED rules. |
| Two or more pages with that name | **ambiguous**. None is admitted. The step reason says "N different companies have that name …; none was chosen — supply its website or LinkedIn page". |
| No page with that name | **not_found**. Nothing is admitted ("nothing was guessed"). |
| The request names company X but the hand-off is about company Y | A question is asked: "Which company should I qualify?". The two are never merged. |

## 3. Structured hand-off contract (LISA → ATLAS), for Account 2

`lead-pipeline/service.ts` rebuilds the hand-off from the canonical signal row, as before. It now
passes the hand-off's company to the interpreter as structured data, not as text:

```ts
interface StructuredCompany {
  name: string;                 // handoff.company.name
  domain: string | null;        // handoff.company.domain ONLY when domain_verified
  linkedinUrl: string | null;   // null today (hand-offs carry none)
  aliases?: string[];           // an UNVERIFIED domain the signal mentioned: recognised as a
                                // mention of the company in the query, NEVER used as identity
  source: "signal_handoff";
  ref: string | null;           // the signal id
}
// service.ts: structuredCompanyOf(handoff); passed as interpret(query, ws, count, { companies: [...] })
```

Rules:
- **The hand-off company is the company to check only when the request is about it.** Either the
  reading names it, or the whole request is a qualification task about it ("Qualify <name> as a
  customer", "Qualify <name> (<domain>) as a customer", "Qualify this company against our ICP").
  This is decided from the words, so a reading that misses the name still works (the live 2b shape).
- **An open mission with a hand-off is unchanged.** "Find 5 companies we should sell to" plus a
  signal keeps the signal as context and does not become a check of the signal's company
  (integratedAcceptance N1–N5 unchanged).
- **The identifier:** a verified domain is used when present. Otherwise the company is researched
  by name. An unproven domain (e.g. a news site's) is never the identifier.
- **Origin:** `{source: "user_explicit", policy: "signal_handoff", span: <name> [(<alias>)]}`. It is
  shown on the approval card as an assumption.
- **Run time:** the signed contract is replayed (`recompile`), so the hand-off company cannot change
  between approval and run.
- The frontend's current hand-off query (`signalHandoff.ts` at `2511fd98`) is handled as is. **No
  change is needed on Account 2's side.**

## 4. Deployment scope

- **Required: lead-pipeline only.** It is the D1 path (stage 2b = `strategy_plan` with `signal_id`).
  It needs `AGENTORY_MISSION_CONTRACT_V4=enabled`, which is already the case on Brain TEST (the 2b
  refusal came from the v4 interpreter). With the flag off, the legacy path is unchanged.
- Current lead-pipeline: `abc5ca6d` (v24). Since then, the only function change is
  `signalHandoff.ts` (`2511fd98`, the query wording), which this branch includes.
- **Do not redeploy other functions for this.** Many functions bundle `contract.ts` and
  `namedCompanies.ts`, and some bundle `candidateEligibility.ts`. For them, the change is either
  inert (a new merge kind no one else produces) or a narrow widening of name equality to ignore
  the legal form. They keep their current bundles until separately reviewed.
- **pilot-chat is out of scope.** Its v4 card path (flag-gated) would read named companies too, but
  approved chat missions run on the older executor, which cannot find a company by name, and that
  path has no identity-only guard. Leave pilot-chat on its current deploy.
- **No secrets, flags, migrations or database changes.**

### Commands (Account 2, Mac, after approval)

```bash
brain-test deploy-fn --ref <combined head, see §7> --confirm jekgwafobrzamoupehnn lead-pipeline
```

Rollback:

```bash
brain-test deploy-fn --ref abc5ca6d --confirm jekgwafobrzamoupehnn lead-pipeline
```

### Stage 2b retry (after deploy)

1. Plan only: the AmericanMaid hand-off (signal `fbe1521b`) with the frontend's query. Expected:
   HTTP 200, step 1 `apify.company_lookup`, a priced Apify worst case of about $0.02 per name (1 start
   plus 5 items, plus the record read), and `known_companies` = "AmericanMaid Plastics Inc.
   (identity to be researched and proven by name)".
2. Approve and run only with the owner's explicit approval (paid: Apify, a few cents).
3. Outcome is one of: resolved → checked against the Brain's REQUIRED ICP (size, geography,
   industry); ambiguous / not found → nothing qualifies, with the reason stated.

## 5. Known limitations

- **Live actor shape not verified.** The `searches` input of `harvestapi/linkedin-company` is
  assumed to return the same record shape as `companies` (URLs). It is tested offline with the
  record normaliser only. If a live search returns only one top match per name, ambiguity can
  only be detected among what it returns.
- **Apify-only + verified domain:** a company identified by a verified domain takes the existing
  by-domain route (LeadOcean). Finding it by domain on Apify alone is not implemented.
- A request that adds words other than the task ("… after its expansion signal") keeps those words
  as an unsupported REQUIRED item. The frontend query no longer contains them (`72677d0f`/`2511fd98`).

## 6. Tests

`tests/edge-functions/_shared/leadPipeline/namedCompanyQualification.test.ts` (19 tests). It drives the
real strategy handler, contract-mode wiring, planner, ledger, approval tokens and eligibility
engine. The model's answer, Apify and the Brain tables are faked, with synthetic `.example`
companies only.

| Group | Covers |
|---|---|
| N | One named company → `known_companies`; the task is the objective; the ICP comes from the Brain |
| M | Several companies → one requirement, one result each |
| A | Ambiguous names (neither chosen), a similar name (not found), hand-off vs. request conflict (asked) |
| U | Unsupported restrictions still block; identity-only (no ICP, or exclusions only) is asked |
| H | Structured hand-offs: name from the signal, verified vs. unproven domain, open mission unchanged, the frontend's own query end to end |
| P | Lookup → record plan, spend within approval, eligibility checks pass with evidence, outside-ICP not qualified |

Full edge suite: **10,974 passed, 0 failed**. `deno check` is clean for lead-pipeline, pilot-chat,
lisa-monitor, provider-discovery and run-agent.

## 7. Reconciliation with Account 2's structured target (`51565526`)

Account 2's `SignalQualificationTargetV1` (`docs/integration/D1_STRUCTURED_HANDOFF_INTERFACE.md`) and
Account 1's `StructuredCompany` are two sides of one contract. They are now joined.

**The producer–consumer seam.** `service.ts` `structuredCompanyOf(handoff)` reads
`handoff.qualification_target` when present and falls back to `handoff.company` otherwise:

| Target field | → StructuredCompany | Rule |
|---|---|---|
| `company_name` | `name` | as stored |
| `company_domain` + basis `linked_account` / `company_site` | `domain` (identifier) | proven only by the row |
| `company_domain` + basis `unverified` | `aliases` | recognised as a mention, **never** identity |
| `source_signal_id` | `ref` | binds the contract origin to the signal |
| `known.*` (`source_stated`) | — | **not used**: adds no requirement and satisfies none |
| `qualification_objective.criteria = company_brain` | — | the Brain's REQUIRED rules, unchanged |

**Answers to Account 2's questions**

1. **Deterministic contract for hand-offs: yes, when the request is only the hand-off's own task.** If
   the whole request is the qualification task about the target ("Qualify <name> as a customer", the
   frontend's query), `readContract` uses no model call. The contract is built from the target plus the
   Brain (`provenance.model = "deterministic:signal_handoff"`). A request with any other words is read
   by the model, with the target as structured input, so extra restrictions are kept and an
   unsupported one still blocks. In both cases `strategy_run` replays the signed contract (`recompile`).
2. **Routing for `name_only` / `domain_unverified`:** `apify.company_lookup` (`harvestapi/linkedin-company`
   with `searches`), then `apify.linkedin_company_record`. There is no separate company search and no
   additional companies.
   - **Matching rule:** exact name key only (case, punctuation and a trailing legal form ignored).
   - **Records:** a record without a LinkedIn company URL is dropped, so a match always supplies the
     company URL (and its website when it has one).
   - **Outcomes:** more than one match is ambiguous (none admitted); no match is not found.
   - **Consistency:** this matches the rule in `suppliedCompanyIdentity.ts`. A name never resolves by
     itself; the provider's search result is what confirms it.
3. **`known.*` on the card:** they may be shown as "source stated" (as `held_facts` are). They never
   satisfy a requirement; size, HQ and industry come from the record step. The card wiring is not
   built yet (no frontend change in this branch).
4. **Version:** `signal-qualification-target-v1` accepted as is.

**One difference to note:** the target says an unresolved identity goes to **review**. Today an
ambiguous or not-found name writes **no lead row at all**. The run's step reason states why, e.g.
"is ambiguous: 2 different companies have that name …; none was chosen". The binding guarantee
(**never qualified**) holds either way. Writing an unresolved company as a review row can follow if
the owner wants it.

**Verified offline with the hosted AmericanMaid row shape (signal `fbe1521b`), through the real
handler** (`namedCompanyQualification.test.ts` D1–D5):
- **Plan.** 200 `ready` with no model call. The automatic strategy is chosen with LeadOcean connected
  as well, and makes 0 LeadOcean calls with an estimate of 0 records. The steps are `apify.company_lookup`
  (≤ 5 records), then `apify.linkedin_company_record` (1). The Apify worst case is **$0.0241**, within
  the **$0.25** default cap.
- **Contract.** `known_companies` = "AmericanMaid Plastics Inc." (to be researched, origin
  `signal_handoff`). The Brain's REQUIRED size rule is present. There are no unsupported items, and
  the target adds nothing besides the company.
- **Approval enforcement.** All of these buy nothing and write nothing (0 Apify, 0 LeadOcean):
  - no approval → 400 `approval_missing`;
  - an approval below the plan's Apify worst case → refused;
  - a forged plan hash → refused;
  - `max_apify_usd` below the worst case → the plan is never `ready`.
- **Approved run.** Spend stays within the approval and the cap. It makes exactly one lookup for
  "AmericanMaid Plastics Inc." and one record read, and the company comes out `eligible` against the
  Brain.
- **Ambiguity.** Two records share the name: neither is chosen, there is no record purchase, nothing
  is written, and the reason is stated.
- **Outside the ICP.** At size 1001–5000 the company is identified and never qualified.

**Combined baseline.** Every deployed lead-pipeline / lisa-monitor fix is an ancestor:
`a1ab8baa`, `b50a22fa`, `abc5ca6d` (current lead-pipeline), plus `72677d0f` and `2511fd98`. The
pilot-chat line (R3 `6b869e7`, ORION `c2b0c9d`) is not merged here, and lead-pipeline bundles **none**
of the files that line changed. Lead-pipeline's bundle differs from the deployed `abc5ca6d` in 11
files, all from these two changes.
