# Dashboard → ATLAS discovery: entry, targeting and approval fix (2026-11-29)

## What manual testing reported

"Find ICP-matching accounts" failed from the dashboard in both Northwind and a new "LISA Fixture Lab" workspace. The error was "Action could not continue because conversation context was missing."

The form was also prefilled with the wrong values:
- Industry showed **B2B** instead of Manufacturing/Distribution.
- Company size showed **1–50** instead of 10–200.

## Root causes

All four were reproduced through the real pilot-chat handler before being fixed.

1. **Wrong entry shape.** `Workflows.tsx` and `FirstRunHelper.tsx`, and also `AskPilotAboutPage.tsx`, called `pilotChat` directly. They sent an `action_source` with no `conversation_id` and no `entry: "page"`. pilot-chat therefore treated each launch as a card action that had lost its conversation, and refused it with a 400. Correcting the form fields could not help.
2. **Wrong prefill source.** The prefill read the seller's legacy `company.industry` and `company.category`, and fell back to the hard-coded defaults "B2B" and "1–50". It never read the canonical `target_customer`. Those values travel in the prompt and override the Brain downstream.
3. **Prompt read as a negation.** The prompt said "…Use ICP search, **not hiring** signals." pilot-chat's negation guard reads that as a requirement for companies that are not hiring. Even after cause 1 was fixed, every run stopped at a clarification question.
4. **Approval skipped (latent).** The launchers sent `confirmed: true`. With cause 1 fixed, this would have skipped the costed Start card and delegated paid discovery straight from the form.

## Fix

**Page entry.** Launches now go through `workflowLaunchCommand` (`src/lib/workflows/launch.ts`) and then `sendAgentCommand`. That sends `entry: "page"`; pilot-chat creates a conversation bound to the workspace and the chat opens on it. A workspace with no conversations works.

**Never an approval.**
- The launch command strips `confirmed`.
- pilot-chat ignores `confirmed` on any request that arrives without a conversation (`isPreConfirmed` requires one).
- Discovery always shows the mission preview and Start card first.

**Canonical targeting.** `src/lib/workflows/brainTargetingDefaults.ts` reads `target_customer` through `normalizeCompanyBrain`: industries, geography, size range, personas. A test checks it against the server's `radarTargeting(compileCompanyBrainContext(...))` for both v2 Brains and legacy-only Brains. When the Brain says nothing, fields stay **empty** rather than guessed, and the prompt asks to use the Company Brain targeting and exclusions for everything else. The compiled mission on the Start card targets Manufacturing.

**Prompt wording.** The prompt now says "Search by ICP fit (company search)." It contains no negation, and a test enforces that.

**Card rule unchanged.** A real card action that arrives without its conversation is still refused.

## Regression coverage

`tests/edge-functions/_shared/dashboardWorkflowEntry.test.ts` has 10 tests and uses the real handler on a fake network, so no provider is called:
- a new workspace with no conversations, with a Northwind-shaped Brain and with an empty Brain;
- forged `confirmed: true`;
- canonical parity with the server's targeting;
- the empty-Brain case;
- the prompt negation check;
- a static check that no page launcher calls `pilotChat` bare or pre-approves.

## For the ATLAS V5 session

No ATLAS code was changed. Dashboard launches now reach the normal Chat Brain lead route, which compiles the mission, previews it and waits for Start. They carry `metadata.workflow_id`, `workflow_inputs` and `force_source: "icp_company_search"`. pilot-chat does not read `force_source` today. If ATLAS V5 wants the dashboard to pin the discovery source, read it there.
