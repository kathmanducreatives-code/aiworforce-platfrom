// Stage F — in-app text and surfaces use design tokens, not neutral hex literals.
// Landing/marketing art, dev screens, brand colours (e.g. LinkedIn blue) and the
// lead spreadsheet's pre-blended opaque rows (workbenchStickyBleed) are out of scope.
import { assert } from "jsr:@std/assert@1";

const MAPPED = /\b(text|bg)-\[#(f0f6fc|ece9e4|e6ebf0|c9d1d9|c9ccd1|a3a7ad|8b8f96|7d8590|8b949e|6e7278|6e7681|0a0d12|0d1117)\](?!\/)/i;
const SKIP = /\/(landing|dev)\/|VerdantBackground|LeadSpreadsheet|\/(ActivateScene|CreatePostModal|CreditsUsedRow|DecisionReviewScene|HeroCommandSurface|InlineCommandBar|LeadSourcingErrorCard|PilotBriefing|RecommendedMoves|SignalFeed|SystemImpactFooter|SystemUsageStrip|WorkforceActivityPanel|WorkforceHandoffStrip)\.tsx$/;

function* walk(dir: URL): Generator<URL> {
  for (const e of Deno.readDirSync(dir)) {
    const u = new URL(e.name + (e.isDirectory ? "/" : ""), dir);
    if (e.isDirectory) yield* walk(u); else if (e.name.endsWith(".tsx")) yield u;
  }
}

Deno.test("no mapped neutral hex literal returns to in-app components", () => {
  const offenders: string[] = [];
  for (const u of walk(new URL("../../src/", import.meta.url))) {
    if (SKIP.test(u.pathname)) continue;
    const m = Deno.readTextFileSync(u).match(MAPPED);
    if (m) offenders.push(`${u.pathname.split("/src/")[1]}: ${m[0]}`);
  }
  assert(offenders.length === 0, "use text-foreground / text-muted-foreground / --ag-fg-* / --ag-graphite:\n" + offenders.join("\n"));
});
