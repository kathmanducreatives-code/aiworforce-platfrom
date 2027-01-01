// EXACT VISUALS. Every word of the input is in the picture, nothing else is, and what does not fit is refused.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { brandVisualFrom } from "../../../supabase/functions/_shared/brandVisual.ts";
import { checkContent } from "../../../supabase/functions/_shared/contentChecks.ts";
import { CONTENT_FORMAT_KINDS } from "../../../supabase/functions/_shared/contentFormats.ts";
import { drawVisual, type Visual, visualOf, visualRouteFor, visualWords } from "../../../supabase/functions/_shared/contentTemplates.ts";

const brand = brandVisualFrom({ brand_visual: { primary: "#0b5fff", background: "#ffffff", text: "#101828", font: "Inter", handle: "tarnwick.example" } });
const source = { name: "Tarnwick plant survey", date: "2026-11" };
const ALL: Visual[] = [
  { kind: "statistic", figure: "37%", says: "of line stops in our survey began with a missed note at shift change", source },
  { kind: "bar_chart", title: "What stops the line at night", unit: "%", bars: [{ label: "Missed handover note", value: 37 }, { label: "Conveyor fault", value: 22.5 }, { label: "Nothing at all", value: 0 }], highlight: 0, source },
  { kind: "quotation", quote: "An open fault needs one name next to it.", attribution: "Ines Okafor, plant manager" },
  { kind: "infographic", title: "A handover in three steps", sections: [{ heading: "List open faults", points: ["Only what is still open"] }, { heading: "Name an owner", points: ["One person, not a team", "With a time"] }, { heading: "Read it back", points: ["Two minutes, out loud"] }] },
  { kind: "carousel", cover: { title: "Who owns the open fault?", subtitle: "A short guide" }, slides: [{ title: "Write it down", body: "One line for each fault." }, { title: "Name one owner", body: "A person, not a shift." }], closing: { title: "Try it tonight", cta: "What would you add?" } },
];
/** The words as a reader gets them back from the file. */
const read = (svg: string) => [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/gs)].map((m) => m[1].replace(/<\/tspan><tspan[^>]*>/g, " ").replace(/<[^>]+>/g, "")).join(" ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const words = (t: string) => t.split(/[\s:]+/).filter(Boolean);

Deno.test("every word is drawn exactly, and the same input gives the same file", () => {
  for (const v of ALL) {
    const a = drawVisual(v, brand), b = drawVisual(structuredClone(v), brand);
    assert(a.ok, JSON.stringify(a)); assertEquals(a, b);
    const seen = words(a.pages.map((p) => read(p.svg)).join(" "));
    for (const w of words(visualWords(v))) assert(seen.includes(w), `${v.kind}: ${w}`);
  }
});

Deno.test("bars start at zero and are in proportion", () => {
  const a = drawVisual(ALL[1], brand); assert(a.ok);
  const len = [...a.pages[0].svg.matchAll(/<path d="M96 \d+h([\d.]+)a([\d.]+)/g)].map((m) => Number(m[1]) + Number(m[2]));
  assertEquals(len.length, 2, "zero has no bar");
  assert(Math.abs(len[1] / len[0] - 22.5 / 37) < 0.001);
});

Deno.test("what does not fit is refused, never shortened", () => {
  const long = drawVisual({ kind: "quotation", quote: "handover ".repeat(200), attribution: "Ines Okafor" }, brand);
  assert(!long.ok && /too long/.test(long.problems[0]));
  assertFalse(drawVisual({ kind: "statistic", figure: "37%", says: "x".repeat(90), source }, brand).ok, "a word is never broken");
});

Deno.test("no figure without a source, no quotation without a name, no chart that misleads", () => {
  const bad = (v: Visual, re: RegExp) => { const r = drawVisual(v, brand); assert(!r.ok && r.problems.some((p) => re.test(p)), JSON.stringify(r).slice(0, 200)); };
  bad({ ...ALL[0], source: { name: " " } } as Visual, /source is missing/);
  bad({ ...ALL[0], figure: "Most" } as Visual, /no number/);
  bad({ ...ALL[2], attribution: "" } as Visual, /Who said it is missing/);
  bad({ ...ALL[1], bars: [{ label: "a", value: -3 }, { label: "b", value: 2 }] } as Visual, /zero or more/);
  bad({ ...ALL[1], bars: [{ label: "a", value: NaN }, { label: "b", value: 2 }] } as Visual, /zero or more/);
  bad({ ...ALL[1], bars: [{ label: "only", value: 3 }] } as Visual, /two to seven/);
});

Deno.test("text cannot become markup, and the file loads nothing", () => {
  const r = drawVisual({ kind: "quotation", quote: `</text><script>alert(1)</script> "A&B"`, attribution: `<image href="https://x.example/a.png">` }, brandVisualFrom({ brand_visual: { font: "Inter'; src: url(x)", primary: "red;}", handle: "<a>" } }));
  assert(r.ok);
  const svg = r.pages[0].svg;
  assertFalse(/<script|<image|<a>|url\(|red;/.test(svg));
  const tags = svg.replace(/>[^<]*</g, "><").replace(/aria-label="[^"]*"/, "");
  assertEquals(tags.match(/https?:\/\/[^"]+/g), ["http://www.w3.org/2000/svg"]);
  assertFalse(/href|<style|@import/.test(tags));
  assertStringIncludes(read(svg), `</text><script>alert(1)</script> "A&B"`);
});

Deno.test("unreadable brand colours are not used, and no brand means plain black on white", () => {
  const pale = drawVisual(ALL[0], brandVisualFrom({ brand_visual: { background: "#ffffff", text: "#eeeeee", primary: "#fafafa" } })), none = drawVisual(ALL[0], null);
  assert(pale.ok && none.ok);
  assertFalse(/#eeeeee|#fafafa/.test(pale.pages[0].svg));
  assertEquals([...new Set(none.pages[0].svg.match(/#[0-9a-f]{6}/g))].sort(), ["#111111", "#5f6368", "#ffffff"]);
});

Deno.test("words and numbers are drawn, ideas are imagined, and each format has one route", () => {
  assertEquals(CONTENT_FORMAT_KINDS.map((f) => [f, visualRouteFor(f)]).filter(([, r]) => r === "template").map(([f]) => f).sort(), ["carousel", "infographic", "quote"]);
  assertEquals([visualRouteFor("meme"), visualRouteFor("text")], ["image_model", "none"]);
  const q = visualOf({ format: "quote", quote: "q", attribution: null, visual_brief: "v", caption: "c" })!;
  assertFalse(drawVisual(q, null).ok, "a draft's quotation without a name is not drawn");
});

Deno.test("the words of a visual go through the same claim checks as a post", () => {
  const body = visualWords({ kind: "statistic", figure: "73%", says: "fewer errors for our customers", source });
  assert(checkContent({ body, surface: "linkedin_post", relationship: "none", brain: null }).some((f) => f.severity === "block" && f.code === "unsupported_figure"));
});
