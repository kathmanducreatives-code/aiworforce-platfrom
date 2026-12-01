// A small, safe Markdown subset for chat bubbles (Signals recovery, Phase 4): the executive brief
// and LISA's answers are written in Markdown and used to show as raw "##" and "**". Parsed into
// blocks and inline runs; the renderer builds React elements (never HTML strings). Pure.
export type Inline = { text: string; bold: boolean; italic?: boolean };
export type Block =
  | { type: "h"; level: 1 | 2 | 3; inline: Inline[] }
  | { type: "table"; header: Inline[][]; rows: Inline[][][] }
  | { type: "p"; inline: Inline[] }
  | { type: "ul"; items: Inline[][] }
  | { type: "ol"; items: Inline[][] };

// **bold**, and _italic_ only at word boundaries (so identifiers like signal_events stay as written).
const INLINE = /\*\*([^*]+)\*\*|(^|[\s(])_([^_\s](?:[^_]*[^_\s])?)_(?=$|[\s).,;:!?])/g;
export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let last = 0; let m: RegExpExecArray | null;
  INLINE.lastIndex = 0;
  while ((m = INLINE.exec(s))) {
    const lead = m[2] ?? "";
    const start = m.index + lead.length;
    if (start > last) out.push({ text: s.slice(last, start), bold: false });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true });
    else out.push({ text: m[3], bold: false, italic: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), bold: false });
  return out.length ? out : [{ text: "", bold: false }];
}

const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const isDivider = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export function parseMarkdown(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => { if (para.length) { blocks.push({ type: "p", inline: parseInline(para.join(" ")) }); para = []; } };
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n];
    const line = raw.trimEnd();
    // A GitHub-style table: a header row, a --- divider, then rows (each with pipes).
    if (line.includes("|") && n + 1 < lines.length && isDivider(lines[n + 1])) {
      flush();
      const header = cells(line).map(parseInline);
      const rows: Inline[][][] = [];
      n += 2;
      while (n < lines.length && lines[n].includes("|") && lines[n].trim()) { rows.push(cells(lines[n]).map(parseInline)); n++; }
      n--;
      blocks.push({ type: "table", header, rows });
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (!line.trim()) { flush(); continue; }
    if (h) { flush(); blocks.push({ type: "h", level: h[1].length as 1 | 2 | 3, inline: parseInline(h[2]) }); continue; }
    if (ul || ol) {
      flush();
      const type = ul ? "ul" : "ol";
      const item = parseInline((ul ?? ol)![1]);
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === type) prev.items.push(item); else blocks.push({ type, items: [item] } as Block);
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return blocks;
}

/** Only text that actually uses Markdown is rendered as Markdown; anything else stays as written. */
export function looksLikeMarkdown(text: string): boolean {
  const t = String(text ?? "");
  return /(^|\n)#{1,3}\s|\*\*[^*]+\*\*|(^|\n)\s*([-*•]|\d+[.)])\s+\S/.test(t)
    || /(^|\n)[^\n]*\|[^\n]*\n\s*\|?\s*:?-{2,}/.test(t) || /(^|[\s(])_[^_\s](?:[^_\n]*[^_\s])?_(?=$|[\s).,;:!?])/.test(t);
}
