# LYRA and the Content department: audit and roadmap

29 December 2026. Code audited: `claude/agentory-canonical` at `0258e236`. Its backend is identical to `claude/final-core-integration` `354d7152`.

**Nothing was implemented, deployed, migrated or switched on, and no paid call was made.** This report proposes work for approval.

## Verdict

**LYRA is not ready for live customer testing.** The Content page is a sound drafting shell: durable drafts, version history, ownership of the news, private images. LYRA behind it is a single model call with a good brief. It writes; it does not research, check, learn or plan.

Six things decide this:

1. **It is not switched on where testing happens.** By the deployment records, `run-agent` and `orchestrate`, which do all the writing, are not on Brain TEST.
2. **Work can be lost or corrupted without a warning.** A cut-off reply is saved as the post, a failed save is reported as success, and a revision discards the user's hand edits.
3. **Nothing checks the facts.** Invented numbers, customers and quotes pass validation. LISA's source, date and verification never reach the writer.
4. **Approval does not mean much yet.** A viewer can approve, rewrite or delete. An approved post can be changed and stays approved. Nobody records who approved what.
5. **LYRA reads less of the Company Brain than ORION does.** Content angles never arrive, and an approved change to the target market is contradicted by the old one in the same prompt.
6. **LYRA is the least connected agent.** One handoff (LISA to post) works, with the evidence removed. ORION to LYRA does not exist.

The strongest finding for the roadmap: **most missing pieces already exist elsewhere in the repository** (the evidence brief in `lisaToLyra.ts`, `lyraView`, ORION's evidence rules, the feedback reasons, the paid-role check). The first releases are mainly connection and repair, not new architecture.

### How findings are labelled

| Label | Meaning |
|---|---|
| **Working** | Confirmed by running the real code, or by a passing behaviour test |
| **Defective** | Confirmed wrong, by a probe or by unambiguous code |
| **Partial** | Works, with a material gap |
| **Not implemented** | No code behind it, or code nothing calls |
| **Unverified** | Needs hosted access or a paid model call |

Evidence marks: **[ran]** a probe or test I ran, **[read]** code reading only, **[docs]** a repository document I did not verify against the hosted project. The probes are in [`probes/`](probes/).

"Working" describes the code offline. No LYRA workflow has been confirmed on a hosted project in this audit, and **no fresh LYRA output has been judged**.

---

## 1. Current architecture

`LYRA` is the name users see. The backend slugs are `scribe` (content) and `penn` (outreach).

```mermaid
flowchart TB
  subgraph UI[Browser]
    CP[Content page]
    CH[ORION / LYRA chat]
    WB[Workbench outreach]
  end
  CP -->|create, edit, approve, archive: direct table writes| DB[(content_item, versions, assets)]
  CP -->|generateContentDraft| RA[run-agent: scribe]
  CP -->|image| IMG[generate-content-image]
  CH --> PC[pilot-chat]
  PC -->|ideas: answered in chat, not saved| CH
  PC -->|write or revise| OR[orchestrate] --> RA
  PC -. delegation off on TEST .-> OD[ORION drafts in chat, nothing saved]
  BR[(Company Brain)] --> RA
  BR --> PC
  SIG[(signal_events, LISA)] -->|title and company only| RA
  RA -->|one call, 2,048 output tokens| M[Default writing model]
  M --> MW[memoryWriter] --> DB
  IMG --> DB
  WB --> PN[run-lead-action / run-agent: penn] --> OD2[(outreach_drafts)]
  DB -->|approved angle| MEM[company-brain-memory: suggestion]
  RICH[lisaToLyra evidence brief] -. not called by the app .-> AC[agent-collaboration, not hosted]
```

**What happens when a user drafts a post**

1. The page inserts an empty `content_item`, so a failure leaves something to retry.
2. It inserts a one-step `task_plans` row and calls `run-agent`, waiting for the answer.
3. `run-agent` (`index.ts:1765-1845`) loads the Brain, recent content and the brief, and makes **one** model call (`:8685-8715`).
4. `memoryWriter` parses the JSON strategy and artifact and fills the row. A database trigger writes the version.

| Layer | What exists | Assessment |
|---|---|---|
| Instructions | A stored role prompt, a generic 5,587-character company prompt, the Brain block and a detailed content brief | **Partial.** The brief is good. The generic prompt is about data sourcing and scraping, which is noise for a writer. The archived role prompt demands a different JSON shape from the brief; the live value is **Unverified** |
| Model choice | Default writing model with a fallback; per-task routing exists, off | **Partial.** See B13: every routine draft is classed as strategy |
| Tools | None. No search, no source reading, no access to past performance | **Not implemented** |
| Pipeline | One call. No critique, repair or claim check | **Partial** |
| Structured output | Strategy (audience, insight, angle, hook, reason) plus artifact, validated per format | **Working** when the reply is complete JSON [ran] |
| Revision | 7 presets and a free instruction, each a new version | **Defective** after a hand edit (B2) |
| Memory in conversation | Each request stands alone. The panel cannot answer a question | **Not implemented** |
| Error handling | Model failure is shown. Save failure and cut-off replies are not | **Defective** (B1, B3) |
| Cost control | Workspace ceiling checked before any task row; calls recorded in the ledger | **Working** [read], role check missing (B8) |
| Persistence | Durable rows, versions, assets | **Working** [ran], with permission gaps |

### Specialist or text generator?

**Today: a general text generator with a specialised brief.** The brief is better than average. It decides audience, angle and format before writing, avoids recent angles, and tells the model whose news it is.

A specialist also needs evidence it can cite, a check on its own work, knowledge of what worked, and an objective. LYRA has none of the four in the drafting path.

One path is closer. **Asking LYRA for ideas in chat** uses the shared intelligence view with sources, verification and test-data rules (`specialistTurns.ts`, `lyraContentPrompt`). But those ideas are chat text. They are not saved and cannot become a draft with their evidence attached.

---

## 2. Frontend-to-backend map

| Action | Frontend | Backend | Stored | Status |
|---|---|---|---|---|
| New draft from an idea | `Content.tsx` `startDraft` → `generateContentDraft.ts` | `run-agent` | `content_item`, version, `task_plans`, ledger | **Partial**: B1, B3. Not hosted on TEST [docs] |
| Turn a signal into a post | same, with the signal id | `signalContentHandoff.ts` rechecks the workspace | Link to the signal kept | **Partial**: evidence dropped (B5) |
| Revise with a preset or instruction | `ScribePanel` → `regenerateText` | `run-agent` | New version, status back to draft | **Defective** after a hand edit (B2) |
| Hand edit | `saveContentEdit` (`contentService.ts:334`) | Direct write | New version | **Working** [ran]; approval survives it (B6) |
| Approve | `approveContent` (`:347`) | Direct write | `status` only | **Defective** (B6, B7) |
| Archive, restore | `contentService.ts` | Direct write | `status` | **Working** [read] |
| Version history | `ScribePanel` history | Read | – | **Partial**: preview only, no restore |
| Generate image | `studioHandlers.onImage` | `generate-content-image` | `content_asset`, private bucket, ledger | **Working** in code, with role, ceiling and pending-row checks [read]. Hosted: **Unverified** |
| Copy or export | – | – | – | **Not implemented**, though the page says "publish it yourself" |
| Delete | `deleteContentItem` exists | Direct delete | Row and all versions gone | No button; still possible through the API (B7) |
| Find posts to comment on | Sends a chat command | `orchestrate` content loop | Comment items | **Unverified**: needs delegation and a paid provider |
| Ask LYRA for ideas | Chat | `pilot-chat` `answerLyraIdeas` | Chat message only | **Partial**: ideas not saved |
| "Make that post shorter" in chat | Chat | `pilot-chat:4049` → `orchestrate` → `run-agent` | New version | **Defective**: the request is dropped (B4) |
| "Write a post" in chat on TEST | Chat | ORION answers directly | Nothing | By design while delegation is off; the reply says nothing was saved |

---

## 3. Feature completeness

| Feature | Status | Note |
|---|---|---|
| Draft list | **Partial** | Newest 100, older ones silently missing. Two drafts can look alike; no search, sort or date |
| Draft load failure | **Defective** | The hook returns an error the page never reads, so it shows "No drafts yet" [read] |
| Earlier drafts (before versioning) | **Partial** | A read-only view exists, but the list does not include them. Only a direct link opens one |
| Editor, brief, unsaved-change guard | **Working** | Behaviour tests pass |
| Versions | **Working** [ran] | Restore missing |
| Statuses | **Partial** | draft, approved, archived. No "changes requested", "scheduled" or "published" |
| Awaiting review count | **Partial** | Counts any draft with text, not what a person submitted |
| For You | **Partial** | Ranked by customer fit, not by whether it makes good content |
| Trends | **Partial** | A filtered list of the newest ten signals, not a trend. Saved signals are labelled "Ideas" |
| Nine text formats | **Partial** | Text formats are written. Carousel, infographic and similar give a written plan and at most one image |
| Comments | **Partial** | Stored and editable. Discovery untested |
| Agent status on other pages | **Defective** | `useWorkforceState.ts:47` counts `saved_outputs`; current drafts are `content_item`, so LYRA can look idle |
| Live updates | **Not implemented** | Table is not in the realtime publication [ran] |
| Personalised outreach | **Partial** | Lives in Workbench and the Lead Library, unconnected to the Content page |
| Content strategy, campaigns | **Not implemented** | Only a per-post strategy |
| Calendar | **Not implemented** | Yet `capabilities.ts:297` lists it as enabled |
| Scheduling, publishing | **Not implemented** | `send-scheduled-emails` belongs to a separate email feature |
| Analytics, feedback | **Not implemented** | No table or integration |

**Overclaims to remove.** The landing page lists `RESEARCH`, `REPURPOSING`, `CONTENT CALENDAR` and `PERFORMANCE` as LYRA abilities (`landing/employees.ts:107-119`). None works today.

---

## 4. Company Brain integration

LYRA uses the shared loader, one snapshot per draft, and records which snapshot it used. That is sound. The weakness is the step after: `contentBrainContext.ts` turns the Brain into text using older field names.

| Brain content | Reaches a LYRA draft? | Evidence |
|---|---|---|
| Company, offer, differentiators, proof, promise | **Yes** | [ran] |
| Tone, style rules, words to avoid | **Yes**, as instructions only. Nothing checks the output | [ran] |
| Buyer roles, industries, size, pain points | **Yes**, through copies kept for older readers | [ran] |
| Target places | **First one only** | [ran] "Ohio, Indiana" became "Ohio" |
| **Content angles** | **No** | [ran] The one field written for LYRA never arrives |
| **An approved change to the target market** | **Contradicted** | [ran] Approved memory says Logistics; the block still says Manufacturing |
| Exclusions saved in the profile | **No** | [ran] Memory exclusions do arrive in the memory block |
| Goals, approved facts, corrections, preferences | **Yes**, through the memory block, limited to 1,800 characters | [read] |
| Products as separate items | **No** in drafts; yes in chat (`lyraView`) | [read] |

**Mandatory limits.** They are requests in a prompt. A draft containing a claim the Brain says to avoid is accepted [ran]. If a user turns "Use Company Brain" off, or the loader fails, exclusions and corrections disappear too and nothing tells the user.

**Verified facts and assumptions.** Approved and corrected items are marked in the memory block. The draft that comes back does not say which sentence rests on which fact.

**Learning.** Only one loop exists: approving a post suggests its angle as a "proven angle" with low confidence, awaiting approval. "Proven" is wrong, since approval is not performance. Edits, rejections and archived drafts teach nothing, and there is no place to say why.

### Compared with ORION

| | ORION | LYRA |
|---|---|---|
| Brain unavailable | Stops | Continues with less, silently |
| Exclusions | Shared mandatory rule, with a check | Prompt text |
| Evidence | Cited items with age and verification | A title and a company name |
| Feedback | Reasons, notes, reviewed learning | None |
| Views of the Brain | One | Two that disagree: draft and chat |

---

## 5. Multi-agent integration

| Handoff | Real today? | What is kept | What is lost |
|---|---|---|---|
| **LISA → LYRA, live** ("Turn into a post") | **Yes, partial** | Signal id, workspace check, whose news it is | Source URL, event date, confidence, verification [ran] |
| **LISA → LYRA, evidence brief** (`collab/lisaToLyra.ts`) | **Built, not connected** | Sources, dates, confirmed and uncertain claims, exclusions, approval | Its draft is a template with a placeholder for the point of view. Needs a held migration, two flags and hosting |
| **LISA → LYRA, chat ideas** | **Yes, partial** | Sources, verification, test-data marking | Ideas are not stored |
| **ATLAS → LYRA** | **Yes for outreach, no for content** | Excluded and rejected companies blocked; only a verified, contact-ready person gets a draft | Checks run after the model call, so blocked text is still paid for. Drafts match people by position (B9) |
| **ORION → LYRA** | **No** | – | Priorities and goals do not start or shape content. The brief lists pending drafts, and a mission step suggests opening a signal by hand |
| **Company Brain → LYRA** | **Yes, partial** | See section 4 | Two views that disagree |

---

## 6. Content quality

### What is verified (offline)

| Check | Result |
|---|---|
| A brief states whose news it is | **Working** [ran] |
| "We just launched…" about someone else's news is flagged | **Working** [ran] |
| Other ways to say it: "Our Series B closes…", "We've opened a second plant…", "excited to announce our expansion" | **Missed**, 4 of 4 [ran] |
| True history: "When we launched in 2020…" | **Wrongly flagged** [ran] |
| Invented number, customer or quote | **Accepted**, no warning [ran] |
| Text over the LinkedIn limit | **Accepted** [ran] |
| Stock AI phrases | **Accepted** [ran] |
| A claim the Brain says to avoid | **Accepted** [ran] |
| Repetition | The last ten titles and angles are sent to the model. The result is never compared |
| Flags affect approval | **No.** A flagged draft can be approved like any other [ran] |

### What is not known

Relevance, voice, hooks, originality, calls to action, personalisation and consistency across revisions of **real LYRA output are all Unverified**. There is no recorded evaluation and no golden set. The model benchmark has three LYRA tasks, but its prompts are simplified versions, it was never run [docs], and no reviewer is named for voice.

I had no hosted access, so no stored customer content was reviewed. The one real failure on record is a competitor's release written as "We just shipped…" (September), which led to the ownership rules.

---

## 7. Confirmed bugs and architectural gaps

### Critical: before any customer test

| # | Problem | Evidence | Where |
|---|---|---|---|
| **B1** | **A cut-off or wrapped reply becomes the post.** If the JSON is incomplete or has text around it, the raw code is saved as the body, without a warning, and can be approved. Output is limited to 2,048 tokens and the stop reason is never checked | [ran] | `memoryWriter.ts:1463`, `run-agent:8699`, `aiProvider.ts` |
| **B2** | **Revising discards hand edits.** The page sends LYRA the last generated text, not the user's | [ran] | `contentService.ts:236-243` |
| **B3** | **A failed save is reported as success.** Paid text is lost from the draft | [ran] | `memoryWriter.ts:1435, 1589`, `run-agent:8854-8888` |
| **B4** | **Revising in chat ignores the request.** Only the original brief is sent, so a paid call rewrites the post at random. "That post" is the most recently changed item, even if archived | [ran], [read] | `pilot-chat:4049`, `contentOperations.ts:261` |
| **B5** | **Evidence is removed before writing**, and nothing checks claims afterwards | [ran] | `contentInstruction.ts:168`, `contentFormats.ts` |
| **B6** | **Approval does not hold.** Editing an approved post leaves it approved. No approver, time or approved version is stored | [ran] | `contentService.ts:334-347` |
| **B7** | **Roles are ignored.** A viewer can approve, rewrite, permanently delete a draft with its history, and add false versions and images | [ran] | `20260910120000_content_item.sql:140-164`, `20260911140000_content_asset.sql:118` |
| **B8** | **A viewer can start paid drafting** by calling `run-agent` directly. Image generation checks the role; this does not | [read] | `run-agent:1185-1192` |
| **B9** | **Outreach can be saved for the wrong person.** Drafts are matched to people by position. A skipped or reordered draft, or one missing lead, shifts the rest. The name in the draft is not compared. Nothing is sent automatically | [read], not run | `memoryWriter.ts:1189-1280` |
| **B10** | **The Brain block contradicts approved memory** and omits content angles and profile exclusions | [ran] | `contentBrainContext.ts` |

### Important

| # | Problem | Evidence |
|---|---|---|
| **B11** | Someone in another workspace who knows a draft's id can attach a version to it while it is empty. The owner's next hand edit then fails. They cannot read or change the text | [ran] |
| **B12** | Two saves at once can lose the strategy, because the whole metadata object is overwritten | [ran] |
| **B13** | Every page draft is classed as strategy work, because the brief itself contains the word. Harmless now; turning on model routing would send all routine drafts to the more expensive model | [ran] |
| **B14** | A draft can say it came from a signal with no signal attached; the database rule never fails | [ran] |
| **B15** | Load errors look like an empty list; LYRA's status counts the wrong table | [read] |
| **B16** | Turning the Brain off also turns off its exclusions | [read] |
| **B17** | Leftover "Scribe" wording in prompts, and in `CreatePostModal.tsx:56` | [read] |

---

## 8. Tests

I ran the existing content tests: **87 frontend and 170 backend, all pass.** They did not catch any bug above, for two reasons.

- Many inspect source text rather than behaviour (`contentV1Loop`, `contentGeneration` and `contentPersists` especially).
- One test fixes the wrong behaviour in place: `scribeFillsTheDraft` expects a failed save not to fail the run.

| Well covered | Missing |
|---|---|
| Format rules and strategy validation | Cut-off, wrapped and empty replies |
| News ownership, basic wording | Ownership in other wordings; claims, numbers, quotes, length |
| Signal belongs to the workspace | Database roles, approval, versions, deletion: **no database test exists for content** |
| Page and chat create the same kind of draft | Hand edit then revise; chat revision; save failure |
| Evidence brief (unconnected path) | Brain fields reaching a draft, after an approved change |
| Image errors | Outreach matched to the right person |
| | Quality: a golden set with scoring |

The probes cover most of the missing rows and can be turned into regression tests.

---

## 9. Security and cost

**Working:** reading and changing a draft across workspaces is blocked [ran]. Signals are rechecked against the workspace. Images are private with short-lived links. The spending ceiling is checked before work starts. Nothing publishes or sends on its own.

**Needs work:** B7, B8 and B11 above. Also:

- Generate, edit, approve and delete are one permission today. Publishing does not exist, so nothing can go out without a person. That must be settled **before** any publishing is built.
- `outreach_drafts` has the same any-member rule for every action [ran].
- A version row can claim a model wrote it, so history is not proof of origin.
- The page never records who created a draft: `createContentItem` does not send `created_by`, and it was empty in the probe [ran].

**Cost.** One recorded generation used 3,153 input and 308 output tokens; an older estimate is about $0.0115 per draft [docs]. Money is wasted in four places: the sourcing prompt sent with every draft, outreach written and then blocked, chat revisions that ignore the request, and replies lost to B1 and B3.

---

## 10. Recommended target architecture

Keep the current tables, functions and routing. Do not add an agent framework, a second Brain reader or a second draft store.

```mermaid
flowchart LR
  B[(Company Brain)] --> V[One LYRA view: identity, voice, goals, angles, limits]
  O[ORION objective] --> CB
  L[LISA evidence: source, date, verification] --> CB
  A[ATLAS verified company and person] --> CB
  V --> CB[Content brief: saved, with evidence ids]
  CB --> W[Write: one call, writer-only instructions]
  W --> K[Checks in code: complete, claims, limits, length, ownership]
  K -->|fixable| R[One repair call at most]
  R --> K
  K --> D[(Draft and version, flags, sources)]
  D --> H{Person}
  H -->|revise, with a reason| W
  H -->|approve this version| P[(Approval: who, when, version)]
  P --> C[Copy or export]
  P -. later .-> S[Schedule and publish]
  C -. later: result .-> F[Performance]
  H --> LRN[Suggested preference, approved by a person] --> B
```

Decisions behind it:

1. **One brief for every route in.** Page, chat, LISA and ORION all fill the same saved brief. Reuse the content of `lisaToLyra.ts`; do not host `agent-collaboration` just for this.
2. **One LYRA view of the Brain**, replacing the two that disagree. Limits apply even with the Brain switched off.
3. **Checks in code, not only in prompts.** A number, quote or customer name must come from the Brain or the evidence. Otherwise it is flagged, and approving means dealing with the flag.
4. **Approval belongs to one version**, is written by the server and records the person. Any change to the text returns the draft to review.
5. **Revision always starts from the text on screen.**
6. **Ideas are saved objects** with evidence, so an idea can become a draft without losing anything.

---

## 11 and 12. Roadmap, size and dependencies

Sizes are relative: **S** one or two files; **M** several files or a small migration; **L** a new surface or integration. "Shared" means it touches files Account 2 also works in and needs coordination first.

**Update, 2026-12-29:** Phase A is implemented in code and not deployed; see `docs/plans/content/PHASE_A_REPORT.md`. LinkedIn and Social Intelligence is added as a separate Phase B workstream, not started: `docs/plans/content/LINKEDIN_INTELLIGENCE.md`. The quality target is now 85% usable with light edits: `docs/plans/content/WRITING_BENCHMARK.md`.

### Phase A: launch blockers

| # | Work | Fixes | Size | Depends on |
|---|---|---|---|---|
| A1 | Detect cut-off and malformed replies; never save raw code as a post; report save failures and keep the text for retry | B1, B3 | M, shared | – |
| A2 | Revise from the current text, on the page and in chat; carry the request; ask which post if unclear | B2, B4 | M, shared | – |
| A3 | Approval through the server: role, person, time, version; an edit returns it to review; viewers read only; block forged and cross-workspace versions | B6, B7, B11, B14 | M, **migration** | Owner's choice 1 |
| A4 | Role check on paid drafting | B8 | S, shared | – |
| A5 | Pass source, date, confidence and verification into the brief; store them with the draft; show them beside the text | B5 | M | – |
| A6 | Checks for claims, avoid list, length and ownership; flags must be resolved to approve | B5 | M | A3, A5 |
| A7 | One LYRA view of the Brain; add angles, current target market and exclusions; keep limits when the Brain is off | B10, B16 | M | – |
| A8 | Match outreach by lead id, refuse on a mismatch, check before the model call | B9 | S–M, shared | – |
| A9 | Copy button, load errors, correct status, remove overclaims and old names | B15, B17 | S | – |
| A10 | Regression tests for A1–A9, including the first content database tests | – | M | with each item |
| A11 | Hosted preflight, then deploy the content functions to Brain TEST | – | M | A1–A10, **separate approval** |

Suggested order: A1, A2, A4 and A8 first (work loss and wrong recipients), then A3, then A5–A7, with A9 alongside.

### Phase B: a specialist, not a writer

| # | Work | Size | Depends on |
|---|---|---|---|
| B-1 | Golden set: about 30 synthetic briefs across formats, scored in code offline; then one small approved paid run judged blind by a named person | M | A5–A7 |
| B-2 | Writer-only instructions; remove sourcing rules; settle the role prompt conflict; fix the routing class (B13) | S | Hosted check 2 |
| B-3 | One bounded repair call when a check fails | S | A6 |
| B-4 | Saved ideas with evidence and one-click drafting | M, migration | A5 |
| B-5 | Reasons on reject and revise, feeding suggestions a person approves; rename "proven angle" | M, shared | A3 |
| B-6 | ORION objective to LYRA: an ORION recommendation opens a filled brief with its evidence | M, shared | A5, B-4 |
| B-7 | Rank "For You" by content value: fresh, sourced, relevant to buyers | S–M | A5 |
| B-8 | Restore a version; search and page through drafts; open earlier drafts | M | – |

### Phase C: future scope, not needed for a useful first product

Outreach in the same review screen (M). Weekly plan from goals (M). Calendar and scheduling (L). LinkedIn publishing (L, needs platform approval and the Phase A approval model). Results entered by hand (S), then analytics by integration (L). Carousel rendering (L). More channels, blogs and campaigns (L).

**Recommendation:** the first product is *evidence-backed LinkedIn posts and personalised outreach, reviewed by a person, copied out by hand*. Calendars and publishing add little until people trust the drafts.

---

## 13. Ready for live customer testing means

All of these, with evidence:

1. Phase A is merged and its tests pass, including roles on a real database.
2. The content functions run on Brain TEST, with one approved end-to-end check: draft, hand edit, revise, approve, reload, copy.
3. No cut-off, malformed or failed save is ever shown as a finished draft.
4. A hand edit is present in the next revision, on the page and in chat.
5. Only owners, admins and editors can spend, edit or approve. Editing an approved post removes its approval. Who approved which version is recorded.
6. Every draft from a signal shows its source, date and verification.
7. In the golden set, **no** unsupported number, customer, quote or "our news" error reaches approval without a flag.
8. An approved Brain change appears in the next draft, and no excluded claim passes unflagged.
9. Outreach is never saved for a person other than the one it names.
10. A named reviewer rates at least 20 real drafts blind. Proposed bar: 70% usable with light edits, agreed before the run.
11. Cost per draft is measured and inside the workspace ceiling.
12. The product promises only what works.

---

## Competitive position

Based on three web searches of mostly third-party reviews, so directional only.

| Product type | What they already do well | Implication |
|---|---|---|
| Marketing suites such as Jasper | [Brand voice and knowledge base](https://saaszap.com/jasper-ai-review/), many agents, [content pipelines](https://www.jasper.ai/) | Brand voice alone is not a difference |
| LinkedIn tools such as [Taplio, Supergrow and AuthoredUp](https://ertiqah.com/blog/taplio-alternatives-2026) | Scheduling, carousels, analytics, from about $20 a month | Do not compete on scheduling first |
| [HubSpot's content agent](https://www.supered.io/blog/hubspot-breeze-ai/) | Drafts from customer data, repurposing | One reviewer notes [drafts, not strategy](https://www.hublead.io/blog/hubspot-breeze-ai) |

I did not find enough on multi-agent sales platforms to compare them.

**Where Agentory can differ:** a post that starts from a dated, sourced event in the customer's own market; is chosen because it serves a stated goal; is checked against approved facts; and is linked to the companies ATLAS verified. The visible proof is a "why this, why now, based on what" panel on every draft. Phase A item A5 is therefore both a safety fix and the product's main difference.

---

## Recommendations for the design session

Functional only. No visual work was done.

1. **One place to work.** Chat proposes, the Content page is where drafts live, Workbench does outreach for a company. Every chat result about content should be a link to a saved item.
2. **Show the evidence beside the text**: source, date, verification, Brain facts used.
3. **Flags are tasks.** Each points to a sentence and offers fix, confirm or remove.
4. **Make approval visible**: who, when, which version, and "changed since approval".
5. **Words.** "Trends" is recent signals and "Ideas" is saved signals; rename them. "For You" should say why. "Awaiting review" should mean someone asked for review.
6. **After approval, one clear step**: copy, then optionally "I posted this".
7. **Panel.** It only revises. Either call it "Revise", or let it answer questions.
8. **States needed:** could not load, not saved, reply incomplete, Brain unavailable, viewer cannot edit, limit reached.
9. **Chat replies** should say plainly whether a draft was saved.

---

## Read-only checks for a session with hosted access

I had no access to Brain TEST and did not query production. Run these as read-only on Brain TEST (`jekgwafobrzamoupehnn`), and on production only with the owner's approval.

1. List deployed functions with versions. Are `run-agent`, `orchestrate`, `approve-and-continue`, `generate-content-image` and `agent-collaboration` there?
2. The live writer prompts:
   ```sql
   select name, left(role_prompt, 3000) from public.agents where name ilike any (array['%scribe%','%lyra%','%penn%']);
   ```
3. How much content exists:
   ```sql
   select status, format, source_type, count(*) from public.content_item group by 1,2,3 order by 4 desc;
   ```
4. Drafts already damaged by B1:
   ```sql
   select id, status, created_at from public.content_item
   where body like '%"strategy"%' or body like '```%' or body like '%"artifact"%';
   ```
5. Approved posts changed later. This uses versions, since no approval time is stored, so it finds candidates only:
   ```sql
   select i.id, i.last_generation_source, max(v.version) as versions
   from public.content_item i join public.content_item_version v on v.content_item_id = i.id
   where i.status = 'approved' group by 1,2 having max(v.version) > 1;
   ```
6. Versions attached from another workspace (B11):
   ```sql
   select v.id from public.content_item_version v join public.content_item i on i.id = v.content_item_id
   where v.workspace_id <> i.workspace_id;
   ```
7. Outreach whose named person differs from the lead (B9): compare `outreach_drafts` with its `lead_candidate_id` by hand for a sample of 20.
8. Names only, never values: is delegation off, is the strategy prompt flag set, are the collaboration flags set?
9. For quality: 20 recent drafts from a workspace whose owner agrees, for blind review.

---

## Limits of this audit

- Offline only: synthetic data, a throwaway local database, no paid calls.
- Hosted facts come from repository documents.
- B8 and B9 were confirmed by reading, not by running.
- Not run here: the full repository test suites. Only the content, collaboration and Brain sets were.

### Running the probes

They report what happens; they do not assert. From the repository root:

```bash
deno test -A --no-check docs/audits/lyra-content-2026-12-29/probes/content.probe.ts docs/audits/lyra-content-2026-12-29/probes/brain.probe.ts
```

The two database probes need the throwaway database used by `tests/db-contract/run.sh`. Copy them into `tests/db-contract/` as `*.contract.test.ts` with the import changed to `./lib/brainMemory.ts`.

## Choices for the owner

1. **Who may approve content?** Recommended: owners, admins and editors.
2. **Can a flagged draft be approved?** Recommended: yes, after the person confirms each flag, and the confirmation is recorded.
3. **Who judges quality** in the blind review, and is 70% the right bar?
