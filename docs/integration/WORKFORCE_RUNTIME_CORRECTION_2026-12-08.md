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
