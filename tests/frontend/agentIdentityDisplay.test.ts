// Stage D — one public workforce: ORION, ATLAS, LISA, LYRA.
//
// The legacy names (Pilot, Scout, Aria, Hawk, Penn, Scribe, Mira) stay as BACKEND
// slugs — DB rows, task types, routing — and are never renamed. This guard is about
// what a person reads: no legacy name in UI copy, outside comments.
import { assert, assertEquals } from "jsr:@std/assert@1";

const ROOT = new URL("../../", import.meta.url);
const read = (p: string) => Deno.readTextFileSync(new URL(p, ROOT));
const LEGACY = /\b(Pilot|Scout|Aria|Hawk|Penn|Scribe|Mira)\b/;

const stripComments = (t: string) =>
  t.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, "$1")).join("\n");

function* walk(dir: string): Generator<string> {
  for (const e of Deno.readDirSync(new URL(dir, ROOT))) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory) yield* walk(p);
    else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) yield p;
  }
}

// Not rendered anywhere (no importers) — removed or rebuilt in a later stage, not renamed here.
const UNMOUNTED = new Set([
  "ActivateScene", "CreatePostModal", "CreditsUsedRow", "DecisionReviewScene", "HeroCommandSurface",
  "InlineCommandBar", "LeadSourcingErrorCard", "PilotBriefing", "RecommendedMoves", "SignalFeed",
  "SystemImpactFooter", "SystemUsageStrip", "WorkforceActivityPanel", "WorkforceHandoffStrip",
  "departmentConfig", // only read by the unmounted WorkforceDock / DepartmentPreview / handoff strip
  "dockAgents", // placeholder dock data; replaced with the live roster in the components stage
]);

Deno.test("no legacy agent name reaches UI copy", () => {
  const hits: string[] = [];
  for (const f of walk("src")) {
    // src/lib/mcp is compiled into the hosted mcp function (supabase/functions/mcp) — not UI, not touched here.
    if (f.startsWith("src/lib/mcp/")) continue;
    const base = f.split("/").pop()!.replace(/\.tsx?$/, "");
    if (UNMOUNTED.has(base)) continue;
    stripComments(read(f)).split("\n").forEach((l, i) => { if (LEGACY.test(l)) hits.push(`${f}:${i + 1}: ${l.trim()}`); });
  }
  assertEquals(hits, [], "say Orion / Atlas / Lisa / Lyra in copy; legacy names are backend slugs only");
});

Deno.test("canned chat prompts carry no agent name, so backend routing is unchanged", () => {
  // The backend recognises only @orion/@atlas/@lisa/@lyra (and "Name," / "ask name").
  // The old prompts addressed legacy names it ignored, so they were routed by meaning.
  // Dropping the name keeps that; adding a public name would have changed it.
  const files = [
    "src/lib/workflows/registry.ts", "src/components/chat/workspace/workbench/OutputActionBar.tsx",
    "src/components/chat/workspace/workbench/FailureRecoveryCard.tsx", "src/lib/signalIdeaActions.ts",
    "src/components/shared/CommandPalette.tsx",
  ];
  const addressed = /(^|[`'"]\s*)(@?(orion|atlas|lisa|lyra|pilot|scout|aria|hawk|penn|scribe)\s*[,:]|@(orion|atlas|lisa|lyra|pilot|scout|aria|hawk|penn|scribe)\b|\bask (orion|atlas|lisa|lyra) to\b)/i;
  for (const f of files) {
    const prompts = stripComments(read(f)).split("\n").filter((l) => /buildPrompt|prompt:|prefill\(|return `|^\s*['"]/.test(l));
    for (const l of prompts) assert(!addressed.test(l), `${f}: ${l.trim()}`);
  }
});

Deno.test("identity copy comes from the registry where it is dynamic", () => {
  const agents = read("src/pages/Agents.tsx");
  assert(agents.includes("{pilot.name}</h2>") && agents.includes("Plan with {pilot.name}"), "the coordinator card names Orion via the registry");
  const workflows = read("src/pages/Workflows.tsx");
  assert(workflows.includes("PUBLIC_AGENTS[id].name") && workflows.includes("lookupPublicAgent(a)?.id === agentFilter"),
    "workflow filters are the public departments, matched through the registry");
  assert(!/label: '(Pilot|Scout|Aria|Hawk|Penn|Scribe)'/.test(workflows));
});
