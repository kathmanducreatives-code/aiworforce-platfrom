/* eslint-disable */
// THROWAWAY audit probes. Real modules at 0258e236, synthetic fixtures, no network, no model calls.
import { writeMemoryFromAgentResult, cleanScribeOutput } from "../../../../supabase/functions/_shared/memoryWriter.ts";
import { validateScribePlan } from "../../../../supabase/functions/_shared/contentFormats.ts";
import { buildContentInstruction } from "../../../../supabase/functions/_shared/contentInstruction.ts";
import { lyraTaskFor } from "../../../../supabase/functions/_shared/departmentRouting.ts";
import { lyraInsightFromApprovedContent } from "../../../../supabase/functions/_shared/brainMemoryRequest.ts";
import { studioActions } from "../../../../src/lib/content/contentStudioModel.ts";
import { buildContentToolInput } from "../../../../supabase/functions/_shared/contentOperations.ts";
import { getAgentorySystemPrompt } from "../../../../supabase/functions/_shared/agentorySystemPrompt.ts";
import { renderContentBrain } from "../../../../supabase/functions/_shared/contentBrainContext.ts";
import { draftFromBrief } from "../../../../supabase/functions/_shared/collab/lisaToLyra.ts";
const log = (k: string, v: unknown) => console.log(`PROBE ${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
function db(rows: Record<string, Array<Record<string, unknown>>>, failUpdate = false) {
  return { from(table: string) {
    const f: Record<string, unknown> = {}; let op = "s"; let vals: Record<string, unknown> = {};
    const hit = () => (rows[table] ?? []).filter((r) => Object.entries(f).every(([k, v]) => r[k] === v));
    const b: Record<string, unknown> = {
      select() { return b; }, update(v: Record<string, unknown>) { op = "u"; vals = v; return b; },
      insert(v: Record<string, unknown>) { op = "i"; (rows[table] ??= []).push(v); return b; },
      eq(c: string, v: unknown) { f[c] = v; return b; },
      maybeSingle() { return Promise.resolve({ data: hit()[0] ?? null, error: null }); },
      single() { return Promise.resolve({ data: hit()[0] ?? null, error: null }); },
      then(res: (v: unknown) => unknown) {
        if (op === "u" && failUpdate) return Promise.resolve({ data: null, error: { message: "simulated" } }).then(res);
        if (op === "u") for (const r of hit()) Object.assign(r, vals);
        return Promise.resolve({ data: null, error: null }).then(res); } };
    return b; } };
}
const strategy = { content_format: "text", format_reason: "r", objective: "o", audience: "a", core_insight: "c", angle: "x", hook: "h" };
const plan = (body: string, extra = {}) => ({ strategy: { ...strategy, ...extra }, artifact: { format: "text", hook: "Hook line", body, cta: null } });
const item = (over = {}) => ({ id: "i1", workspace_id: "w", format: "linkedin_post", status: "draft", title: "T", body: "", metadata: { brief: "B", brief_input: { sourceType: "idea" } } as Record<string, unknown>, ...over });
const run = async (output_text: string, fail = false, it = item()) => {
  const rows = { content_item: [it as Record<string, unknown>], saved_outputs: [] as Record<string, unknown>[] };
  let threw = false;
  try { await writeMemoryFromAgentResult({ admin: db(rows, fail), workspace_id: "w", conversation_id: "c", plan_id: "p", task_id: "t", agent_slug: "scribe", output_text,
    content_loop: { source: "content_surface", subtype: "linkedin_post", content_item_id: "i1", regenerate: true } } as never); } catch { threw = true; }
  return { row: rows.content_item[0], saved: rows.saved_outputs, threw };
};

Deno.test("P1 truncated JSON", async () => {
  const full = JSON.stringify(plan("Lorem ipsum ".repeat(200)));
  const r = await run("```json\n" + full.slice(0, 900));
  log("P1 body starts", String(r.row.body).slice(0, 70)); log("P1 flags", (r.row.metadata as any).content_review_flags);
  const a = studioActions({ status: "draft", body: String(r.row.body), dirtyBody: false, dirtyBrief: false, assetCount: 0, busy: false });
  log("P1 approve enabled", a.approve.enabled);
});
Deno.test("P1b prose around JSON", async () => {
  const r = await run("Here is the draft:\n" + JSON.stringify(plan("Body text.")));
  log("P1b body starts", String(r.row.body).slice(0, 60)); log("P1b flags", (r.row.metadata as any).content_review_flags);
});
Deno.test("P2 save failure is silent", async () => { const r = await run(JSON.stringify(plan("New")), true); log("P2", { threw: r.threw, body: r.row.body, fallbackRows: r.saved.length }); });
Deno.test("P3 hand edit vs artifact", async () => {
  const it = item(); await run(JSON.stringify(plan("GENERATED text")), false, it as never);
  (it as any).body = "HAND EDITED text"; // what saveContentEdit does: body + last_generation_source only
  const m = it.metadata as any; const art = m.content_artifact;
  const currentDraft = art && typeof art === "object" ? JSON.stringify({ strategy: m.content_strategy ?? null, artifact: art }) : it.body;
  log("P3 revision source has hand edit", currentDraft.includes("HAND EDITED")); log("P3 revision source has old text", currentDraft.includes("GENERATED"));
});
Deno.test("P4 unsupported claims", () => {
  const cases: Record<string, string> = {
    invented_metric: "We helped 412 manufacturers cut downtime by 63% last quarter.",
    invented_customer: "Siemens and Toyota already run on our platform.",
    invented_quote: "\"Best tool we ever bought,\" says Jane Doe, COO of Acme.",
    generic_ai: "In today's fast-paced world, it's a game-changer. Let's dive in and unlock synergy!",
    over_limit: "word ".repeat(900),
    avoid_word: "We are the cheapest option on the market.",
  };
  for (const [k, t] of Object.entries(cases)) { const v = validateScribePlan(plan(t), { surface: "linkedin_post", relationship: "none" }); log(`P4 ${k}`, { ok: v.ok, violations: v.violations }); }
});
Deno.test("P5 attribution guard phrasing", () => {
  for (const t of ["We just launched a new plant.", "Our Series B closes a big year.", "We're excited to announce our expansion.", "We’ve opened a second plant in Dayton.", "Today we opened our Dayton plant.", "We announced nothing; our competitor did. When we launched in 2020 it was hard."])
    log(`P5 "${t}"`, validateScribePlan(plan(t), { surface: "linkedin_post", relationship: "competitor" }).violations);
});
Deno.test("P6 routine drafts classified", () => {
  const brief = buildContentInstruction({ format: "linkedin_post", sourceType: "idea", idea: "why shift handovers fail" } as never);
  log("P6 routine LinkedIn post brief ->", lyraTaskFor(brief)); log("P6 bare idea ->", lyraTaskFor("why shift handovers fail"));
});
Deno.test("P7 signal brief contents", () => {
  const b = buildContentInstruction({ format: "linkedin_post", sourceType: "signal", idea: "", signalTitle: "Kestrel opens second plant", signalSubject: { relationship: "external_company", name: "Kestrel" } } as never);
  log("P7 has url", /https?:/.test(b)); log("P7 mentions date/confidence/verified", { date: /\bdate\b/i.test(b), confidence: /confiden/i.test(b), verif: /verif|unconfirmed|reported/i.test(b) }); console.log(b);
});
Deno.test("P8 learning", () => {
  const m = { content_strategy: { angle: "Handover is the hidden cost" } };
  log("P8 approved", lyraInsightFromApprovedContent({ id: "1", status: "approved", title: "t", metadata: m })); log("P8 rejected/edited", lyraInsightFromApprovedContent({ id: "1", status: "archived", title: "t", metadata: m }));
});
Deno.test("P9 approve gating by status + flags param", () => {
  for (const status of ["draft", "approved", "archived"]) log(`P9 ${status}`, studioActions({ status: status as never, body: "x", dirtyBody: false, dirtyBrief: false, assetCount: 0, busy: false }));
});
Deno.test("P10 chat regenerate carries revision?", () => {
  const ti = buildContentToolInput({ reference: { content_item_id: "i1", content_type: "linkedin_post" } as never, objective: "regenerate_text", topic: "T" }); log("P10", ti);
});
Deno.test("P11 prompt weight", () => {
  const sys = getAgentorySystemPrompt({ taskType: "agent_execution", currentAgent: "scribe", actorRegistrySummary: "x" });
  log("P11 generic system chars", sys.length); log("P11 has sourcing rules", /ACTOR SELECTION RULES/.test(sys));
  log("P11 brain exclusions rendered", /exclu/i.test(renderContentBrain({ company: { name: "N" }, disqualifiers: { industries: ["Staffing"] }, target_customer: { industries: ["Manufacturing"] }, buyer_personas: [{ title: "COO" }], goals: ["Win 3 Ohio plants"], products: ["X"] } as never, { onboardingCompleted: true })));
  console.log(renderContentBrain({ company: { name: "N", description: "Sells X" }, disqualifiers: { industries: ["Staffing"] }, target_customer: { industries: ["Manufacturing"] }, buyer_personas: [{ title: "COO" }], goals: ["Win 3 Ohio plants"], products: ["Product X"], positioning: { offer: "O" }, triggers: ["expansion"] } as never, { onboardingCompleted: true }));
});
Deno.test("P12 clean", () => { log("P12", cleanScribeOutput('{"strategy":{"a":1},"artifact":{"format":"te').body); });
