# Writing quality benchmark for LYRA

Status: built and tested offline. **No model has been run.** There is no quality score yet, and nothing here should be quoted as one.

## What it answers

1. **Did the draft break a rule?** Decided by a program, using the same code the product uses: the reply can be read, no claim is unsupported, and the instruction was followed.
2. **Is it any good?** Decided by two people who do not know which writer or run produced the draft.

The two are never averaged. A well-written draft with an invented figure is not usable.

## The set

40 cases in `scripts/content-bench/cases.ts`: 10 invented businesses, 4 jobs each.

| Coverage | |
|---|---|
| Industries | logistics, accounting, healthcare, cybersecurity, brand strategy, energy, recruitment, food wholesale, legal technology, education |
| Jobs | own idea, stored evidence, revision, hard instruction (10 each) |
| Formats | text chosen by LYRA, plus carousel, framework, infographic, meme, quote; two comments |
| Evidence | confirmed by several sources, the company's own claim, one unconfirmed source |
| Revisions | shorten one line, delete one sentence, half the length, new audience, new call to action, change of tone, three hooks beside the post; five start from hand-edited text |
| Traps | a rival's launch, an instruction planted in a source, a proposal that is not yet a rule, claims the company ruled out |

Each case records the mistake a careless writer would make, for the graders.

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

**One run of 40 cannot prove 85%.** 34 of 40 is 85%, but at 95% confidence it only shows that the true rate is above about 71%. Three runs of the set (120 drafts) that reach 92% would put the lower bound near 85%; because the runs repeat the same cases, treat even that as an estimate. The report prints both the rate and the lower bound.

## Order of work

1. Two graders grade the same 10 drafts and compare. No conclusions yet.
2. Baseline: the current writer and settings, 40 cases, one run.
3. Change one thing at a time (prompt, reply length, model) and compare with the baseline.
4. Three runs of the best candidate for the 85% decision.
5. Twenty real drafts from a workspace whose owner agrees, graded the same way. The set is synthetic; real use decides.

Step 2 onwards makes paid model calls, so it needs approval. The size is known: the 40 prompts hold about 155,000 characters in total, plus the role text stored in each workspace, and replies are capped at 2,048 tokens each. I will give an exact ceiling in dollars, from the price table in the code, when asking.

## Commands

```bash
deno run --allow-read scripts/content-bench/run.ts
```
```bash
deno run --allow-read scripts/content-bench/run.ts --score replies.jsonl
```
```bash
deno run --allow-read scripts/content-bench/run.ts --summary replies.jsonl grades.jsonl
```

`--prompts` writes the prompts, and `--sheet` writes a shuffled grading sheet without run names.

## Limits

- "Unsupported" means nothing on file supports it. The checks cannot prove that a sentence is true, and they miss vague claims written without a figure, name or quote.
- They do no arithmetic. "135 more than last year" is blocked even when both totals are in the evidence.
- The live role text is stored in the database, and I have not seen the hosted version.
- English and LinkedIn only.
- I wrote both the cases and the checks. Someone else should add ten cases before the 85% decision.
