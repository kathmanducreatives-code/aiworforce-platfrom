// HOW THE COMPANY LOOKS, read from the Company Brain for pictures and templates.
//
// The Brain holds no look yet. This reads `brand_visual` if a team has saved one and invents nothing when it has not:
// templates fall back to plain black on white, and an AI picture is asked for without brand colours.
//
//   brand_visual: { primary, accent, background, text, style, avoid[], font, handle }
//
// Only exact #RRGGBB colours are taken. They go into an SVG and into a prompt, so nothing else may pass.
// PURE.

export interface BrandVisual {
  primary: string | null; accent: string | null; background: string | null; text: string | null;
  /** One short line in the team's words: "calm, technical, hand-drawn diagrams". */
  style: string | null;
  avoid: string[];
  font: string | null;
  /** Shown small on a template: "northwind.example". */
  handle: string | null;
  positioning: string | null;
}

const o = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const s = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, n) : null);
export const hex = (v: unknown): string | null => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);

export function brandVisualFrom(profile: unknown): BrandVisual {
  const p = o(profile), v = o(p.brand_visual), font = s(v.font, 40);
  return {
    primary: hex(v.primary), accent: hex(v.accent), background: hex(v.background), text: hex(v.text),
    style: s(v.style, 200),
    avoid: (Array.isArray(v.avoid) ? v.avoid : []).map((x) => s(x, 80)).filter((x): x is string => !!x).slice(0, 8),
    font: font && /^[\w -]+$/.test(font) ? font : null,
    handle: s(v.handle, 60),
    positioning: s(o(p.positioning).promise, 160) ?? s(o(p.positioning).offer, 160),
  };
}

function luminance(c: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
/** The wanted colour when it can be read on this background, otherwise black or white. */
export const readable = (want: string | null, on: string, min = 4.5): string =>
  want && contrast(want, on) >= min ? want : contrast("#111111", on) >= contrast("#ffffff", on) ? "#111111" : "#ffffff";
