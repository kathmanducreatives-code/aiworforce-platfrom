// W9 (2026-12-25): the strategic block in ORION and LYRA model prompts. Offline: no model is called.
// Off by default and byte-for-byte unchanged when off; bounded; facts only; answer prompts only.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { MemoryItem } from "../../../supabase/functions/_shared/brainMemoryModel.ts";
import { loadCompanyBrainContext, type LoaderDb, type SharedBrainContext } from "../../../supabase/functions/_shared/companyBrainContextLoader.ts";
import {
  STRATEGY_PROMPT_EMPTY, STRATEGY_PROMPT_FLAG, STRATEGY_PROMPT_RULES, strategyPromptBlock, strategyPromptEnabled, strategyPromptMaxChars, withStrategy,
} from "../../../supabase/functions/_shared/brainStrategy/promptBlock.ts";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const USER = "11111111-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-24T12:00:00.000Z");
const at = (iso: string) => new Date(iso).toISOString();

let seq = 0;
function item(over: Partial<MemoryItem> = {}): MemoryItem {
  seq++;
  return {
    id: `m-${seq}`, workspace_id: A, kind: "preference", category: "icp", fact_key: `k.${seq}`, scope: "workspace", scope_ref: null,
    value_type: "text", value: "x", version: 1, source_type: "user_provided", source_ref: null, source_url: null,
    verification_status: "user_confirmed", confidence: "high", lifecycle_status: "active", persistence: "persistent",
    approval_status: "not_required", created_by_kind: "user", created_by_agent: null, approved_by: null, proposal_id: null,
    observed_at: at("2026-12-01T00:00:00Z"), review_at: null, expires_at: null, updated_at: at("2026-12-01T00:00:00Z"), redacted_at: null, ...over,
  };
}
type Row = Record<string, unknown>;
function fakeDb(tables: Record<string, Array<Row | MemoryItem>>): LoaderDb {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])] as Row[];
      // deno-lint-ignore no-explicit-any
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = {
        select() { return q; },
        eq(c: string, v: unknown) { rows = rows.filter((r) => r[c] === v); return q; },
        in(c: string, vs: unknown[]) { rows = rows.filter((r) => vs.includes(r[c])); return q; },
        order(c: string, o: { ascending: boolean }) { rows.sort((x, y) => (String(x[c]) < String(y[c]) ? -1 : 1) * (o.ascending ? 1 : -1)); return q; },
        limit(n: number) { rows = rows.slice(0, n); return q; },
        then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) { return Promise.resolve({ data: rows, error: null }).then(res, rej); },
      };
      return q;
    },
  };
}
const PROFILE = {
  schema_version: 2,
  company: { name: "DockFlow", description: "Dock scheduling software for warehouses" },
  target_customer: { industries: ["Logistics"], geography: ["Midwest"], company_size: { min: 50, max: 1000 } },
  buyer_personas: { titles: ["VP Operations"] },
  triggers: ["opening a new warehouse", "hiring a dock supervisor"],
  goals: { gtm: "Win logistics customers in the Midwest by March" },
};
async function load(profile: Row | null = PROFILE, memory: MemoryItem[] = []): Promise<SharedBrainContext> {
  const r = await loadCompanyBrainContext(fakeDb({
    workspace_members: [{ workspace_id: A, user_id: USER }],
    company_brain: profile ? [{ workspace_id: A, profile, updated_at: at("2026-11-20T00:00:00Z"), onboarding_completed: true }] : [],
    company_brain_memory: memory,
    company_brain_revisions: [{ workspace_id: A, revision: 2, changed_sections: ["goals"], written_at: at("2026-11-01T00:00:00Z"), actor_kind: "user" }],
    company_brain_memory_proposals: [],
  }), A, { userId: USER, now: NOW });
  assert(r.ok);
  return r.context;
}


const ON = { enabled: true, now: NOW };

Deno.test("W9 switch: off unless AGENTORY_BRAIN_STRATEGY_PROMPT is explicitly on; off adds nothing at all", async () => {
  assertEquals(STRATEGY_PROMPT_FLAG, "AGENTORY_BRAIN_STRATEGY_PROMPT");
  assertEquals(strategyPromptEnabled(() => undefined), false);
  assertEquals(strategyPromptEnabled(() => "false"), false);
  assertEquals(strategyPromptEnabled(() => "yes please"), false);
  for (const v of ["true", "TRUE", "1", "on"]) assertEquals(strategyPromptEnabled(() => v), true, v);
  const c = await load();
  const off = strategyPromptBlock(c, "orion.brief", { enabled: false, now: NOW });
  assertEquals(off, { text: "", stamp: null });
  assertEquals(withStrategy("WORKSPACE BLOCK", off), "WORKSPACE BLOCK", "byte-for-byte the previous prompt");
  assertEquals(withStrategy(null, strategyPromptBlock(c, "orion.brief", ON)), null, "no usable Brain → nothing appended");
});

Deno.test("W9 block: goals with deadlines and days left, the offer, triggers, and the fact rule", async () => {
  const c = await load();
  const p = strategyPromptBlock(c, "orion.brief", ON);
  assertStringIncludes(p.text, "STRATEGIC CONTEXT (orion.brief");
  assertStringIncludes(p.text, 'Goal: "Win logistics customers in the Midwest by March"');
  assertStringIncludes(p.text, "due 2027-03-31 (97 days)");
  assertStringIncludes(p.text, "Buying trigger:");
  assert(p.text.endsWith(STRATEGY_PROMPT_RULES), "the fact rule is always last");
  assertStringIncludes(STRATEGY_PROMPT_RULES, "never invent a goal, a deadline, a target or progress");
  assert(p.stamp && p.stamp.task === "orion.brief" && p.stamp.prompt_version === "sprompt1" && p.stamp.chars === p.text.length);
  assertEquals(p.stamp!.strategy_id, c.strategy!.strategy_id);
  const l = strategyPromptBlock(c, "lyra.draft", ON);
  assertStringIncludes(l.text, "STRATEGIC CONTEXT (lyra.draft");
  assert(!l.text.includes("Watch for"), "task-specific: LISA's monitoring lines are not LYRA's");
});

Deno.test("W9 block: learned rankings say who said so; no memory ids, no pending proposals, no decisions", async () => {
  const learned = (basis: string | undefined, label: string, direction: string) => item({
    category: "learned_ranking", value_type: "object", fact_key: `learned.place.${label}`,
    value: { feature: "place", key: label, direction, label, ...(basis ? { basis } : {}) },
  });
  const c = await load(PROFILE, [learned("stated", "ohio", "prefer"), learned("inferred", "texas", "deprioritize"), learned(undefined, "kansas", "prefer")]);
  const p = strategyPromptBlock(c, "orion.brief", ON).text;
  assertStringIncludes(p, "Learned (approved, the team told us): rank ohio higher — ranking only");
  assertStringIncludes(p, "Learned (approved, Agentory noticed): rank texas lower — ranking only");
  assertStringIncludes(p, "Learned (approved): rank kansas higher — ranking only");
  assert(!/\bm-\d+\b/.test(p), "no memory ids in a prompt");
  // A pending proposal is not served by the loader, so it can never reach a prompt.
  const r = await loadCompanyBrainContext(fakeDb({
    workspace_members: [{ workspace_id: A, user_id: USER }],
    company_brain: [{ workspace_id: A, profile: PROFILE, updated_at: at("2026-11-20T00:00:00Z"), onboarding_completed: true }],
    company_brain_memory: [], company_brain_revisions: [],
    company_brain_memory_proposals: [{ workspace_id: A, status: "pending", category: "learned_ranking", value: { label: "PENDINGSECRET" } }],
  }), A, { userId: USER, now: NOW });
  assert(r.ok);
  assert(!strategyPromptBlock(r.context, "orion.brief", ON).text.includes("PENDINGSECRET"));
});

Deno.test("W9 size guard: every task's block stays inside its budget, even for an overfull Brain", async () => {
  const goals = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`g${i}`, `Win ${i + 2} logistics customers in Ohio, Kansas and Texas by March 2027 with a very long description ${"x".repeat(80)}`]));
  const big = { ...PROFILE, goals, products: Array.from({ length: 20 }, (_, i) => ({ name: `Product ${i} ${"y".repeat(90)}` })),
    triggers: Array.from({ length: 30 }, (_, i) => `opening warehouse number ${i}`) };
  const c = await load(big);
  for (const task of ["orion.brief", "lyra.draft"] as const) {
    const p = strategyPromptBlock(c, task, ON);
    assert(p.text.length <= strategyPromptMaxChars(task), `${task}: ${p.text.length} > ${strategyPromptMaxChars(task)}`);
    assertStringIncludes(p.text, "lower-priority line");
  }
  assertEquals(strategyPromptMaxChars("orion.brief"), 1800 + STRATEGY_PROMPT_RULES.length + 1);
});

Deno.test("W9 empty and missing Brains: one fixed line, or nothing; never an invented strategy", async () => {
  const bare = await load({ schema_version: 2, company: { name: "Acme" } });
  const p = strategyPromptBlock(bare, "orion.brief", ON);
  assert(p.text === STRATEGY_PROMPT_EMPTY || p.text.endsWith(STRATEGY_PROMPT_RULES), p.text);
  if (p.text === STRATEGY_PROMPT_EMPTY) assertStringIncludes(p.text, "Do not assume any.");
  const none = await load(null);
  assertEquals(strategyPromptBlock(none, "orion.brief", ON), { text: "", stamp: null });
  assertEquals(strategyPromptBlock(null, "lyra.draft", ON), { text: "", stamp: null });
});

// ── Wiring (source-level): which prompts may carry the block, and which never do ──
const read = (p: string) => Deno.readTextFileSync(new URL(`../../../supabase/functions/${p}`, import.meta.url));

Deno.test("W9 wiring: ORION answer prompts only; routing, understanding, ATLAS and LISA keep the unchanged block", () => {
  const pc = read("pilot-chat/index.ts");
  assertEquals((pc.match(/workspaceContext: orionAnswerContext/g) ?? []).length, 2, "converse + draft, nothing else");
  assert(/orionDraftSystemPrompt\(\{\s*workspaceContext: orionAnswerContext/.test(pc));
  assert(/converseSystemPrompt\(\{\s*workspaceContext: orionAnswerContext/.test(pc));
  assert(/understandRequest\(message, \{\s*workspaceContext: workspaceContextBlock/.test(pc), "understanding unchanged");
  assert(/lisaSystemPrompt\(\{[^}]*workspaceContext: workspaceContextBlock/.test(pc), "LISA unchanged");
  assert(/atlasPlanningPrompt\(\{[^}]*workspaceContext: workspaceContextBlock/.test(pc), "ATLAS planning unchanged");
  assert(pc.includes('strategyPromptBlock(chatBrain.shared, "orion.brief", { enabled: strategyPromptEnabled() })'));
  assert(!/contractBrainInput\([^)]*strateg/i.test(pc), "the frozen ATLAS Brain contract never sees strategy");
  assertEquals((pc.match(/\.\.\.strategyMeta\(\)/g) ?? []).length, 2, "the stamp is recorded on both answers");
});

Deno.test("W9 wiring: the daily brief words from the block as FACTS and stores the stamp; LYRA appends it to its memory block", () => {
  const db = read("daily-brief/index.ts");
  assert(db.includes('strategyPromptBlock(shared, "orion.brief", { enabled: strategyPromptEnabled() })'));
  assert(/const brainBlock = [\s\S]{0,300}briefStrategy\.text/.test(db), "inside brainBlock, which modelFacts validates against");
  assert(db.includes("brain_strategy_prompt: briefStrategy.stamp"));
  assert(db.includes("raw: { ...brief, brain: briefBrain },"), "the B2.4 stamp line is unchanged");
  const ra = read("run-agent/index.ts");
  assertEquals((ra.match(/strategyPromptBlock\(/g) ?? []).length, 1);
  assert(ra.includes('strategyPromptBlock(loaded.context, "lyra.draft", { enabled: strategyPromptEnabled() })'));
  // It rides on memoryBlock, so the existing content gate (contentGate && useBrain) still decides.
  assert(ra.includes("(contentGate && useBrain && memoryBlock ? `\\n\\n${memoryBlock}` : \"\")"));
});

Deno.test("W9: LISA and ATLAS code never imports the prompt block", () => {
  for (const f of ["_shared/lisa/collectors.ts", "_shared/lisa/pipeline.ts", "_shared/lisa/relevance.ts", "lead-pipeline/index.ts", "_shared/leadPipeline/brainContext.ts", "lisa-monitor/handler.ts"]) {
    let t = ""; try { t = read(f); } catch { continue; }
    assert(!t.includes("promptBlock"), f);
  }
});
