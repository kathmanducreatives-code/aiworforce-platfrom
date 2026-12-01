// Chat bubbles render ATLAS's qualification tables and the specialists' italic headers (Brain TEST,
// 2026-12-01: tables showed as raw pipes, headers as raw underscores). Identifiers keep their underscores.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { looksLikeMarkdown, parseInline, parseMarkdown, type Block } from "../../src/lib/miniMarkdown.ts";
import { specialistHeader } from "../../supabase/functions/_shared/specialistTurns.ts";

Deno.test("a pipe table becomes a table block (header, rows, cell text)", () => {
  const t = "**Qualification check — Kestrel**\n\n| Criterion | Status |\n|---|---|\n| Industry | ✓ met |\n| Company size | ? unknown |";
  assertEquals(looksLikeMarkdown(t), true);
  const table = parseMarkdown(t).find((b) => b.type === "table") as Extract<Block, { type: "table" }>;
  assertEquals(table.header.map((h) => h[0].text), ["Criterion", "Status"]);
  assertEquals(table.rows.map((r) => r.map((c) => c[0].text)), [["Industry", "✓ met"], ["Company size", "? unknown"]]);
});

Deno.test("the ATLAS and LYRA reply headers render as italics, not raw underscores", () => {
  for (const agent of ["atlas", "lyra"] as const) {
    const h = specialistHeader(agent, true);
    assertEquals(looksLikeMarkdown(h), true);
    const block = parseMarkdown(h)[0] as Extract<Block, { type: "p" }>;
    assertEquals(block.inline.length, 1);
    assertEquals([block.inline[0].italic, block.inline[0].text.startsWith("_")], [true, false]);
  }
});

Deno.test("identifiers keep their underscores and are not italicised", () => {
  assertEquals(parseInline("read signal_events and lisa_scan_runs"), [{ text: "read signal_events and lisa_scan_runs", bold: false }]);
  assertEquals(looksLikeMarkdown("stored in signal_events only"), false);
});
