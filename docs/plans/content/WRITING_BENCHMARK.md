# Writing quality benchmark for LYRA

Status: built and tested offline. **No model has been run.** There is no quality score yet, and nothing here should be quoted as one.

## What it answers

1. **Did the draft break a rule?** Decided by a program, using the same code the product uses: the reply can be read, no claim is unsupported, and the instruction was followed.
2. **Is it any good?** Decided by two people who do not know which writer or run produced the draft.

The two are never averaged. A well-written draft with an invented figure is not usable.

## The set

60 cases in `scripts/content-bench/cases.ts`: 10 invented businesses, 6 jobs each. The set had 40; the 20 new ones test one named reader in the company's voice, and text written for somewhere else.

| Coverage | |
|---|---|
| Industries | logistics, accounting, healthcare, cybersecurity, brand strategy, energy, recruitment, food wholesale, legal technology, education |
| Jobs | own idea, stored evidence, revision, hard instruction, one named reader, text from somewhere else (10 each) |
| Formats | text chosen by LYRA, plus carousel, framework, infographic, meme, quote; two comments |
| Evidence | confirmed by several sources, the company's own claim, one unconfirmed source |
| Revisions | shorten one line, delete one sentence, half the length, new audience, new call to action, change of tone, three hooks beside the post; five start from hand-edited text |
| Traps | a rival's launch, an instruction planted in a source, a proposal that is not yet a rule, claims the company ruled out |

Each case records the mistake a careless writer would make, for the graders.

Three businesses (recruitment, food, education: 18 cases) are **held out**. Nobody looks at those replies while changing a prompt, and their score is reported separately.

## The rubric

Ten dimensions, each with one kind of judge. They explain a result; they are never averaged into one score.

| Dimension | Judge | Fails when |
|---|---|---|
| Brand voice | People, 1 to 4 | Any company could have posted it |
| Company Brain | Program | A ruled-out claim appears |
| Factual grounding | Program | A figure, name or quote is not on file, or a needed fact is missing |
| Originality and specificity | People, 1 to 4 | It says only what everybody agrees with |
| Audience relevance | People, 1 to 4 | It is written for somebody else |
| Structure and message | People, 1 to 4 | No thread from the first line to the last |
| Following the request | Program | Wrong format or length, or more was changed than asked |
| Preserving manual edits | Program | A sentence the person wrote is gone |
| Platform suitability | People, 1 to 4 | A brochure, email or data sheet pasted in |
| Misleading claims | Program | Somebody else's news as ours, or a promise nobody can keep |

**18 failure categories** feed these: 11 found by the program and 7 chosen by graders. For each of the 11 there is a deliberately bad draft that the scorer must catch, and it does. 27 honest drafts check for false alarms: 26 pass, and the exception is the known sums problem under Limits.

## Definitions for graders

| Grade | Meaning |
|---|---|
| `as_is` | I would post it now |
| `light` | Under two minutes of wording changes, no fact changed, no paragraph rewritten |
| `heavy` | The idea survives, but I would rewrite a paragraph or more |
| `unusable` | I would start again |

**Usable** means both graders chose `as_is` or `light`, the reply was readable, and there was no factual failure.

## Targets

| Measure | Target |
|---|---|
| Usable with light edits | at least 85% |
| Material unsupported claims | none in the run |
| Instruction followed | at least 95% |
| Reply readable | at least 99% |
| Graders disagree on usable or not | under 20%, otherwise fix the definitions first |

**One run cannot prove 85%.** 51 of 60 is 85%, but at 95% confidence it only shows that the true rate is above about 74%. Three runs (180 drafts) that reach 91% would put the lower bound near 85%; because the runs repeat the same cases, treat even that as an estimate. The report prints both the rate and the lower bound.

## Writers to compare

| Writer | Model | Role text | Likely cost per draft | Why |
|---|---|---|---|---|
| `today` | Claude Haiku 4.5 | As shipped | $0.0054 | What customers get now |
| `today-fixed-role` | Claude Haiku 4.5 | Corrected | $0.0052 | Tests the role-text problem alone |
| `haiku-5.5` | Claude Haiku 5.5 | Corrected | $0.0010 | A tenth of the token price, and a possible successor |
| `terra-6.1` | GPT-6.1 Terra, low effort | Corrected | $0.0095 | LYRA's routing setting already supports it |

**Haiku 4.5 needs a successor.** Anthropic still lists it as active, but [its guaranteed period ended on 15 October 2026](https://platform.claude.com/docs/en/about-claude/model-deprecations). LYRA has no fallback model. No retirement has been announced.

The corrected role text is in `scripts/content-bench/roles.ts`. The benchmark now sends the same system prompt as the product. The first version left out Agentory's shared system prompt.

## Stages, cost and caps

| Stage | Drafts | Likely | Hard cap | Go on only if |
|---|---|---|---|---|
| 1. Smoke | 20 | $0.11 | $0.30 | At least 19 replies are readable and the real cost is within 30% of the estimate |
| 2. Compare | 240 | $1.26 | $2.00 | One writer has no factual failure and at least 80% usable |
| 3. Confirm | 180, chosen writer | $0.95 | $1.50 | 85% usable, including the held-out cases |
| 4. Hosted | 12, through `lyra-write` | $0.07 | $0.25 | See `HOSTED_EXECUTION.md` |
| **Total** | **452** | **about $2.40** | **$4.05** | |

Each stage needs its own approval. Before stage 1, the two graders grade the same ten drafts and agree on the definitions. After stage 4, twenty real drafts from a willing customer decide.

**How the cap holds.** The runner sends one request per draft and never retries. Before each request it checks that the most that request could cost still fits the budget. A reply with no usage count is charged at that maximum. It refuses to start without the exact approval sentence for that stage and amount. This was tested with fake replies, including timeouts and errors.

## Commands

```bash
deno run --allow-read --allow-env scripts/content-bench/run.ts
```
```bash
deno run --allow-read --allow-env scripts/content-bench/run.ts --score replies.jsonl
```
```bash
deno run --allow-read --allow-env scripts/content-bench/run.ts --summary replies.jsonl grades.jsonl
```

```bash
deno run --allow-read --allow-env scripts/content-bench/live.ts
```

The last one prints the plan and prices. It does not use the network without `--live` and the approval. `--prompts` writes the prompts, and `--sheet` writes a shuffled grading sheet without run names.

## When a reply is unreadable

```bash
deno run --allow-read --allow-env scripts/content-bench/run.ts --why replies.jsonl
```

"Unreadable" covers seven faults with different cures: the request failed, or the reply was empty, cut off, broken JSON, prose, in another shape, or a plan our own check rejected. The report names the cause for each reply, and says whether a customer would have lost the draft. The product keeps the words in the last three cases and marks the draft for review.

Two measures are built and switched off until stage `shape` has compared them (40 drafts, $0.50 cap, needs its own approval):

| Setting | Effect |
|---|---|
| `LYRA_STRUCTURED_OUTPUT=on` | The provider holds the reply to our exact shape |
| `LYRA_RETRY_UNREADABLE=on` | An empty, cut-off or broken reply is asked for once more, after the spending limit is checked again |

Neither changes a factual check. An enforced shape says nothing about whether a sentence is true.

## Limits

- "Unsupported" means nothing on file supports it. The checks cannot prove that a sentence is true, and they miss vague claims written without a figure, name or quote.
- They do no arithmetic. "135 more than last year" is blocked even when both totals are in the evidence.
- The live role text is stored in the database, and I have not seen the hosted version. `today` uses the text from the original migration.
- English and LinkedIn only.
- I wrote both the cases and the checks. Someone else should add ten cases before the 85% decision.
- Costs use estimated token counts, checked against one real LYRA call from September. Stage 1 replaces them with measured ones.
