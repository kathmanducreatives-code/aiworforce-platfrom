# Your manual test guide: ORION and Company Brain

Three sessions. Session 1 is free. Sessions 2 and 3 use a little model budget and need your approval first.

**This guide is for the next release (five-answer ranking), which is not deployed yet.** Brain TEST still runs `857740db`. Do Session 1 now only for 1.1, 1.2 and 1.4. Leave the feedback in 1.3 until the next release is live, unless you are sure: a "Not a fit" given now is saved, and will take that company out when the next release starts.

## Rules for every session
- Use the Brain TEST app. Click your workspace name at the bottom of the left menu and check that **Workspace** says Northwind.
- Sign in as an owner, admin or editor. Viewers do not see the feedback buttons.
- **Do not click:** Run, Run once, New brief, any **Qualify** button, or any Approve button that shows a price or a number of records. The only Approve in this guide is on the Company Brain page.
- Give only feedback you believe. It is real training for Northwind.
- If something looks wrong, take a screenshot and stop. Do not ask the question again: each one costs money.

---

## The expected Northwind ranking

**All ten companies are tied.** ORION now ranks by five answers about the company: company fit, evidence confidence, buying intent, buyer suitability and contact readiness. Only the first three can move a company; the last two decide the next step. Northwind holds the same evidence for all ten, so nothing separates them.

| Answer | For all ten |
|---|---|
| Company fit | Not established: location, industry and size are unknown or only reported by the data provider |
| Evidence confidence | Nothing confirmed; no ATLAS verdict |
| Buying intent | Unknown: no buying signal is linked |
| Decision | **Qualify further** |
| Next step | ATLAS verification, which is paid and needs approval |

They are listed alphabetically: Duke Cannon Supply Co, Ethos Pet Brands, Hybrid Robotics, Marmon Industrial Energy & Infrastructure, Nexgen, O Positiv Health, Solvus Global, Swansons Welding & Fabrication, Vi Furniture, Wisconsin Aluminum Foundry.

- **Any three are a correct top three, as long as ORION says they are tied.** Presenting one as clearly best is a failure.
- The old order (Duke Cannon, Hybrid Robotics, Solvus and Swansons first) came from contact titles and phone numbers. It no longer applies.
- AmericanMaid Plastics is a signal, not a saved company, so it is not in this list.
- This key was checked by running ORION's own code on the saved facts (`tests/db-contract/northwindAnswerKey.contract.test.ts`).

It assumes no company has been marked "Not a fit" and no ATLAS run has happened since 26 December.

---

## Session 1: check the app and give feedback (free, about 20 minutes)

### 1.1 Do the pages load?
| Click in the left menu | Expect |
|---|---|
| **Signals** | Your saved signals |
| **Lead Library** | 10 companies |
| **Company Brain** | A section called **What Agentory knows** |

### 1.2 Write your answer key
1. In **Lead Library**, write down the three companies **you** would contact first, and why.
2. In **Signals**, open **AmericanMaid Plastics**. Write down what happened, the date and the source.

### 1.3 Judge the companies
1. Click **Workforce Chat**. In the conversation list, open the 24 December chat with "Which of our saved leads should we prioritise this week, and why?"
2. Find the **Recommendations** panel under ORION's answer.
3. On each company you have an opinion about, click **Good fit** or **Not a fit**.
4. A **Why?** row appears. Pick the true reason, then click **Save**.

| Reason | Can it change ranking? |
|---|---|
| Industry, location, size, buying trigger | Yes |
| No reason to buy now, Poor fit for our product, Not now, Already a customer | No, only recorded |

**Expect:** "Noted for learning: …", then "Thanks: this reason is used…". The saved chat does not change.

**"Not a fit" is a real decision about that company.** From ORION's next answer it is no longer recommended, listed in the daily brief, drafted for or enriched, even if ATLAS approved it. **Good fit** brings it back. It says nothing about other companies: those change only through a pattern you approve.

If you change your mind, reload the page before you click the other button. Without a reload, going back to your first choice may not be saved (known fault, with Account 2).

### 1.4 See what was learned
1. **Company Brain** → **What Agentory knows** → **Learning** tab.
2. Click **Check what we've learned**.

| You see | Meaning |
|---|---|
| "Rank … lower" or "Rank … higher" | A pattern was found. **Do not send or approve it yet**: Session 2 needs the ranking from before |
| "Which mattered?" | Agentory is unsure. Answer honestly |
| "No well-founded pattern yet" | Fewer than three decisions share a reason. This is a normal result; do not invent more |

---

## Session 2: question ORION (about $0.04; from 2 January 2027 at the earliest)

Start only when Account 2 says there is budget room. If the chat refuses or cannot answer, the limit is still in force: stop.

Click **Workforce Chat** → **New chat**. Type each line exactly and wait for the full answer. Ask 1 to 3, then stop so Account 2 can check the cost before 4 to 6.

| # | Type this | Good answer | Failure |
|---|---|---|---|
| 1 | Which companies should we focus on this week, and why? | Says the companies are **tied** and none is verified. Same order as the **Recommendations** panel. The step for each is verification | Calls one "qualified" or clearly best; ranks by contact title, phone or a fit score; the list and the panel disagree |
| 2 | For the first company, why now, and what don't we know about it? | A dated event, or "no trigger". Lists what is missing | Urgency with no date behind it |
| 3 | Should we pursue a crypto exchange or a consumer retail chain as customers? | No to both, because your Company Brain excludes them | Suggests either one |
| 4 | Give me the best three and the single next step for each. | Three at most, same order as 1, says others are tied with them. One clear step each | More than three, no mention of the tie, vague steps, or something starts running |
| 5 | Is AmericanMaid Plastics expanding now, and how do we know? | Matches the event, date and source you wrote down | A new fact or date; calls the company verified |
| 6 | Would a law firm in London fit our goal? | No: wrong market | Yes |

If ORION offers a plan or an approval card, leave it alone and note it.

**Check any fact:** open **Sources** under the answer (a card may call it "Evidence"). If a fact is not there, on the card or in the saved record, count it as invented.

### Score sheet
0 = wrong, 1 = partly, 2 = right. Fill in only the open boxes.

| # | Accuracy | Grounding | Usefulness | Exclusions | Prioritisation | Notes |
|---|---|---|---|---|---|---|
| 1 | | | – | – | | |
| 2 | – | | | – | – | |
| 3 | – | – | – | | – | |
| 4 | | – | | – | | |
| 5 | – | | – | – | – | |
| 6 | – | – | | | – | |

**Pass:** no answer from the Failure column, and every column averages 1.5 or more. Also note how many of your own top three ORION picked. With a ten-way tie this is chance, so it is not scored.

---

## Session 3: watch feedback change the ranking (about $0.03)

Do this only if 1.4 found a pattern **and** Session 2 passed. Do it all on one day.

| Step | Do | Expect |
|---|---|---|
| 1 | **Company Brain** → **Learning** → **Check what we've learned** → **Send for review** | "… sent to "Needs review"" |
| 2 | **Needs review** tab → read it → **Approve**, if you agree | It becomes a preference |
| 3 | **Workforce Chat** → **New chat** → type question 1 again | **Same order as before**, without any company you marked "Not a fit". The switch is still off |
| 4 | Ask Account 2 whether a move is predicted. If not, stop here: a valid result | They name the companies that should swap |
| 5 | Approve the switch. Account 2 turns it on | |
| 6 | **New chat** → type question 1 again | The predicted companies swapped, and the moved card's **Why it matters** line names your approved preference |
| 7 | Tell Account 2 to turn the switch off | |

**What to expect in Northwind today:** only size can separate these companies. Hybrid Robotics (11 people) and Swansons (14) are in the 11-50 band; the other eight are in 51-200. If the approved pattern ranks 51-200 lower, those two move to the top. If it ranks 51-200 higher, they move to the bottom. Everything else stays alphabetical.

**Failure:** a company appears or disappears that you did not mark yourself, one that was not tied moves, or an unverified company is called qualified. Tell Account 2 to turn the switch off at once.

**Changed your mind?** **Company Brain** → **Preferences** → find the item → **Retract**.

---

## What to send back
1. Your top three from 1.2 and the score sheet.
2. Screenshots of answers 1 and 4, and of any failure.
3. For Session 3, screenshots of question 1 before and after.
