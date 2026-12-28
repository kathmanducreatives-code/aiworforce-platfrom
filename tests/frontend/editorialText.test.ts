// EDITORIAL TEXT · what a stored passage may become on screen. Every rule removes or relocates stored words;
// none writes a new one.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { brainTexts, cleanPassage, completeBrainQuotes, editorialHeadline, factualSummary, plainInline, splitSentences } from "../../src/lib/editorialText.ts";

const text = (s: string, o = {}) => cleanPassage(s, o).blocks.map((b) => b.text);

Deno.test("Markdown and HTML become the words a reader saw", () => {
  assertEquals(plainInline("**Kestrel** opens a _second_ [plant](https://k.example/a \"t\") &amp; hub"), "Kestrel opens a second plant & hub");
  assertEquals(plainInline("<p>Opens <strong>two</strong> sites</p><script>alert(1)</script>"), "Opens two sites");
  assertEquals(text("## About Kestrel\n\nIt makes parts.\n\n- Laser cutting\n- Finishing"), ["About Kestrel", "It makes parts.", "Laser cutting", "Finishing"]);
  assertEquals(cleanPassage("It opened. ## Newsroom ### Contact us today for parts").blocks.map((b) => b.kind), ["text"], "headings with nothing under them are furniture");
});

Deno.test("ordinary characters are left alone", () => {
  for (const s of ["The #1 supplier in C# tooling", "part_number_7 costs 5 * 3 dollars", "Q3 2027 - 40% growth", "See https://k.example/a_b_c for more", "Revenue rose to $4.2 billion (up 3%)"]) assertEquals(plainInline(s), s);
});

Deno.test("share links go, whole or cut off at the storage limit; ordinary links keep their words", () => {
  const s = "Kestrel opened a plant. [Share on Facebook](https://www.facebook.com/sharer/sharer.php?u=x) [Tweet](https://twitter.com/intent/tweet?url=y) [](https://www.linkedin.com/shareArticle?mini=true&url=https%3A%2F%2Fk.exa";
  assertEquals(text(s), ["Kestrel opened a plant."]);
  assertEquals(text("Read [the release](https://k.example/rel"), ["Read the release"]);
  assertEquals(text("It opened. ![Photo of the plant](https://k.example/p.jpg"), ["It opened."]);
});

Deno.test("dates that only repeat the header are dropped; a date inside a sentence is not", () => {
  assertEquals(text("December 11, 2026\n\nDec 11, 2026 | Updated: Dec 12, 2026 9:30 AM\n\nOn December 11, 2026 it opened a plant."), ["On December 11, 2026 it opened a plant."]);
  assertEquals(text("Dec 11, 2026 — Kestrel opened a plant."), ["Kestrel opened a plant."]);
});

Deno.test("a passage cut at the storage limit says so; a whole one does not", () => {
  assert(cleanPassage(`${"word ".repeat(79)}manufactu`).cut);
  assertFalse(cleanPassage("Kestrel opened a plant.").cut);
  assertFalse(cleanPassage("A short note without a full stop").cut);
  assertEquals(cleanPassage("  ").blocks, []);
});

Deno.test("the summary is whole stored sentences, in order, never the headline again", () => {
  const h = "Kestrel opens a plant";
  assertEquals(factualSummary("Kestrel opens a plant. DAYTON, Ohio, Dec. 11, 2026 /PRNewswire/ -- Kestrel Inc. opened a plant in Dayton. It adds 150 jobs over two years. Hiring is under w", { headline: h }),
    { text: "Kestrel Inc. opened a plant in Dayton. It adds 150 jobs over two years.", shortened: true });
  assertEquals(factualSummary("DAYTON, Ohio, Dec. 11, 2026 /PRNewswire/ -- Kestrel Inc. opened a plant in Dayton.")?.text, "Kestrel Inc. opened a plant in Dayton.");
  assertEquals(factualSummary("Kestrel opened a plant in Dayton. ... of the region's largest employers ... The site adds 150 jobs."), { text: "Kestrel opened a plant in Dayton. The site adds 150 jobs.", shortened: true });
  assertEquals(factualSummary("the company said on Tuesday that it would ..."), null, "a fragment is not a summary");
  assertEquals(factualSummary(null), null);
  for (const t of ["Kestrel begins hiring on Dec. 11 - and expects 150 people by June.", "The plant opens. Kestrel Inc., Dec. 11, 2026 - the date set last year - will host a tour."]) assertEquals(factualSummary(t, { max: 5 })?.text, t, "an ordinary sentence is not a dateline");
  assertEquals(factualSummary("Orders rose again last year. CHICAGO, Dec. 2 -- Kestrel opened a plant today.")?.text, "Orders rose again last year. Kestrel opened a plant today.");
});

Deno.test("sentences are not split at abbreviations", () => {
  assertEquals(splitSentences("Kestrel Inc. opened a U.S. site. It is in Ohio."), ["Kestrel Inc. opened a U.S. site.", "It is in Ohio."]);
});

Deno.test("a cut headline is completed only from the same words stored on the same signal", () => {
  const cut = "Kestrel Fabrication opens a second manufacturing plant in ...";
  const full = "Kestrel Fabrication opens a second manufacturing plant in Dayton, Ohio";
  assertEquals(editorialHeadline(cut, { stored: [`# ${full}\n\nMore.`] }), { text: full, complete: true, restored: true });
  assertEquals(editorialHeadline(cut, { stored: [`${full}. More text here.`] }).text, full);
  assertEquals(editorialHeadline(cut, { stored: ["Kestrel Fabrication opened a plant in Dayton, Ohio."] }), { text: "Kestrel Fabrication opens a second manufacturing plant in…", complete: false, restored: false });
  assertEquals(editorialHeadline(cut, { stored: [`${full.slice(0, -4)}`] }).complete, false, "another cut copy proves nothing");
  assertEquals(editorialHeadline(`${"Kestrel opens plants ".repeat(10)}`.slice(0, 200)).complete, false, "LISA's own 200-character cap");
  assertEquals(editorialHeadline("Kestrel opens plants ".repeat(12).trim()).complete, true, "longer than the cap: it was never cut");
});

Deno.test("a headline loses syntax and the publisher's name, never its own words", () => {
  assertEquals(editorialHeadline("## **Kestrel** opens a plant in Dayton | Dayton Daily", { hosts: ["daytondaily.example"] }).text, "Kestrel opens a plant in Dayton");
  assertEquals(editorialHeadline("Kestrel opens a plant - and a school", { hosts: ["daytondaily.example"] }).text, "Kestrel opens a plant - and a school");
  assertEquals(editorialHeadline("Acme raises $22M").text, "Acme raises $22M");
});

Deno.test("a goal LISA cut at 60 characters is shown in the Company Brain's own full words, or marked as cut", () => {
  const goal = "Win multi-site manufacturers in the Midwest that are adding a second or third facility in 2027";
  const saved = brainTexts({ goals: { gtm: goal }, other: ["x", { y: "z" }] });
  assertEquals(saved, [goal, "x", "z"]);
  assertEquals(completeBrainQuotes(`Relates to your goal: ${goal.slice(0, 60)}`, saved), `Relates to your goal: ${goal}`);
  assertEquals(completeBrainQuotes(`Relevant because it relates to your goal "${goal.slice(0, 60)}".`, saved), `Relevant because it relates to your goal "${goal}".`);
  assert(completeBrainQuotes(`Relates to your goal: ${goal.slice(0, 60)}`, []).endsWith("…"));
  assert(completeBrainQuotes(`Relates to your goal: ${goal.slice(0, 60)}`, [goal, `${goal.slice(0, 60)} other`]).endsWith("…"), "two possible goals: neither is guessed");
  assertEquals(completeBrainQuotes("Relates to your goal: Win manufacturers", [goal]), "Relates to your goal: Win manufacturers");
});
