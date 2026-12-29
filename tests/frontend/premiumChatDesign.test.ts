// Premium chat redesign (2026-12-02): the visual refinement keeps every behaviour. Pure and static checks:
// the safe Markdown subset grew (code, links, rules, fences) without becoming unsafe; the agent selector
// only ever sends the EXISTING explicit `agent` (Auto leaves routing to the server); every workflow card
// still renders from ChatView; tokens, identities, reduced motion and no-overlap layout are pinned.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { looksLikeMarkdown, parseInline, parseMarkdown } from "../../src/lib/miniMarkdown.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("markdown: inline code, http(s) links, *italic*, rules and fenced code — identifiers stay as written", () => {
  const xs = parseInline("run `lisa_record_signal` see [docs](https://docs.example/a) and *note* but a*b and signal_events stay");
  assert(xs.some((x) => x.code && x.text === "lisa_record_signal"));
  assert(xs.some((x) => x.href === "https://docs.example/a" && x.text === "docs"));
  assert(xs.some((x) => x.italic && x.text === "note"));
  assert(xs.some((x) => !x.italic && x.text.includes("a*b and signal_events")));
  // Never a non-http link (no javascript:, data:, relative).
  for (const bad of ["[x](javascript:alert(1))", "[x](data:text/html,hi)", "[x](/relative)"]) {
    assertFalse(parseInline(bad).some((x) => x.href), bad);
  }
  const blocks = parseMarkdown("Intro\n\n---\n\n```ts\nconst a = **not bold**;\n```\n\n- item");
  assertEquals(blocks.map((b) => b.type), ["p", "hr", "code", "ul"]);
  assertEquals((blocks[2] as { text: string }).text, "const a = **not bold**;", "code is verbatim");
  assert(looksLikeMarkdown("use `x` here") && looksLikeMarkdown("*Needs your confirmation:* y") && !looksLikeMarkdown("plain words"));
  // A table divider is still a table, not a rule.
  assertEquals(parseMarkdown("| a | b |\n| --- | --- |\n| 1 | 2 |")[0].type, "table");
});

Deno.test("renderer builds elements, never HTML strings; links open safely", () => {
  const src = read("src/components/chat/workspace/MarkdownText.tsx");
  assertFalse(/dangerouslySetInnerHTML/.test(src));
  assertStringIncludes(src, 'rel="noopener noreferrer"');
  assertStringIncludes(src, 'data-testid="markdown-table"');
});

Deno.test("agent selector: Auto sends no agent; a choice sends the existing explicit `agent`; an @mention still wins", () => {
  const src = read("src/components/chat/workspace/ChatComposerPro.tsx");
  // The choice lives in the shared composer draft (lib/chat/composerDraft.ts) so it survives opening/closing chat.
  assertStringIncludes(src, "useState<ComposerAgentChoice>('auto')");
  assertStringIncludes(read("src/lib/chat/composerDraft.ts"), "export type ComposerAgentChoice = 'auto' | 'orion' | 'atlas' | 'lisa' | 'lyra';");
  assertStringIncludes(src, "const chosen = chosenAgent !== 'auto' && view.kind !== 'agent' ? chosenAgent : null;");
  assertStringIncludes(src, "const addressedAgent = mentioned ? mentioned.id : department ? department : chosen ? chosen :");
  assertStringIncludes(src, "...(addressedAgent ? { agent: addressedAgent } : {})");
  // No decorative controls for unsupported features (no stop, no attachments in the composer).
  assertFalse(/Paperclip|attachment|Stop generating|StopCircle/i.test(src));
  assertStringIncludes(src, 'aria-label={submitting ? \'Sending\' : \'Send message\'}');
  assertStringIncludes(src, '<label htmlFor={inputId} className="sr-only">');
  assertStringIncludes(src, "const inputId = listen ? 'chat-composer-input' :");
});

Deno.test("conversation: every workflow card still renders; one execution path; composer below the thread", () => {
  const view = read("src/components/chat/workspace/ChatView.tsx");
  for (const card of ["<WorkflowConfirmationCard", "<ExecutionPlanCard", "<LeadSourceCard", "<PostLeadActionsCard", "<LeadIntakeCard",
    "<ClarificationCard", "<ResumeRunCard", "<BetaAccessCard", "<OrionEvidencePanel", "<MemoryOfferCard", "<OrionDraftChip"]) {
    assertStringIncludes(view, card, card);
  }
  assertStringIncludes(view, "alreadyStarted={startedCards.has(m.id)}");
  assertStringIncludes(view, "startOutcome={startOutcomes.get(m.id)}");
  assertStringIncludes(view, 'role="log"');
  assertStringIncludes(view, 'data-testid="jump-to-latest"');
  assertStringIncludes(view, "prefers-reduced-motion: reduce");
  const ws = read("src/components/chat/workspace/ChatWorkspace.tsx");
  assertStringIncludes(ws, '"ag-chat ag-chat-shell fixed inset-0 z-40 flex flex-col"');
  assertStringIncludes(ws, "The composer sits BELOW the scrolling thread (never over it)");
});

Deno.test("tokens and identities: proposed palette, restrained specialist accents, reduced motion, Geist", () => {
  const css = read("src/styles/agentory-chat.css");
  for (const t of ["--ag-bg: #060607", "--ag-sidebar: #0f1011", "--ag-surface: #161819", "--ag-composer: #191b1d", "--ag-user: #212427",
    "--ag-border: #2b2e31", "--ag-text: #ecedef", "--ag-text-2: #9298a3", "--ag-accent: #39c4a9", "prefers-reduced-motion"]) {
    assertStringIncludes(css, t);
  }
  const type = read("src/styles/typography.css");
  assertStringIncludes(type, "--ag-font: 'Geist'");
  assertStringIncludes(type, "--ag-mono: 'Geist Mono'");
  assertStringIncludes(type, "--ag-type-reading: 1rem;");
  assertStringIncludes(type, "--ag-leading-reading: 1.6;");
  assertStringIncludes(css, ".ag-prose { font-size: var(--ag-type-reading); line-height: var(--ag-leading-reading);");
  const reg = read("src/config/agentRegistry.ts");
  const accent = (id: string) => reg.slice(reg.indexOf(`id: '${id}'`)).match(/accentHex: '(#[0-9A-F]{6})'/)![1];
  assertEquals([accent("orion"), accent("atlas"), accent("lisa"), accent("lyra")], ["#A48BE0", "#4FB8A5", "#6B9BEA", "#D98AA3"]);
});
