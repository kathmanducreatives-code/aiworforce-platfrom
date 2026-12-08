# Workforce runtime correction: Brain TEST, 2026-12-08

**Scope:** Brain TEST (`jekgwafobrzamoupehnn`) only. Production is untouched. No hosted migration. No provider call.

## 1. Hosted state and deploy (approved: `270b3ff19` plus the verification flag)

Run everything from the owner's Mac checkout, `~/agentory-brain-test`, using the guarded helper. The CLI token comes from Keychain (`agentory.brain-test.supabase-token`).

| Step | Command | Changes anything? |
|---|---|---|
| Update checkout | `git fetch origin && git checkout claude/brain-v2-integration && git pull --ff-only` | Local only |
| Hosted state | `scripts/test-env/brain-test diagnose` | No (read-only) |
| What differs | `scripts/test-env/brain-test deploy-status --ref 270b3ff19 pilot-chat lead-pipeline daily-brief lisa-monitor` | No (read-only) |
| Deploy plan | `scripts/test-env/brain-test deploy-fn --ref 270b3ff19 <functions it lists>` | No (plan only) |
| Deploy | the same command, plus `--confirm jekgwafobrzamoupehnn` | Yes, the listed functions only |
| Verification flag | `supabase secrets set LEAD_PIPELINE_VERIFY_ENABLED=enabled` (Brain TEST token from Keychain) | Yes, one setting |

### How `deploy-status` works

For each function, `deploy-status` works out which commit is deployed:
- first from the `x-agentory-build` header of an unauthenticated preflight request;
- if that is missing, from the banner of the deployed bundle.

It then bundles that commit and the target exactly as `deploy-fn` would, and compares the two with the build stamp ignored. A function whose deployed commit is unknown is always listed for deployment.

### Which deployed commits are already current for `270b3ff19`

Each function's bundle was built at each candidate commit and compared, with the build stamp ignored:

| Function | Already current if deployed from | Last change in its bundle |
|---|---|---|
| pilot-chat | none | changed at every candidate, up to `270b3ff19` |
| lead-pipeline | `9f0937464` or later | native verification |
| daily-brief | `5a8917706` or later | verification-aware ORION leads |
| lisa-monitor | `a27575f67` or later | real headline extraction |

## 2. Shared workforce intelligence (change A)

- **`workforceIntelligence.loadWorkforceIntelligence(…, { leads: true })`:** the one shared loader now also returns `lead_batches`.
  - Each batch is one ATLAS discovery: plan id, company count, verified / pending / rejected counts, canonical account ids.
  - The verdicts are read through ORION's own `atlasVerification` and the same JSON paths.
  - The read happens only for turns that act on existing companies; every agent turn still gets the plain read.
- **`workforce/leadReferences.resolveLeadReference`:** resolves "previous discovery", "earlier", "pending", "those" and "LISA's companies" to one selection the native verification accepts (`{plan_id}` or `{account_ids}`).
  - It asks one clarification only when several batches genuinely match.
  - A failed read is reported as unreadable, never as "none".
- **pilot-chat `atlas_verify`:**
  - verification on → the native card;
  - verification off → "I found … verification is switched off (LEAD_PIPELINE_VERIFY_ENABLED)", instead of the generic ATLAS text plan.
- **ATLAS planning prompt:** now includes the recorded batches, with the rule "never say they are unavailable, never ask the user to list them".

## 3. Routing trace (change C)

- **On the reply:** every reply built from `replyMeta` carries `metadata.routing_trace` (`routing-trace-1`). It records:
  - understanding (ok, models, repairs);
  - the RequestV1 structure (part ids, objectives, entities, evidence requirements, reference kinds and cardinality, `depends_on`);
  - the workforce decision (including mission tasks and their dependencies);
  - the objective router's decision;
  - the surface, the functions invoked and the fallback;
  - feature flags as on/off.
- **What it never stores:** message text, reference values or secrets.
- **In the log:** pilot-chat writes the same object as one `[pilot-chat][trace]` line.
- **Diagnostic:** `brain-test diagnose` prints the last 15 Northwind turns stage by stage, ATLAS batches per workspace, and the trace log lines.

## 4. Live understanding eval

`scripts/eval/workforce-understanding-live.ts`:
- Runs the hosted `understandRequest` (Luna, with a Terra repair), then the pure `decideWorkforce`.
- Has 30 cases (5 acceptance requests × 3 wordings, plus 5 "entity vs evidence" requests × 3) and 3 runs each.
- Enforces the cap before every call, repairs included: the next call's worst case must fit in what is left of the cap.
- Can reach only api.openai.com. It touches no database and calls no provider.

## 5. Round 1 live evaluation and the semantic correction (round 2)

Round 1, on the owner's Mac:
- 90 reads, 87 passed;
- $0.038 spent;
- no repairs;
- median latency 3.1 s.

All three failures were readings that the parser accepted as well-formed but that had **lost an ask**:

| Case | Reading | What went wrong |
|---|---|---|
| T5a r1 | `source+expansion │ read←p1 │ converse←p2` | "Determine which match our ICP" was read as `read`. The prompt's rule "rankings and superlatives select from what is already held" was applied to companies this same message had not found yet. ATLAS verification was missing. |
| E4c r2 | `source+expansion` | "Which … should we prioritise? Find them first." is one question holding two asks. The recommendation was folded into the discovery part. |
| T5b r3 | `converse:market+expansion` | "Plan it first, don't run anything" made the whole request read as a planning conversation. Discovery and qualification disappeared. |

**Why there were no repairs:** `parseRequestStrict` validates structure only. A well-formed reading with an ask missing passed, so the repair stage never ran.

### Correction

The architecture is unchanged: no new router, and no keyword routing.

- **Ask inventory.** The understanding contract gains `asks`. The model lists every distinct ask in the user's words, with:
  - its kind: `discover_new`, `use_existing`, `qualify`, `evaluate_recommend`, `produce_content`, `opinion` or `instruction`;
  - the part that serves it.
- **Prompt rules** in the Chat Brain prompt:
  - qualifying companies this message will find is `research`, depending on the discovery;
  - a recommendation after discovery or qualification is its own part;
  - one question can hold two asks;
  - planning instructions never remove or merge asks;
  - companies already held and verified may be answered from what is held (`read`); a company question is not automatically research.
- **`understandingCompleteness.checkCompleteness`** compares the reading with the model's own inventory. It runs only when there are two or more work asks. It names:
  - asks with no part;
  - different kinds of work merged into one part;
  - an objective that cannot serve its ask;
  - a qualification of companies about to be found that is not `research`;
  - missing `depends_on`.
- **Repair.** A violation goes through the EXISTING single repair (Terra), with the violation text. If the repaired reading is unusable, the first well-formed reading is kept.
- **Cost of the check.** Single-ask requests never trigger it. Their only extra cost is a few output tokens for the inventory.
- **Directives.** "Prepare/set up the mission", "plan it first" and "mission first" are now `plan_only`. This is the deterministic approval rule, not routing.
- **Trace.** The routing trace records the completeness result: ask kinds, whether a repair was sent, and its result.

### Round 2 eval

- 49 cases and 165 reads.
- New groups: N (unseen compound wording), O (other orders), X (held intelligence), D (explicit negations), P (planning-only) and F (follow-ups).
- T5a, T5b and E4c each get 6 extra runs.
- Metrics:
  - overall, compound-mission and single-capability accuracy;
  - objective preservation and dependency correctness;
  - semantic repairs (sent, resolved, still incomplete, unusable);
  - cost and latency;
  - per-group change against `--baseline`.

Every new expectation is shown to be reachable from an ideal reading in `tests/edge-functions/_shared/workforce/evalExpectations.test.ts`.

## 6. Hosted management authentication

- **What the 401 means:** `diagnose` and `deploy-status` got HTTP 401 "Invalid access token" from the management API. The Keychain token is rejected outright: it is revoked, expired or not a token. A token from the wrong account would get 403/404 instead.
- **Why `deploy-status` stopped:** lisa-monitor has no build-stamp header, so the script fell back to downloading its bundle. The 401 made that download empty. A grep that matched nothing then ended the script under `set -e -o pipefail`. Fixed: an empty result is now reported, and the script continues.
- **`brain-test auth-check`** (read-only). It shows:
  - the Keychain item's dates;
  - the token's shape: `sbp_…`, length, any whitespace;
  - the HTTP status for `GET /v1/projects/jekgwafobrzamoupehnn`.
  It never prints the token.
- **`brain-test store-token`** replaces ONLY the CLI token, and then runs `auth-check`. Run it only after `auth-check` shows the token itself is rejected, and only with the owner's approval.
