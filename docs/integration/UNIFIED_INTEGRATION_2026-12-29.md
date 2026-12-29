# Latest frontend and backend, integrated: 29 December 2026

**Status: ready for review. Not merged into canonical, not pushed, not deployed.**

| | |
|---|---|
| Branch | `claude/unified-integration-2026-12-29` (local) |
| Tested code | `7a8e3468c9eae724e74d8611e8268156b718259a` (later commits are documents only) |
| Based on | Local canonical `6beb7458` |
| Backend code | Identical to `c3a2bd99`, the core release on Brain TEST. `supabase/` and `worker/` have no differences |
| Migrations, secrets, flags, budgets | No changes |

## 1. Versions before integration

| What | Version | State |
|---|---|---|
| Approved canonical frontend | `6beb7458` (local) | Contains every approved frontend branch |
| Canonical on GitHub | `0258e236` | Five commits behind local |
| Latest tested backend | `c3a2bd99`, `claude/final-core-integration` | Already in canonical |
| Brain TEST: `pilot-chat`, `daily-brief`, `lead-pipeline` | `c3a2bd99` | Same bundle as this branch |
| Newer backend fixes not yet integrated | None on GitHub or this Mac | |
| Local-only approved frontend | `d0883a4d`, `1bf87432`, `f8d62339`, `6beb7458` | In canonical, not on GitHub |

`6beb7458` already contained final core integration, pre-Apify, LISA/ATLAS quality, outreach order, strategic intelligence, 3D agents, Analytics, Workforce, sidebar and glass. Only documents were still outside it.

## 2. What was merged

| Commit | Change | Conflicts |
|---|---|---|
| `73b1c2b1` | `claude/execution-reliability` (`603fdd64`): deployment record | None |
| `5f70690a` | `claude/agentory-audit-roadmap-64uq8n` (`48336018`): LYRA and Content audit, with four read-only probes | None |
| `7a8e3468` | One compatibility fix and its test | - |

Outside documents, the difference from canonical is `src/pages/Agents.tsx` and `tests/frontend/readsMatchSchema.test.ts`.

## 3. Compatibility

**Fixed.** The Agents page read `agent_capabilities.enabled`, a column that does not exist, so capabilities of custom agents never loaded. On Brain TEST the old read fails ("column agent_capabilities.enabled does not exist") and the new one succeeds. The new test compares the frontend's literal column lists with the generated database types. It fails on the old code.

**Checked.** Every action the frontend sends to a function deployed on TEST exists in that deployed version. Of 137 frontend reads, 131 succeed on TEST. The rest are the one fixed here, three in old components no page opens, one unused helper, and two misread by the checking script itself. Nine reads built at run time could not be checked this way.

## 4. Regression on `7a8e3468`

| Check | Result | Baseline |
|---|---|---|
| Edge functions | 11,573 passed, 0 failed | Same |
| Database contract | 584 passed, 1 failed | Same failure |
| Frontend | 1,092 passed, plus 16 Node tests | One new test |
| Infrastructure and deployment safety | 341 passed | See note |
| LISA/ATLAS quality | 74 passed; benchmark output identical to `c3a2bd99` | Same |
| Discovery benchmark | 85 passed; 16 scenarios unchanged | Same |
| Other tests | 14 passed, 2 ignored | Same |
| Production readiness | 280 passed, 1 known gap | Same |
| Types | 23 findings | 23 |
| Lint | 1,248 findings | 1,259 allowed |
| Edge type check, build, build check | Pass | Pass |

**No new failures.** Existing failure: `fencedWrite.contract.test.ts:122`, which depends on the PostgREST version (16.4 on this Mac, 12.2.3 pinned).

Note: three infrastructure tests fail on a plain Mac because it has no `timeout` command. They were run with a stand-in and pass. PR 265 is the permanent fix and is not included.

## 5. Browser acceptance

**Combined commit, sample data.** 18 pages and views at 1440 px, 11 of them also at 820 and 390 px: no script errors and no sideways scrolling. Eight main pages were also opened with failed and empty data. Agent cards, the four agent chats, a saved chat, Workbench, signal detail, lead detail, Learning, approvals, Integrations and the Analytics views were opened.

**Canonical `6beb7458`, real Brain TEST data.** It differs from this branch in code only by the Agents fix. All non-read requests were recorded and blocked.

| Action | Requests |
|---|---|
| 10 pages | Reads, `lisa-monitor` status, and two status checks that are not deployed |
| 4 agent chats | Reads only |
| 26 saved chats, one with a lead-verification card | 105 reads, nothing else |

Nothing tried to call a model or a provider. No discovery, scan or verification was run.

**Not checked:** the combined commit itself signed in to TEST; the provider cards on TEST, because the local launcher does not set `VITE_PROVIDER_DISCOVERY`; Safari.

## 6. Deployment compatibility

**The frontend can run against Brain TEST as it is. No function needs deploying and no migration is needed.**

| Function on TEST | Deployed | Compared with this branch |
|---|---|---|
| `pilot-chat`, `daily-brief`, `lead-pipeline` | `c3a2bd99` | Same |
| `generate-company-brain-draft` | `76da2f30` | Same |
| `provider-connections` | `5ffda067` | Same |
| `company-brain-memory`, `lisa-monitor` | `857740db` | Older. Compatible |
| `run-radar-scan`, `workforce-dashboard` | `8b49289d` | Older industry, geography and goal matching. Compatible |
| `setup-company-brain` | `76da2f30` | Older. Compatible |
| `run-monitoring-scan` | `cc292449` | Much older. The frontend does not call it |

**Not deployed on TEST, so these do not work there:** approving or rejecting in Awaiting You (`approve-and-continue`), LYRA writing and lead research (`run-agent`, `run-lead-action`), image generation, email sending, calendar, and the tool status checks (`tool-availability`, `integration-readiness`). A failed approval shows "Your decision was not saved. Try again." and changes nothing.

### If the owner approves a deployment later

1. Read `scripts/test-env/brain-test deploy-status` and record the live versions.
2. Run `D1_CEILING_USD=0.25 scripts/test-env/d1-spend-snapshot.sh`.
3. Optional alignment of the older functions: `scripts/test-env/brain-test deploy-fn --ref 7a8e3468 --confirm jekgwafobrzamoupehnn company-brain-memory lisa-monitor run-radar-scan workforce-dashboard setup-company-brain`
4. Read the status again and repeat the read-only browser check.

**Rollback:** redeploy each function from its commit in the table above. For the three core functions, the version before `c3a2bd99` is `9fd0d092`. For the frontend, it is canonical `6beb7458`.

`approve-and-continue` must be deployed together with `run-agent`. That lets approved work run and spend, so it needs its own decision.

## 7. Known issues, not changed here

- Content shows "No drafts yet" and zero counts when its data fails to load. It should show an error.
- Usage and costs says "of 0 calls" for provider failures because it leaves out LISA's scans.
- Help & Support does nothing. Some icon buttons on Sequences and Company Brain have no label.
- `/plans/:id` still has the old styling.
- LISA screens only approved-memory exclusions.
- LYRA: the audit found it not ready for live customer testing.
- Northwind's 30-day model spend was $0.2520 against the $0.25 limit on 28 December, so its model work is blocked.

## 8. Left out on purpose

- LYRA Phase A. No code for it exists yet.
- `audit/product-design` (`2689f324`): screenshots and a rejected prototype.
- Uncommitted work in `agentory-premium`, `agentory-devfast`, `agentory-phasec`, `agentory-mrle`, `agentory-rc`, `agentory` and `agentory-v4-test`. Nothing there was touched.
- Older open PRs with their own unapproved changes, including 265, 237 and 198. PR 302 stays open until the owner approves closing it. Its content is already included.

## 9. Recommendation

Ready to become canonical. It adds one small fix, one test and documents to the approved version, with no new failures.
