// EXACT VISUALS, DRAWN AND NOT GENERATED. A number, a quotation or a slide of text has to be right to the letter, and an
// image model does not promise that. So there are two ways to a picture:
//
//   drawn here       a statistic, a chart, a quotation, an infographic, a carousel. Same input, same file, no cost
//   image model      a concept, a scene, a joke. Never with words or numbers in it (contentVisualBrief.ts)
//
// What these templates will not do: shorten or change a word to make it fit (they say what is too long), show a figure
// without its source, show a quotation without saying whose it is, start a bar anywhere but at zero, or guess a brand
// colour. Whether the words are TRUE is decided where it is for every draft: `visualWords` goes to contentChecks.ts.
//
// PURE. Returns SVG text. Every word is escaped, and nothing in the file loads from anywhere.

import { type BrandVisual, contrast, readable } from "./brandVisual.ts";
import type { ContentArtifact, ContentFormatKind } from "./contentFormats.ts";

export interface VisualSource { name: string; date?: string | null; url?: string | null }
export type Visual =
  | { kind: "statistic"; figure: string; says: string; source: VisualSource }
  | { kind: "bar_chart"; title: string; unit?: string | null; bars: { label: string; value: number }[]; highlight?: number | null; source: VisualSource }
  | { kind: "quotation"; quote: string; attribution: string }
  | { kind: "infographic"; title: string; sections: { heading: string; points: string[] }[] }
  | { kind: "carousel"; cover: { title: string; subtitle?: string | null }; slides: { title: string; body: string }[]; closing: { title: string; body?: string | null; cta?: string | null } };

export type Drawn = { ok: true; pages: { svg: string; alt: string }[]; width: number; height: number } | { ok: false; problems: string[] };

/** Which way a format gets its picture. Words and numbers are drawn; ideas may be imagined. */
export const visualRouteFor = (f: ContentFormatKind): "template" | "image_model" | "none" =>
  f === "quote" || f === "infographic" || f === "carousel" ? "template" : f === "single_image" || f === "meme" || f === "comic" ? "image_model" : "none";

/** The template for a draft, when its format has one. A statistic or a chart is made from a source, never from a draft's prose. */
export function visualOf(a: ContentArtifact): Visual | null {
  if (a.format === "quote") return { kind: "quotation", quote: a.quote, attribution: a.attribution ?? "" };
  if (a.format === "infographic") return { kind: "infographic", title: a.title, sections: a.sections };
  if (a.format === "carousel") return { kind: "carousel", cover: a.cover, slides: a.slides, closing: a.closing };
  return null;
}

const sourceLine = (s: VisualSource) => `Source: ${s.name.trim()}${s.date ? `, ${s.date}` : ""}`;
export const shown = (v: number, unit?: string | null) => `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}${unit === "%" ? "%" : unit ? ` ${unit}` : ""}`;

/** Every word and number a reader would see: what the claim checks read, and the picture's description. */
export function visualWords(v: Visual): string {
  const t = (...xs: (string | null | undefined)[]) => xs.filter(Boolean).join("\n");
  switch (v.kind) {
    case "statistic": return t(`${v.figure} ${v.says}`, sourceLine(v.source));
    case "bar_chart": return t(v.title, ...v.bars.map((b) => `${b.label}: ${shown(b.value, v.unit)}`), sourceLine(v.source));
    case "quotation": return t(`“${v.quote}”`, v.attribution);
    case "infographic": return t(v.title, ...v.sections.flatMap((s) => [s.heading, ...s.points]));
    case "carousel": return t(v.cover.title, v.cover.subtitle, ...v.slides.flatMap((s) => [s.title, s.body]), v.closing.title, v.closing.body, v.closing.cta);
  }
}

// ── words into lines ─────────────────────────────────────────────────────────

const W = 1080, H = 1350, M = 96, INNER = W - 2 * M;
// deno-lint-ignore no-control-regex
// eslint-disable-next-line no-control-regex
const clean = (t: string) => t.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Widths as a share of the type size, for a bold sans serif, rounded up: no font is loaded here, so this must not be short. */
const em = (c: string) => /[\u1100-\uffff]/.test(c) && !/[\u2000-\u206f\u20a0-\u20bf]/.test(c) ? 1.05 : /[MW@%—…]/.test(c) ? 1 : /[A-Z&€£$#]/.test(c) ? 0.76 : /[mw]/.test(c) ? 0.9 : /[iljI.,:;'|!’‘ ]/.test(c) ? 0.34 : /[ftr()\-"“”/[\]]/.test(c) ? 0.48 : 0.63;
export const widthOf = (t: string, size: number) => [...t].reduce((n, c) => n + em(c), 0) * size;

/** Null when one word alone is wider than the line: it is never broken or cut. */
function wrap(text: string, size: number, width: number): string[] | null {
  const lines: string[] = [];
  for (const w of clean(text).split(" ")) {
    if (widthOf(w, size) > width) return null;
    const last = lines.at(-1);
    if (last !== undefined && widthOf(`${last} ${w}`, size) <= width) lines[lines.length - 1] = `${last} ${w}`; else lines.push(w);
  }
  return lines;
}
interface Fit { lines: string[]; size: number; height: number }
/** The largest of the allowed sizes that fits. Below the smallest nobody can read it on a phone, so the answer is "too long". */
function fit(text: string, sizes: readonly number[], width: number, height: number): Fit | null {
  for (const size of sizes) { const lines = wrap(text, size, width); if (lines && lines.length * size * 1.28 <= height) return { lines, size, height: lines.length * size * 1.28 }; }
  return null;
}

// ── drawing ──────────────────────────────────────────────────────────────────

function look(b: BrandVisual | null) {
  const bg = b?.background ?? "#ffffff", ink = readable(b?.text ?? null, bg), quiet = contrast("#5f6368", bg) >= 4.5 ? "#5f6368" : ink;
  // A mark needs 3:1 to be seen. A brand colour that cannot be seen on this background is not used.
  const mark = [b?.primary, b?.accent].find((c) => c && contrast(c, bg) >= 3) ?? ink;
  return { bg, ink, quiet, mark, font: `${b?.font ? `'${b.font}', ` : ""}'Helvetica Neue', Helvetica, Arial, 'Liberation Sans', sans-serif`, handle: b?.handle ?? null };
}
type Look = ReturnType<typeof look>;
const block = (f: Fit, x: number, top: number, fill: string, weight = 400, anchor = "start") =>
  `<text font-size="${f.size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${f.lines.map((l, n) => `<tspan x="${x}" y="${Math.round(top + f.size * (0.95 + n * 1.28))}">${esc(l)}</tspan>`).join("")}</text>`;
function page(l: Look, inside: string, alt: string, foot: string | null, number?: string): { svg: string; alt: string } {
  const handle = l.handle ? esc(clean(l.handle)) : null;
  return { alt, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(clean(alt))}" font-family="${esc(l.font)}"><rect width="${W}" height="${H}" fill="${l.bg}"/><rect x="${M}" y="${M}" width="72" height="8" rx="4" fill="${l.mark}"/>${inside}` +
    `${foot ?? ""}${handle ? `<text x="${M}" y="${H - 64}" font-size="28" fill="${l.quiet}">${handle}</text>` : ""}${number ? `<text x="${W - M}" y="${H - 64}" font-size="28" fill="${l.quiet}" text-anchor="end">${number}</text>` : ""}</svg>` };
}
const TITLE = [76, 68, 60, 52, 46], BODY = [52, 46, 40, 36, 32], SMALL = [30, 26];
const TOP = M + 64, BOTTOM = H - 190;

export function drawVisual(v: Visual, brand: BrandVisual | null): Drawn {
  const problems: string[] = [], l = look(brand), pages: { svg: string; alt: string }[] = [];
  const need = (t: string | null | undefined, what: string) => { if (!t || !clean(t)) problems.push(`${what} is missing.`); return clean(t ?? ""); };
  const put = (t: string, what: string, sizes: readonly number[], height: number, width = INNER): Fit => {
    const f = fit(t, sizes, width, height);
    if (!f && t) problems.push(`${what} is too long for the picture. Shorten it yourself: nothing is cut for you.`);
    return f ?? { lines: [], size: sizes[0], height: 0 };
  };
  const source = (s: VisualSource) => { need(s.name, "The source"); const f = put(sourceLine(s), "The source", SMALL, 80); return block(f, M, H - 106 - f.height, l.quiet); };

  if (v.kind === "statistic") {
    const figure = need(v.figure, "The figure"), says = need(v.says, "What the figure means");
    if (figure && !/\d/.test(figure)) problems.push("The figure holds no number.");
    const big = put(figure, "The figure", [260, 220, 180, 140, 110], 340), text = put(says, "The explanation", [60, 54, 48, 42], 420), top = 300;
    pages.push(page(l, block(big, M, top, l.ink, 700) + block(text, M, top + big.height + 40, l.ink), visualWords(v), source(v.source)));
  } else if (v.kind === "bar_chart") {
    const title = put(need(v.title, "The title"), "The title", TITLE.slice(2), 240);
    if (v.bars.length < 2 || v.bars.length > 7) problems.push("A bar chart needs two to seven bars.");
    if (v.bars.some((b) => !Number.isFinite(b.value) || b.value < 0)) problems.push("Every bar needs a number of zero or more.");
    const max = Math.max(0, ...v.bars.map((b) => b.value)), top = TOP + title.height + 60, row = Math.min(170, (BOTTOM - 20 - top) / Math.max(1, v.bars.length)), room = Math.max(...v.bars.map((b) => widthOf(shown(b.value, v.unit), 36)), 0) + 24;
    if (!max && v.bars.length) problems.push("All bars are zero, so there is nothing to compare.");
    const thick = 44, other = v.highlight != null && contrast("#9aa0a6", l.bg) >= 2 ? "#9aa0a6" : l.mark;
    const rows = v.bars.map((b, n) => {
      const y = Math.round(top + n * row), name = put(need(b.label, `The name of bar ${n + 1}`), `The name of bar ${n + 1}`, [34, 30, 26], 46), w = max > 0 ? Math.round((b.value / max) * (INNER - room) * 10) / 10 : 0, r = Math.min(10, w);
      const by = y + 52, bar = w > 0 ? `<path d="M${M} ${by}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${thick - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${w - r}z" fill="${v.highlight == null || v.highlight === n ? l.mark : other}"/>` : "";
      return `${block(name, M, y, l.ink)}${bar}<text x="${M + w + 16}" y="${by + 35}" font-size="36" font-weight="700" fill="${l.ink}">${esc(shown(b.value, v.unit))}</text>`;
    });
    pages.push(page(l, block(title, M, TOP, l.ink, 700) + rows.join("") + `<rect x="${M - 2}" y="${Math.round(top + 40)}" width="2" height="${Math.round((v.bars.length - 1) * row + 68)}" fill="${l.quiet}"/>`, visualWords(v), source(v.source)));
  } else if (v.kind === "quotation") {
    const quote = need(v.quote, "The quotation").replace(/^["“]([^"“”]*)["”]$/, "$1"), who = put(need(v.attribution, "Who said it"), "Who said it", [38, 34, 30], 100), q = put(quote && `“${quote}”`, "The quotation", [72, 64, 56, 50, 44], 800);
    const top = Math.max(TOP, (H - q.height - who.height - 60) / 2 - 20);
    pages.push(page(l, block(q, M, top, l.ink, 700) + block(who, M, top + q.height + 44, l.quiet), visualWords(v), null));
  } else if (v.kind === "infographic") {
    const title = put(need(v.title, "The title"), "The title", TITLE.slice(1), 260);
    if (v.sections.length < 2 || v.sections.length > 6) problems.push("An infographic needs two to six sections.");
    const space = H - 130 - (TOP + title.height + 50), INDENT = 84;
    // One size for every section, or the picture falls apart.
    const laid = [[54, 42], [46, 36], [40, 32], [36, 29], [32, 26]].map(([h, p]) => {
      const parts = v.sections.map((s) => ({ head: fit(s.heading, [h], INNER - INDENT, 999), points: s.points.map((x) => fit(x, [p], INNER - INDENT, 999)) }));
      const height = parts.reduce((n, s) => n + (s.head?.height ?? 0) + s.points.reduce((m, x) => m + (x?.height ?? 0) + 6, 0) + 34, 0);
      return { parts, height, ok: parts.every((s) => s.head && s.points.every(Boolean)) && height <= space };
    }).find((x) => x.ok);
    v.sections.forEach((s, n) => { need(s.heading, `The heading of section ${n + 1}`); if (!s.points.length) problems.push(`Section ${n + 1} says nothing.`); s.points.forEach((x) => need(x, `A point in section ${n + 1}`)); });
    if (!laid && v.sections.length) problems.push("The sections are too long for one picture. Shorten them, or use a carousel.");
    let y = TOP + title.height + 50, inside = block(title, M, TOP, l.ink, 700);
    laid?.parts.forEach((s, n) => {
      const head = s.head!;
      inside += `<circle cx="${M + 28}" cy="${Math.round(y + head.size * 0.62)}" r="28" fill="${l.mark}"/><text x="${M + 28}" y="${Math.round(y + head.size * 0.62 + 10)}" font-size="28" font-weight="700" fill="${readable(null, l.mark)}" text-anchor="middle">${n + 1}</text>${block(head, M + INDENT, y, l.ink, 700)}`;
      y += head.height;
      for (const x of s.points) { y += 6; inside += block(x!, M + INDENT, y, l.ink); y += x!.height; }
      y += 34;
    });
    pages.push(page(l, inside, visualWords(v), null));
  } else {
    if (v.slides.length < 2 || v.slides.length > 18) problems.push("A carousel needs two to eighteen slides between its cover and its end.");
    const all = [{ title: v.cover.title, body: v.cover.subtitle, cta: null as string | null | undefined, what: "The cover" }, ...v.slides.map((s, n) => ({ title: s.title, body: s.body, cta: null, what: `Slide ${n + 1}` })), { title: v.closing.title, body: v.closing.body, cta: v.closing.cta, what: "The last slide" }];
    all.forEach((s, n) => {
      const ends = n === 0 || n === all.length - 1, title = put(need(s.title, `${s.what}: the title`), `${s.what}: the title`, ends ? [96, 84, ...TITLE] : TITLE, ends ? 620 : 420), body = s.body ? put(s.body, `${s.what}: the text`, BODY, 560) : null, cta = s.cta ? put(s.cta, `${s.what}: the call to action`, BODY, 120) : null;
      if (!s.body && !ends) problems.push(`${s.what}: the text is missing.`);
      const height = title.height + (body ? body.height + 40 : 0) + (cta ? cta.height + 50 : 0), top = ends ? Math.max(TOP, (H - height) / 2 - 20) : TOP + 60;
      if (height > BOTTOM - TOP) problems.push(`${s.what} holds too much text.`);
      pages.push(page(l, block(title, M, top, l.ink, 700) + (body ? block(body, M, top + title.height + 40, l.ink) : "") + (cta ? block(cta, M, top + title.height + (body ? body.height + 40 : 0) + 50, l.ink, 700) : ""),
        [s.title, s.body, s.cta].filter(Boolean).join(". "), null, `${n + 1} / ${all.length}`));
    });
  }
  return problems.length ? { ok: false, problems: [...new Set(problems)] } : { ok: true, pages, width: W, height: H };
}
