import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { agentStatusOf, agentStatusToneOfLabel } from "../../src/lib/agent3d/agentStatus.ts";

const st = (base: string, event: { kind: string } | null = null) => ({ base, event, source: "none", reason: "r" }) as never;

Deno.test("Ready is a claim: only after a successful live read; a failed read is Unknown", () => {
  assertEquals(agentStatusOf(st("idle"), "loading"), null, "no guess while loading");
  assertEquals(agentStatusOf(st("idle"), "failed")?.tone, "unknown");
  assertEquals(agentStatusOf(st("idle"), "ok")?.tone, "ready");
  assertEquals(agentStatusOf(undefined, "ok")?.tone, "unknown", "no state for the agent is not availability");
});

Deno.test("each backend state maps to one tone and word", () => {
  assertEquals(agentStatusOf(st("working"), "ok")?.tone, "working");
  assertEquals(agentStatusOf(st("thinking"), "ok")?.label, "Thinking");
  assertEquals(agentStatusOf(st("awaiting"), "ok")?.tone, "attention");
  assertEquals(agentStatusOf(st("blocked"), "ok")?.tone, "blocked");
  assertEquals(agentStatusOf(st("idle", { kind: "completed" }), "ok")?.tone, "done");
  assertEquals(agentStatusOf(st("idle", { kind: "failed" }), "ok")?.tone, "failed");
  assertEquals(agentStatusToneOfLabel("Needs you"), "attention");
  assertEquals(agentStatusToneOfLabel("Thinking"), "working");
  assertEquals(agentStatusToneOfLabel("something else"), "unknown");
});

Deno.test("department pills use the shared chip, never an always-emerald pill", () => {
  const src = Deno.readTextFileSync(new URL("../../src/components/layout/department/AgentStatus.tsx", import.meta.url));
  assert(src.includes("AgentStatusChip") && !src.includes("bg-emerald-500/10"));
});
