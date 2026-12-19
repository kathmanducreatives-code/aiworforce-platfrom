# D1 · Structured LISA → ATLAS hand-off: interface proposal for Account 1

Status: **PROPOSAL, awaiting Account 1's confirmation.** The producer side is implemented and tested
on `claude/d1-discovery-readiness`. No mission-planning, request-understanding or compiler code is
changed, nothing is deployed, and no TEST secret is changed.

## Why

During hosted stage 2b (2026-12-19), the hand-off for AmericanMaid Plastics Inc. (signal `fbe1521b`)
reached `strategy_plan` with `signal_id` set. The planner still interpreted the free-text query, and
every wording came back as REQUIRED `unsupported` items, so `approvability()` refused the plan with
HTTP 422. The server already knows which company the hand-off means, so that knowledge should travel
as structured fields instead of prose.

## The interface: `SignalQualificationTargetV1`

The target lives in `supabase/functions/_shared/signalHandoff.ts`. It is attached as
`SignalAtlasHandoffV1.qualification_target`. That handoff is already rebuilt by lead-pipeline from the
canonical row (`service.ts`: `loadSignal` → `buildSignalAtlasHandoff`), so nothing comes from the
client. Every field is read from the stored `signal_events` row.

| Field | Meaning | Rule |
|---|---|---|
| `source_signal_id` | signal_events id | the row's own id |
| `company_name` | company the signal names | from LISA's stored company (not a model, not the client) |
| `company_domain` + `company_domain_basis` | domain, only if known | basis is `linked_account`, `company_site` or `unverified`; null when unknown |
| `account_id` | linked stored account | null if none |
| `source_url` | the original source | the row's source_url (redirects were already dropped upstream) |
| `signal_type` / `signal_kind` | the stored type and its normalised kind | — |
| `signal_summary` | the source's own headline (or LISA's stored description) | verbatim, at most 300 chars, never generated |
| `published_at` + `published_at_basis` | the source's date | only when the source stated it (publication_date fact or a source-reported event date); otherwise null / `unknown` |
| `identity.status` | `linked_account` · `company_site` · `domain_unverified` · `name_only` | see below |
| `identity.verified` | identity proof before any provider runs | true **only** for `linked_account` and `company_site` |
| `identity.research_required` | fields approved providers must establish | always industry, headquarters_country and size_band; plus identity and domain when not verified |
| `known.{industry, headquarters_country, facility_region}` | values the read source states | basis `source_stated`; reused, never upgraded to verified |
| `qualification_objective` | what the planner should do | `qualify_company`, count 1, criteria `company_brain`, identity research through approved providers only, an unresolved identity goes to **review, never qualified**; no contact enrichment, no outreach, no additional company search |
| `evidence_basis` | why the hand-off was allowed | `verified` or `grounded_single_source` |
| `provenance` | `{built_by: "server", from: "signal_events", row_id}` | — |

For AmericanMaid today:
- identity is `name_only` and verified is `false`;
- `research_required` is all five fields;
- `known.industry` is "plastic housewares processing" (`source_stated`);
- `known.facility_region` is "Kansas" (`source_stated`);
- `published_at` is 2026-11-10 (`source_reported`).

### Unresolved identity is researched, not marked verified

- A grounded article naming the company is evidence that the event happened. It is **not** identity
  proof. The existing rule in `suppliedCompanyIdentity.ts` stays unchanged: a name alone never
  resolves, and a name match without domain confirmation is `ambiguous`.
- A domain mentioned by a third-party article is `domain_unverified`. It is a research lead, not proof.
- `verification.verified` on the hand-off stays false for grounded single-source signals.
  `isVerifiedSignal` is unchanged.

## What the planner would do (needs Account 1): proposed consumption

This change is **not applied**. It touches lead-pipeline planning, which Account 1 owns.

1. **Skip prose interpretation for hand-offs.** In `service.ts`, when
   `handoff?.qualification_target` exists, build the mission contract deterministically instead of
   calling `d.interpret(req.query, …)`:
   - one REQUIRED `known_companies` requirement holding `company_name`, plus the domain only when
     `company_domain_basis` is `linked_account` or `company_site`;
   - the workspace's Company Brain applied exactly as today (`brain.ts`);
   - `requested_count` 1.

   The query text is then display-only. The plan hash binds the target, through
   `source_signal_id` and the row's fields, so `strategy_run` rebuilds the same contract with no model
   call (the `recompile` path).
2. **Research the identity through approved providers.** For `name_only` or `domain_unverified`, the
   entry capability is identity resolution through Apify:
   - `apify.company_search` or `apify.linkedin_company_record`, inside the plan's Apify cap;
   - a candidate counts only when the provider's company record matches the name **and** supplies a
     domain or LinkedIn company URL, under the existing ambiguity rules;
   - one company only, with no additional company search.
3. **Qualify only with provider-confirmed identity.** `size_band`, `headquarters_country` and
   `industry` come from provider records. `known.*` values may be shown as "source stated" but never
   satisfy a requirement on their own. An unresolved or ambiguous identity ends as `review`, never
   `qualified`.
4. **Bind the lead to its signal.** The lead's `signal_id` = `source_signal_id`, as today through
   `projectPipelineLead(..., { signalId })`.

## Questions for Account 1

1. Is a deterministic contract for hand-offs (step 1) acceptable, or should the compiler accept the
   target as a structured input instead?
2. Should a `name_only` known company route to `apify.company_search` first, or to
   `linkedin_company_record` with a name lookup? Which matching threshold applies?
3. Should `known.*` source-stated values appear on the plan card as "already held" (as `held_facts` do
   today)?
4. Is there a version/name preference: `signal-qualification-target-v1`?

## Tests

`tests/edge-functions/_shared/d1StructuredHandoffTarget.test.ts` has 4 offline tests using hosted row
shapes:
- all authoritative fields for AmericanMaid, with a name-only identity that must be researched;
- verified only for a linked account or the company's own site, and a third-party domain is not proof;
- dates only when the source stated them, and summaries are verbatim and bounded;
- the target is built from the row only, refused rows carry none, and the result is deterministic.

The existing hand-off suites still pass: 428 tests across the hand-off files and the frontend hand-off
tests. In the wider LISA/lead-pipeline sweep (1575 passed), there is 1 failure (`gptPackExecution` "the
GPT plan converts…"). It fails identically without this change.

## Sequence once confirmed

1. Account 1 lands the compiler fix and/or the planner consumption (steps 1–4).
2. Combined offline rehearsal: AmericanMaid plan built from the target, with the Apify identity step
   inside $0.25 and LeadOcean ≤ 5 or unused.
3. One lead-pipeline deploy to TEST, with separate approval.
4. Plan shown to the owner, then paid execution with separate approval.
