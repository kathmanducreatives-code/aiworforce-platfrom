// EDITORIAL TEXT · how stored source text is shown. PURE: no React, no network, no HTML.
//
// LISA stores what the search provider returned: a page's Markdown, cut at 400 characters (excerpt), 600
// (description) or 200 (title). This module turns that into readable plain text for display. The rules:
//   * the stored string is never changed; the evidence view can always show it exactly as stored;
//   * text is only ever REMOVED (syntax, share links, repeated dates) or taken whole from elsewhere on
//     the same record. Nothing is written, completed or paraphrased;
//   * the output is plain text rendered by React, so markup in a source can never become markup in the app.

export interface TextBlock { kind: 'heading' | 'text' | 'item'; text: string }
export interface CleanText {
  blocks: TextBlock[];
  /** Something other than whitespace was taken out, so "show the original" is worth offering. */
  changed: boolean;
  /** The stored text stops mid-sentence. */
  cut: boolean;
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', reg: '®', trade: '™', copy: '©' };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
  if (e[0] !== '#') return ENTITY[e.toLowerCase()] ?? all;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
});

const SHARE_URL = /(facebook\.com\/(sharer|share|dialog)|(twitter|x)\.com\/(intent|share|home\?)|linkedin\.com\/(shareArticle|sharing|cws)|reddit\.com\/submit|pinterest\.[a-z]+\/pin|wa\.me|api\.whatsapp|t\.me\/share|mailto:|javascript:)/i;
const SHARE_WORD = /^(share|share (this|on|via|to)\b.*|tweet|post|facebook|twitter|x|linkedin|whatsapp|reddit|pinterest|telegram|e-?mail( this)?|print( this)?|copy link|link copied!?)$/i;
const FURNITURE = /^(skip to (main )?content|advertisement|sponsored( content)?|read more|continue reading|sign up|sign in|log in|subscribe( now)?|menu|search|home|close|back to top|related (articles|stories|news)|loading\.*|previous|next|image|photo|listen|save|comments?)$/i;

/** Inline Markdown and HTML → the words a reader would have seen on the page. */
export function plainInline(raw: string): string {
  let t = decode(String(raw ?? ''));
  t = t.replace(/<!--[\s\S]*?(-->|$)/g, ' ').replace(/<(script|style)\b[\s\S]*?(<\/\1>|$)/gi, ' ').replace(/<\/?[a-z][^<>]*(>|$)/gi, ' ');
  // An image has no words of its own here; its description is not part of the passage.
  t = t.replace(/!\[[^\]]*\]\([^)\s]*(\s+"[^"]*")?\)?/g, ' ').replace(/!\[[^\]]*(\]|$)/g, ' ');
  // [words](address), including one cut off before its closing bracket.
  t = t.replace(/\[([^\]]*)\]\(([^)\s]*)(?:\s+"[^"]*"?)?(\)|$|(?=\s))/g, (_a, words: string, url: string) => (SHARE_URL.test(url) || SHARE_WORD.test(words.trim()) ? ' ' : words));
  t = t.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1').replace(/\[([^[\]]*)$/g, '$1');
  // A share address left bare, whole or cut.
  t = t.replace(/\bhttps?:\/\/\S+/gi, (u) => (SHARE_URL.test(u) ? ' ' : u));
  t = t.replace(/`+([^`]*)`+/g, '$1').replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1');
  t = t.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2').replace(/~~(\S[\s\S]*?)~~/g, '$1');
  // Single * and _ only around words: snake_case names, footnotes and 5 * 3 stay as they are.
  t = t.replace(/(^|[\s("“‘])\*(?=\S)([^*\n]*\S)\*(?=$|[\s).,;:!?"”’])/g, '$1$2').replace(/(^|[\s("“‘])_(?=\S)([^_\n]*\S)_(?=$|[\s).,;:!?"”’])/g, '$1$2');
  // What is left of a pair whose other half was cut.
  t = t.replace(/\*{2,}|_{2,}/g, ' ').replace(/(^|\s)[*_](?=[\p{L}\p{N}])/gu, '$1').replace(/([\p{L}\p{N}.,!?])[*_](?=\s|$)/gu, '$1');
  return t.replace(/[ \t\u00a0]+/g, ' ').replace(/ +([,.;:!?])(?=\s|$)/g, '$1').trim();
}

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DATE = `(?:(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\\s+)?${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}\\s+${MONTH}\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/\\d{2,4})`;
const TIME = '(?:,?\\s*(?:at\\s+)?\\d{1,2}:\\d{2}(?:\\s*[ap]\\.?m\\.?)?(?:\\s*[A-Z]{2,4})?)?';
const DATE_ONLY = new RegExp(`^(?:(?:published|posted|updated|last updated|date)(?: on)?:?\\s*)?${DATE}${TIME}(?:[\\s|·•,–—-]+(?:(?:published|posted|updated):?\\s*)?${DATE}${TIME})*[\\s|·•–—-]*$`, 'i');
const DATE_LEAD = new RegExp(`^${DATE}${TIME}\\s*(?:[|·•–—-]+|\\.{3}|…)\\s*`, 'i');
const MONTH_CS = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
/** The place must be in capitals, as wire services write it, so an ordinary sentence is never taken for one.
 *  "DAYTON, Ohio, Dec. 11, 2026 /PRNewswire/ --": a wire dateline, not part of the sentence. */
const DATELINE = new RegExp(`(^|[.!?]\\s+)\\p{Lu}[\\p{Lu}.' -]{2,30}(?:,\\s*[\\p{L}. ]{2,24})?,?\\s+(?:\\(?${MONTH_CS}\\s+\\d{1,2}(?:,?\\s+\\d{4})?\\)?)\\s*(?:[/(][^/)]{3,30}[/)])?\\s*(?:-{1,2}|–|—)\\s*`, 'gu');

const RULE = /^\s*([-*_=]\s*){3,}$/;
const TABLE_RULE = /^\s*\|?[\s:|-]+\|[\s:|-]*$/;
const keyOf = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ENDS = /[.!?…:]["”’)\]]*$/;
const CUT_END = /(\.{3}|…)["”’)\]]*$/;

/** A stored passage → readable blocks. `skip`: text already on screen (the headline), not repeated here. */
export function cleanPassage(raw: string | null | undefined, opts: { skip?: string[]; cap?: number } = {}): CleanText {
  const src = String(raw ?? '').replace(/\r\n?/g, '\n');
  if (!src.trim()) return { blocks: [], changed: false, cut: false };
  // Lines are often lost before storage, which leaves "… sites. ## About Kestrel ### Contact" in one run.
  const lines = src.replace(/[ \t]+(#{2,6})[ \t]+(?=\S)/g, '\n$1 ').split('\n');
  const skip = new Set((opts.skip ?? []).map(keyOf).filter(Boolean));
  const seen = new Set<string>();
  const blocks: TextBlock[] = [];
  let para: string[] = [];
  const push = (kind: TextBlock['kind'], text: string) => {
    const t = plainInline(text).replace(DATE_LEAD, '');
    const k = keyOf(t);
    if (!k || DATE_ONLY.test(t) || SHARE_WORD.test(t) || FURNITURE.test(t) || skip.has(k) || seen.has(k)) return;
    seen.add(k); blocks.push({ kind, text: t });
  };
  const flush = () => { if (para.length) push('text', para.join(' ')); para = []; };
  for (const line of lines) {
    if (!line.trim()) { flush(); continue; }
    if (RULE.test(line) || TABLE_RULE.test(line)) { flush(); continue; }
    const h = line.match(/^\s*#{1,6}\s+(.*?)\s*#*\s*$/);
    if (h) { flush(); push('heading', h[1]); continue; }
    if (/^\s*#{1,6}\s*$/.test(line)) { flush(); continue; }
    const li = line.match(/^\s*(?:[-*+•]|\d{1,2}[.)])\s+(.*)$/);
    if (li) { flush(); push('item', li[1]); continue; }
    const cells = /^\s*\|.*\|\s*$/.test(line) ? line.split('|').map((c) => c.trim()).filter(Boolean) : null;
    if (cells) { flush(); push('text', cells.join(' · ')); continue; }
    para.push(line.replace(/^\s*(?:>\s?)+/, ''));
  }
  flush();
  // A heading with nothing under it is page furniture, unless it is all there is.
  while (blocks.length > 1 && blocks[blocks.length - 1].kind === 'heading') blocks.pop();
  const last = blocks[blocks.length - 1]?.text ?? '';
  const shown = blocks.map((b) => b.text).join(' ');
  return {
    blocks, changed: shown.replace(/\s+/g, '') !== src.replace(/\s+/g, ''),
    cut: !!last && (CUT_END.test(last) || (!ENDS.test(last) && src.trimEnd().length >= (opts.cap ?? 400) - 1)),
  };
}

const ABBR = /(?:\b(?:inc|ltd|co|corp|llc|dr|mr|mrs|ms|st|no|vs|jr|sr|dept|approx|est|u\.s|u\.k|e\.g|i\.e|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)|\b\p{Lu})\.$/iu;
/** Sentences, without splitting at "Inc.", "U.S." or an initial. */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (const part of text.split(/(?<=[.!?]["”’)]?)\s+/)) {
    cur = cur ? `${cur} ${part}` : part;
    if (!ABBR.test(cur)) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * The factual summary: up to `max` WHOLE sentences of the stored description, in its order. A fragment (search
 * snippets join pieces with "...") is left out. Null when the record holds no whole sentence of its own.
 */
export function factualSummary(raw: string | null | undefined, opts: { headline?: string; max?: number } = {}): { text: string; shortened: boolean } | null {
  const c = cleanPassage(raw, { skip: opts.headline ? [opts.headline] : [], cap: 600 });
  const texts = c.blocks.filter((b) => b.kind !== 'heading').map((b) => b.text.replace(DATELINE, '$1'));
  const whole: string[] = [];
  let left = c.cut;
  for (const t of texts) {
    const pieces = t.split(/\s*(?:\.{3,}|…)\s*/);
    pieces.forEach((piece, i) => {
      for (const s of splitSentences(piece.trim())) {
        if (!s) continue;
        // The start of a later piece may be mid-sentence; the end of an earlier one always is.
        const starts = i === 0 || /^["“‘(]?[\p{Lu}\p{N}$€£]/u.test(s), ends = /[.!?]["”’)]*$/.test(s);
        if (starts && ends && s.split(' ').length >= 3) whole.push(s); else left = true;
      }
    });
  }
  const max = opts.max ?? 3;
  const same = opts.headline ? keyOf(opts.headline) : null;
  const kept = whole.filter((s) => keyOf(s) !== same);
  if (!kept.length) return null;
  return { text: kept.slice(0, max).join(' '), shortened: left || kept.length > max };
}

export interface Headline { text: string; complete: boolean; /** The full wording came from another field of the same record. */ restored: boolean }
const dropSite = (t: string, hosts: readonly string[], company: string | null): string => {
  const m = t.match(/^(.{12,}?)\s+(?:\||–|—|-|·|::)\s+([^|]{2,60})$/);
  if (!m) return t;
  const tail = keyOf(m[2]).replace(/ /g, '');
  const sites = [...hosts.map((h) => h.replace(/^www\./, '').split('.')[0].replace(/[^a-z0-9]/gi, '').toLowerCase()), ...(company ? [keyOf(company).replace(/ /g, '')] : [])];
  return sites.some((x) => x.length > 2 && tail.length > 2 && (x.includes(tail) || tail.includes(x))) ? dropSite(m[1], hosts, company) : t;
};
/** The longest start of `t` that ends on a whole word. */
const wholeWords = (t: string) => t.replace(/\s+\S*$/, '').replace(/[\s,;:–—-]+$/, '');

/**
 * The headline to print. A headline the provider cut ("… manufacturing plant in ...") is completed ONLY from
 * text stored on the same signal that begins with exactly the same words; otherwise it stays marked as cut.
 */
export function editorialHeadline(raw: string, o: { hosts?: string[]; company?: string | null; stored?: Array<string | null | undefined> } = {}): Headline {
  const heading = String(raw ?? '').replace(/^\s*#{1,6}\s+/, '').replace(/[ \t]+#{2,6}[ \t]+[\s\S]*$/, '');
  let t = plainInline(heading).replace(/\s+/g, ' ').replace(DATE_LEAD, '');
  t = dropSite(t, o.hosts ?? [], o.company ?? null);
  // LISA's own cap (200, or 199 once a trailing space is trimmed). A longer title was never cut by it.
  const stored = String(raw ?? '').length, capped = stored >= 199 && stored <= 200 && !ENDS.test(t);
  if (!CUT_END.test(t) && !capped) return { text: t || String(raw ?? '').trim(), complete: true, restored: false };
  const stem = CUT_END.test(t) ? t.replace(CUT_END, '').trimEnd() : t;
  const key = stem.toLowerCase();
  if (key.length >= 20) {
    for (const s of o.stored ?? []) {
      for (const b of cleanPassage(s).blocks) {
        for (const x of b.kind === 'heading' ? [b.text] : splitSentences(b.text.replace(DATELINE, '$1'))) {
          const full = x.replace(/[.]$/, '');
          // A heading is whole by nature; a sentence must reach its own full stop.
          if (full.length > stem.length && full.length <= 260 && full.toLowerCase().startsWith(key) && !CUT_END.test(x) && (b.kind === 'heading' || /[.!?]["”’)]*$/.test(x))) {
            return { text: dropSite(full, o.hosts ?? [], o.company ?? null), complete: true, restored: true };
          }
        }
      }
    }
  }
  const whole = /\s(\.{3}|…)$/.test(t) ? stem.replace(/[\s,;:–—-]+$/, '') : wholeWords(stem);
  return { text: `${whole || stem}…`, complete: false, restored: false };
}

/** Every text the Company Brain holds, however the profile nests it. */
export function brainTexts(profile: unknown, depth = 0): string[] {
  if (typeof profile === 'string') return profile.trim() ? [profile.trim()] : [];
  if (!profile || typeof profile !== 'object' || depth > 6) return [];
  return Object.values(profile as Record<string, unknown>).flatMap((v) => brainTexts(v, depth + 1));
}

/** LISA quotes the Company Brain cut at a fixed length (relevance.ts: 60). */
const QUOTE_CUTS = [60, 70, 90] as const;
/**
 * Put back the Company Brain's own full wording where LISA quoted the first 60 characters of it. Only when exactly
 * one saved text begins that way; otherwise the quote is shown as cut.
 */
export function completeBrainQuotes(text: string, saved: readonly string[]): string {
  const swap = (q: string): string => {
    if (!QUOTE_CUTS.some((n) => q.length === n || q.length === n - 1)) return q;
    const hits = [...new Set(saved.filter((s) => s.length > q.length && s.startsWith(q)))];
    if (hits.length === 1) return hits[0].replace(/[.;,\s]+$/, '');
    return saved.some((s) => s === q || s.trim() === q.trim()) ? q : `${wholeWords(q) || q}…`;
  };
  return text.replace(/(goal\s+")([^"]+)(")/gi, (_a, a: string, q: string, z: string) => a + swap(q) + z).replace(/(Relates to your goal: )(.+)$/i, (_a, a: string, q: string) => a + swap(q));
}

/** "Kestrel Fabrication opens a plant" with company "Kestrel Fabrication" → "Opens a plant".
 *  Only when the title starts with the exact company name followed by a space or ':' — otherwise the
 *  saved title is shown as it is. */
export function headlineWithoutCompany(title: string, company: string | null): string {
  if (!company) return title;
  const t = title.trim();
  const c = company.trim();
  if (c.length < 2 || t.length <= c.length + 3) return title;
  if (t.slice(0, c.length).toLowerCase() !== c.toLowerCase()) return title;
  const rest = t.slice(c.length).replace(/^\s*[:\-–—]\s*/, ' ').trimStart();
  if (!/^[\p{L}\p{N}$]/u.test(rest)) return title;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
