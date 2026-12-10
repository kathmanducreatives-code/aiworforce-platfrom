// Brain TEST installers · ATLAS V5 and LISA must never overwrite or disable each other's configuration,
// and provider authorization stays SEPARATE (unified integration, 2026-12-02). Static checks only.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const ATLAS = read("scripts/test-project/brain-test/install-atlas-v5.sh");
const LISA = read("scripts/test-project/brain-test/install-lisa.sh");
const forbidden = (src: string) => new RegExp(src.match(/FORBIDDEN_SECRETS='([^']+)'/)![1]);
const LISA_SET = ["LISA_V2_ENABLED", "LISA_V2_WORKSPACES", "LISA_FIXTURE_MODE", "LISA_FIXTURE_WORKSPACES"];

Deno.test("LISA installer writes only its four LISA_* fixture flags — never an ATLAS, provider or shared key", () => {
  const block = LISA.slice(LISA.indexOf('supabase secrets set --project-ref "$REF"'), LISA.indexOf(">/dev/null", LISA.indexOf('supabase secrets set --project-ref "$REF"')));
  const names = [...block.matchAll(/\b([A-Z][A-Z0-9_]+)=/g)].map((m) => m[1]);
  assertEquals(names.sort(), [...LISA_SET].sort());
  assert(!/\bsecrets unset\b/.test(LISA.replace(/^#.*$/gm, "")), "LISA never unsets anything");
});

Deno.test("ATLAS installer never writes LISA_* and LISA never writes ATLAS flags", () => {
  const flags = ATLAS.split("\n").filter((l) => /^\s*(FLAGS=|.*FLAGS\+=)/.test(l)).join("\n");
  assert(!/LISA_/.test(flags), flags);
  for (const n of ["LEAD_PIPELINE", "PROVIDER_", "LEADOCEAN", "ATLAS_", "AGENTORY_MISSION"]) assert(!LISA_SET.some((x) => x.startsWith(n)));
});

Deno.test("both installers keep refusing the SHARED provider keys and the schedule flag (no safety check removed)", () => {
  const a = forbidden(ATLAS), l = forbidden(LISA);
  for (const k of ["APIFY_API_TOKEN", "LISA_V2_SCHEDULE_ENABLED"]) { assert(a.test(k), `ATLAS refuses ${k}`); assert(l.test(k), `LISA refuses ${k}`); }
  assert(l.test("FIRECRAWL_API_KEY"));
  // LISA's own provider authorization is refused for this fixture-mode install as well.
  for (const k of ["LISA_FIRECRAWL_API_KEY", "LISA_APIFY_API_TOKEN", "LISA_JOBS_PROVIDER", "LISA_PROVIDER_WORKSPACES"]) assert(l.test(k), k);
  // The LISA-scoped Apify name does NOT trip ATLAS's isolation check (anchored names), so a later,
  // approved LISA pilot never forces ATLAS's safety check to be weakened.
  assert(!a.test("LISA_APIFY_API_TOKEN"));
});

Deno.test("disjoint deployments: different migrations and functions; neither redeploys pilot-chat", () => {
  const atlasMig = ATLAS.match(/MIGRATIONS="([^"]+)"/)![1].split(/\s+/);
  const lisaMig = LISA.match(/MIGRATIONS="([^"]+)"/)![1].split(/\s+/);
  assertEquals(atlasMig.filter((m) => lisaMig.includes(m)), []);
  assert(lisaMig.includes("20261201120000_lisa_real_intelligence"));
  assert(/brain_test_deploy_functions "\$REF" lead-pipeline provider-connections/.test(ATLAS));
  assert(/FUNCTIONS="\$\{LISA_INSTALL_FUNCTIONS:-lisa-monitor\}"/.test(LISA));
});

Deno.test("code: LISA never sends the shared keys; ATLAS/Radar/chat never read LISA's provider keys", () => {
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const e of Deno.readDirSync(new URL(`../../${dir}`, import.meta.url))) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory) out.push(...walk(p)); else if (p.endsWith(".ts")) out.push(p);
    }
    return out;
  };
  const lisaFiles = [...walk("supabase/functions/_shared/lisa"), ...walk("supabase/functions/lisa-monitor")];
  for (const f of lisaFiles) {
    const src = read(f);
    // The only reads of the shared names are presence checks ("set"), never a value passed to a provider.
    for (const m of src.matchAll(/env\("(FIRECRAWL_API_KEY|APIFY_API_TOKEN)"\)([^,\n]*)/g)) assert(/\? "set"/.test(m[2]), `${f}: ${m[0]}`);
    assert(!/Deno\.env\.get\("(FIRECRAWL_API_KEY|APIFY_API_TOKEN)"\)/.test(src), f);
  }
  for (const f of ["supabase/functions/lead-pipeline/index.ts", "supabase/functions/pilot-chat/index.ts", "supabase/functions/run-radar-scan/index.ts"]) {
    assert(!/LISA_(FIRECRAWL_API_KEY|APIFY_API_TOKEN|PROVIDER_WORKSPACES|JOBS_PROVIDER)/.test(read(f)), f);
  }
});

Deno.test("brain-test deploy writes only model-spend / delegation-off / evidence settings; deploy-fn writes no secret", () => {
  const dep = read("scripts/test-project/brain-test/deploy-brain-test.sh");
  const block = dep.slice(dep.indexOf('supabase secrets set --project-ref "$ref"'), dep.indexOf(">/dev/null", dep.indexOf('supabase secrets set --project-ref "$ref"')));
  const names = [...block.matchAll(/\b([A-Z][A-Z0-9_]+)=/g)].map((m) => m[1]).sort();
  assertEquals(names, ["AGENTORY_DELEGATION_ENABLED", "AGENTORY_ORION_EVIDENCE_CONTEXT", "AGENTORY_ROUTE_MAX_USD_PER_CALL", "MODEL_SPEND_CEILING_USD", "MODEL_SPEND_ENFORCEMENT", "MODEL_SPEND_PERIOD_DAYS"]);
  assert(/AGENTORY_DELEGATION_ENABLED=false/.test(block), "delegation stays off");
  const wrapper = read("scripts/test-env/brain-test");
  const fn = wrapper.slice(wrapper.indexOf("  deploy-fn)"), wrapper.indexOf(";;", wrapper.indexOf('echo "deployed from')));
  assert(fn.length > 100 && !/secrets (set|unset)/.test(fn), "deploy-fn never changes a secret");
  assert(/ALLOWED=" generate-company-brain-draft .* lisa-monitor workforce-dashboard "/.test(fn), "allowlisted functions only");
  // LISA V2.2 deploys workforce-dashboard (canonical counts); the guarded path must accept it, and a
  // rollback to an earlier commit uses the same allowlist (read from this checkout).
  const allowed = /ALLOWED="([^"]+)"/.exec(fn)![1].trim().split(/\s+/);
  for (const f of ["lisa-monitor", "pilot-chat", "lead-pipeline", "daily-brief", "workforce-dashboard"]) assert(allowed.includes(f), `${f} is deployable`);
  assert(!allowed.includes("agent-collaboration"), "agent-collaboration is not part of the guarded Brain TEST set");
});
