# ATLAS → Product Intelligence hand-off contract (`atlas-product-handoff-v1`)

| | |
|---|---|
| Owner | ATLAS (lead discovery) |
| Consumers | Account 1: ORION recommendations, Company Brain views, LISA |
| Code | `supabase/functions/_shared/commercial/atlasHandoff.ts` (pure, $0) |
| Tests | `tests/edge-functions/discovery/productHandoff.test.ts`, built on real handler runs over synthetic data |
| Status | Offline. **No consumer reads it yet.** Nothing in Company Brain, LISA or ORION was edited. |

## 1. Principles

1. **No new facts.** The payload is built only from what ATLAS stored:
   - the saved row (`accounts`, `lead_candidates.raw.agentory_pipeline`);
   - the LISA signal the lead names;
   - the D2 assessment;
   - the opportunity score.
2. **Every field says how it is known.** It carries one of the statuses in §2, plus its source and evidence ids.
3. **`synthetic: true` overrides everything.** Fixtures, reserved domains (`.example`, `.test`), `syn-`
   pages and `_synthetic` records are never shown or used as real-world evidence. Their next step is
   always "none".
4. **Unknown stays unknown.** An unresolved field is `{ value: null, status: "unresolved" }`. It is never
   estimated or filled in.
5. **Eligibility and the ORION verdict are one state with two names.** The map is fixed:

   | ATLAS eligibility | ORION `verdict` |
   |---|---|
   | `eligible` | `qualified` |
   | `pending` | `pending` |
   | `ineligible` | `rejected` |

## 2. Field status

| Status | Meaning | Examples |
|---|---|---|
| `proven` | A provider **record** decided it, and the evidence rules allow that record to prove it | LinkedIn identity; HQ country; declared size band (90-day validity) |
| `provider_reported` | A provider's claim | LinkedIn industry label; search-row size or location; a reported job title |
| `source_stated` | Stated by a source LISA read | an article's event, event date, plant location |
| `inferred` | Derived by ATLAS from other fields | the domain, taken from the website URL on the record; a date that isn't source-stated |
| `unresolved` | Not known | no website, no HQ on the record, no size band |

## 3. Payload

```ts
interface AtlasCompanyHandoff {
  version: "atlas-product-handoff-v1";
  synthetic: boolean;
  workspace_id: string; account_id: string;
  identity: {
    name: Field<string>; linkedin_url: Field<string>; domain: Field<string>;
    provider_ids: string[];
    key: string;                      // "domain:x" or "li:<page>", the dedupe key
  };
  discovery: {                        // provenance of the run
    source: string | null; route: string | null; run_at: string | null;
    plan_hash: string | null; providers: string[];
  };
  firmographics: {
    headquarters: Field<string>;
    size_band: Field<string>;         // "51-200" — a band, never turned into a count
    industry: Field<string[]>;        // always provider_reported: a label proves no industry
  };
  eligibility: {
    status: "eligible" | "pending" | "ineligible";
    orion_verdict: "qualified" | "pending" | "rejected";
    basis: "proven" | "provider_reported" | "saved_qualification";
    passed: string[]; open: string[]; failed: string[];
  };
  assessment: {                       // D2 four questions (null when not assessed)
    version; buying_trigger; buyer_fit; product_fit; actionable;
  } | null;
  opportunity: { score: number | null; tier: string; explanation: string } | null;
  signal: {                           // the LISA signal the lead came from
    id; type; summary: Field<string>; event_date: Field<string>; verification; source_url;
  } | null;
  buyer_personas: string[];
  missing: string[];                  // plain-language gaps
  confidence: "high" | "medium" | "low";
  next: {
    department: "ATLAS" | "LISA" | null; action: string;
    requires_approval: boolean; paid: boolean; reason: string;
  };
}
interface Field<T> { value: T | null; status: FieldStatus; source: string | null; evidence_ids: string[] }
```

### Field-by-field sources

| Field | Read from | Status rule |
|---|---|---|
| `identity.name`, `identity.linkedin_url` | `accounts.name`, `accounts.linkedin_url` | `proven` when an Apify LinkedIn page backs it (company search or record); otherwise `provider_reported` |
| `identity.domain` | `accounts.domain` | `inferred` (from the website URL); `unresolved` if absent |
| `firmographics.headquarters` | `account.raw.agentory_pipeline.company_facts.headquarters` | `proven` when the record verified it (or a record geography check decided it) |
| `firmographics.size_band` | the record's `company_size` check reason | `proven` only from `apify_linkedin_company_details`; otherwise `unresolved` |
| `firmographics.industry` | `company_facts.industry` / `accounts.industry` | always `provider_reported` |
| `eligibility.*` | the D2 assessment (else `statuses.qualification`) | see §1.5 |
| `assessment`, `opportunity` | `commercial/companyAssessment.ts`, `commercial/opportunityScore.ts` | deterministic |
| `signal.*` | `signal_events` row named by `lead_candidates.signal_id` | `summary` is `source_stated`; `event_date` is `source_stated` only with a source-reported or published basis |

### Confidence

| Value | When |
|---|---|
| `high` | eligible, with a corroborated trigger |
| `medium` | eligible |
| `low` | anything else, and always for synthetic data |

## 4. Next research step

The rules match ORION's `next_action` in `orionRecommendations.ts`:

| State | Department | Action | Approval | Paid |
|---|---|---|---|---|
| synthetic | none | — | — | — |
| ineligible, excluded or rejected | none | not a recommendation | — | — |
| pending | ATLAS | verify against the open required rules | yes | yes |
| eligible, no trigger | LISA | watch for a dated buying trigger | yes | no |
| eligible, single-source trigger | LISA | corroborate with an independent dated source | yes | no |
| eligible, corroborated trigger | ATLAS | find the decision-maker matching the buyer personas (nothing is contacted) | yes | yes |

## 5. The two directions

### ATLAS → LISA: a discovered company sent for signal research

`lisaResearchRequest(handoff)` returns
`{ kind: "atlas_company_for_signal_research", company: { name, domain, linkedin_url }, look_for, reason }`.

It is **refused** for:
- synthetic data;
- proven-ineligible companies;
- companies with no proven LinkedIn page and no domain, because LISA could not know which company to watch.

**LISA has no intake for this request yet. Account 1 owns that change.**

### LISA → ATLAS: a signal-linked company for identity and qualification

Already implemented: `signalHandoff.buildQualificationTarget` builds `qualification_target`, and the
lead-pipeline handler accepts `signal_id`.

The hand-off is rebuilt server-side from the stored row. It is refused when the signal:
- is unknown;
- belongs to another workspace;
- is contradicted, dismissed or unread.

The resulting lead carries `lead_candidates.signal_id`. This payload's `signal` block reports it as LISA
stated it; a single source stays `single_source` and is never upgraded.

## 6. Storage mapping (M-1)

M-1 is `supabase/migrations-held/20261213120000_pipeline_store_commercial_assessments.sql`. A read-only
check on 2026-12-23 shows it is **installed on Brain TEST**:
- `commercial_assessments` and `pipeline_field_owners`;
- `pipeline_versions` on `accounts` and on `lead_candidates`;
- six functions: `pipeline_patch` and five `commercial_assessment_*`.

`commercial_assessments` has 0 rows. **No hosted migration was applied in this work.**

| Payload part | Stored in | Writer |
|---|---|---|
| identity, discovery provenance, firmographics, qualification checks | `accounts`, `lead_candidates.raw.agentory_pipeline` (existing) | lead-pipeline (`persistRows`), through `pipeline_patch` once P-2 is done |
| `signal.id` | `lead_candidates.signal_id` (existing) | lead-pipeline |
| D2 assessment (four questions) | `commercial_assessments.result`, keyed `(workspace_id, account_id, context_hash)`; `input_summary` holds the hashes | `commercial/assessmentStore.ts` (single flight, budget line). **Not wired.** |
| opportunity score | not stored: recomputed from the assessment at read time (deterministic) | — |
| this payload | not stored: built on read | ORION or the product layer |

**Production blockers** (from `PRODUCTION_PREREQUISITES.md`):
- PSEC-1: browsers must not write `raw`;
- P-2: legacy writers;
- P-3: `memoryWriter` upserts;
- P-4: duplicate-domain accounts;
- P-5: production preflight.

## 7. What Account 1 needs to change (requests, not edits)

1. **ORION signal count.** ORION counts a company's signals by `subject_key ⊇ domain`, so a hand-off lead
   shows 0 signals. It should read `lead_candidates.signal_id`, or `signal.id` from this payload. Test:
   `d2OfflineAcceptance` H3.
2. **Wording.** ATLAS saves `lead_candidates.status = "qualified"` for an *eligible* named company. Use
   the map in §1.5, and don't call a company "qualified" without a corroborated trigger.
3. **Employee count.** The proven size band is not written to `accounts.employee_count`. Show
   `firmographics.size_band` (a band, with its status) instead of a count.
4. **Industry.** On broad discovery every company stays `pending` on industry. ORION must not recommend
   these as "verified". Its tier rules already hold them back, because `verdict` stays "pending".
5. **Exclusions from labels.** The bridge flags a provider label that matches an exclusion (Retail,
   Staffing, Blockchain) as a provider-reported possible exclusion. ORION should show that flag, not hide
   the company.
6. **LISA intake** for `atlas_company_for_signal_research` (§5).
7. **Brain-side industry taxonomy.** The Brain preference "Manufacturing" doesn't match the label
   "Industrial Machinery Manufacturing" in ranking.

## 8. Versioning

- Additive changes keep `v1`.
- Removing or renaming a field, or changing a status rule, means `v2`. The builder and this document
  change together.
