# LYRA and Content: Phase A report

2026-12-29. Code only. Nothing was deployed; no hosted database, flag, secret or budget was touched; no paid call was made.

**State:** all ten confirmed defects are fixed, along with the smaller ones from the audit (B11 to B17). All local test suites pass. Phase A is ready for review and for a decision about Brain TEST. It is not proven in a hosted workspace, and writing quality has not been measured.

## What changed

| Defect | Now | Main code |
|---|---|---|
| B1 Broken replies saved as posts | A cut-off, malformed or empty reply is refused. JSON inside other words is read. Pieces of a bad reply never replace written text | `contentReply.ts`, `memoryWriter.ts` |
| B2 Revisions lost hand edits | The text on screen is what gets revised. LYRA is told which wording is the person's. An edit made while it writes is kept | `contentRevision.ts` |
| B3 Failed saves reported as done | Three tries, then the task fails, the person sees the text and can copy it, and a copy is kept where possible | `memoryWriter.ts`, `run-agent`, `Content.tsx` |
| B4 Chat ignored the request or changed the wrong post | The request and current text are sent. "That post" means this conversation's draft or one named; otherwise chat asks which | `contentOperations.ts`, `pilot-chat` |
| B5 Evidence dropped, claims unchecked | Source, date and verification reach the writer and stay with the draft. Unsupported figures, customers and quotes, and ruled-out claims, block approval | `contentEvidence.ts`, `contentChecks.ts` |
| B6 Approval survived changes, no reviewer | Approval belongs to one version, with reviewer, role, time, findings and accepted warnings. Changing text, structure or image ends it, and that is recorded | migration, `contentApproval.ts`, `content-review` |
| B7 Viewers could edit content | Database rules: owners, admins and editors write; viewers read | migration |
| B8 Viewers could start paid writing | Refused before a task, plan or model call exists, by every route | `contentRun.ts`, `run-agent`, `orchestrate`, `pilot-chat` |
| B9 Outreach matched by list position | Matched by lead id or a unique name. A mismatch, a duplicate or a greeting to someone else is refused and reported | `outreachRecipients.ts` |
| B10 Company Brain partly used | Current audience, every place, angles and exclusions reach the writer. The old audience no longer competes. With the Brain switched off, limits still apply | `contentBrainContext.ts` |

Your approval rules are enforced twice, in the function and again in the database:

- A blocking problem cannot be approved, even if someone "accepts" it.
- A warning needs its own tick, and that decision is stored with the approval.
- If the evidence, the Company Brain or the draft cannot be read, approval is refused.
- The review record cannot be edited or deleted.

**No changes to ORION, ATLAS or LISA logic.** `aiProvider.ts` gained one field that says a reply was cut off. The calendar and performance promises for features that do not exist were removed from the product list and the landing page.

## Tests

| Check | Result |
|---|---|
| Backend | 11,606 passed, 0 failed |
| Frontend | 1,092 passed, plus 16 node tests; the build succeeds |
| Database contracts, disposable Postgres 17 | 63 files. The full run had 2 failures out of 597, both in test data; both files were fixed and pass |
| Deploy safety | 341 passed |
| Types and lint | 23 type findings, the same as before; lint 1,247 against a baseline of 1,259 |
| Weakened on purpose | 23 code rules and 10 database rules broken one at a time. Tests caught all but two code changes: one showed a redundant line, now removed; the other a missing test for two people with the same name, now added |
| Browser | The editor alone, in Chromium, desktop and phone width: warning, blocked, viewer and approved. No page errors |

New: 25 server tests, 7 page tests, 12 database tests, 8 benchmark tests.

**Existing tests I changed.** Checks in eight files pinned the old behaviour: approval set by the browser, a failed save counted as fine, outreach matched by position, and fakes that did not report changed rows. Each keeps its purpose. One database fixture now records a real review, because content can no longer be inserted as approved.

## Remaining limits

- **Never run against a hosted project or a live model.** The writer's role text is stored in the database and I have not seen the hosted copy.
- **Replies are capped at 2,048 tokens.** A long carousel may be cut off. It is now refused honestly instead of saved, but it still costs a call. I recommend raising the cap to 4,096. That can raise cost, so it needs your approval.
- **The checks find unsupported claims; they do not prove truth.** They miss vague claims without a figure, name or quote. They do no sums, so "135 more than last year" is blocked even when both totals are known.
- **Content approved before the migration stays approved without a record** until its next change.
- **A kept copy of unsaved text can itself fail to save.** The page then says so and shows the text.
- **The page shows evidence only through warnings.** A panel with sources and dates needs the design session.
- The whole Content page, signed in with real data, was not opened in a browser.

## Migration

`supabase/migrations-held/20261229120000_content_approval_integrity.sql`, held and not applied. The rollback keeps the review record. Applying twice, rolling back and applying again was tested locally.

It needs `20260911150000_content_version_empty_draft.sql` first. No existing row is rewritten.

**Order: database, then functions, then frontend.** Between the first and last step the old Approve button is refused, and nothing is lost. With the new frontend but no migration, approval answers "not ready" and nothing else breaks.

**For Brain TEST, follow `TEST_DEPLOY_RUNBOOK.md` instead:** only `content-review` and `pilot-chat` go there, because the writing functions are not hosted on it.

Functions that share changed code, for an environment that hosts them all: `content-review` (new), `run-agent`, `orchestrate`, `pilot-chat`, `run-lead-action`, `run-monitoring-scan`, `lead-pipeline`, `daily-brief`, `generate-company-brain-draft`, `setup-company-brain`, `unlock-founders`. No new secret or flag.

Before applying, run read-only checks 1 to 6 from the audit on Brain TEST: deployed functions, live role text, content counts, damaged drafts, approved posts edited later, and versions in the wrong workspace.

## File ownership

| Files | Owner |
|---|---|
| `_shared/content*.ts`, `outreachRecipients.ts`, `content-review/`, `src/**/content/**`, `src/pages/Content.tsx`, `scripts/content-bench/`, this migration | This workstream |
| `memoryWriter.ts` (writing agents only), `run-agent`, `orchestrate`, `pilot-chat`, `aiProvider.ts` | **Shared.** Changed here; please merge before editing nearby |
| `tests/db-contract/bootstrap.sh`, held-migrations README | Shared; one entry added |
| LISA, ATLAS, ORION, discovery, monitoring | Account 2 or their current owner; not changed |

Note to paste to Account 2:

> Phase A for LYRA/Content is on `claude/agentory-audit-roadmap-64uq8n`. It touches `memoryWriter.ts` (scribe and penn paths), `run-agent` (role check at the start, content and outreach preparation, save reporting), `orchestrate` (role check for writing requests), `pilot-chat` (compose and revise), and `aiProvider.ts` (`truncated`). `writeMemoryFromAgentResult` now returns what was saved. Penn drafts must carry `lead_id` or a unique name. Held migration `20261229120000` must go in before the functions. Please say if you have open changes in these files. Nothing is deployed or applied.

Note for the design session:

> The Content editor gained: findings above the draft, a tick box per warning, a copy button, a panel for text that could not be saved, a line showing who approved, and read-only mode for viewers. Existing styles were reused. Please review the wording and placement, and propose an evidence panel (source, date, verification). Two small points: the sticky action bar overlaps the "Visual" card on short windows, and a viewer still sees disabled buttons rather than none.

## Next phase

| | Ready? |
|---|---|
| Review and merge of Phase A | Yes |
| Brain TEST: checks, migration, two functions, acceptance | Approved 29 December; Account 2 deploys. Covers approval and roles, not writing |
| Writing baseline (`WRITING_BENCHMARK.md`) | Prepared; needs approval for paid model calls |
| LinkedIn and Social Intelligence (`LINKEDIN_INTELLIGENCE.md`) | Plan only. Needs your decision on data sources |
| Scheduling, publishing, calendar | Not started, on purpose |

Acceptance steps for Brain TEST are in the runbook. They make no paid calls.
