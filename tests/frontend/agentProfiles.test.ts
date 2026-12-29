// Every agent has one face and one complete profile, on every page.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AGENT_PROFILES, profileCopyOf } from "../../src/config/agentProfiles.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const AGENTS = ["orion", "atlas", "lisa", "lyra"];

Deno.test("each agent has a profile that links only to pages that exist", () => {
  const app = read("src/App.tsx");
  assertEquals(Object.keys(AGENT_PROFILES).sort(), [...AGENTS].sort());
  for (const p of Object.values(AGENT_PROFILES)) {
    assert(p.does.length > 0 && p.never.length > 0 && p.pages.length > 0);
    for (const { path } of p.pages) assert(app.includes(`path="${path}"`), path);
  }
  assertEquals(profileCopyOf("a-custom-agent"), null);
  assertEquals(profileCopyOf("toString"), null);
});

Deno.test("each agent has a transparent portrait, and the Agents page uses no second set of faces", () => {
  for (const a of AGENTS) assert(Deno.statSync(new URL(`../../src/assets/agents/dashboard/${a}.webp`, import.meta.url)).size > 20_000);
  assert(!read("src/components/agents/AgentCardPortrait.tsx").includes("cutouts/"));
});

Deno.test("Orion's profile opens by its real id, and a missing capabilities table cannot hide the roster", () => {
  const page = read("src/pages/Agents.tsx");
  assert(!page.includes("setSelected('pilot')"));
  assert(!page.includes("agent_capabilities("));
});
