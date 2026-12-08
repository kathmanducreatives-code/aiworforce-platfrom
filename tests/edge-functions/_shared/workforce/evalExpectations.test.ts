// The live evaluation's expectations are REACHABLE: an ideal reading of each round-2 case, through the
// real decideWorkforce + directives, passes the eval's own judge. A live failure therefore means the
// model's reading was wrong, never that the expectation was impossible.
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { CASES, judge } from "../../../../scripts/eval/workforce-understanding-live.ts";
import { parseRequestStrict } from "../../../../supabase/functions/_shared/requestV1Parser.ts";
import { decideWorkforce } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { addressedAgent } from "../../../../supabase/functions/_shared/workforceRouting.ts";
import { modelRequest } from "../../_helpers/pilotTurn.ts";

type P = Parameters<typeof modelRequest>[0];
const ev = (e: string) => [{ event: e }];
const all = (v: string) => [{ kind: "prior_result", value: v, cardinality: "all" as const }];
const saved = (v: string) => [{ kind: "saved_set", value: v, cardinality: "all" as const }];
const L3 = (e = "expansion"): P => [{ objective: "source", entity: "company", requirements: ev(e) },
  { objective: "research", entity: "company", depends_on: ["part1"] }, { objective: "converse", entity: "company", shape: "answer", depends_on: ["part2"] }];
const IDEAL: Record<string, P> = {
  N1: L3(), N2: L3("funding"), N3: L3(), O1: L3(), O3: L3(), P3: L3("funding"),
  N4: [{ objective: "monitor", entity: "company", requirements: ev("expansion") }, { objective: "converse", entity: "company", shape: "answer", depends_on: ["part1"] }],
  O2: [{ objective: "source", entity: "company", requirements: ev("expansion") }, { objective: "research", entity: "company", depends_on: ["part1"] }],
  P1: [{ objective: "source", entity: "company", requirements: ev("expansion") }, { objective: "research", entity: "company", depends_on: ["part1"] }],
  P2: [{ objective: "source", entity: "company", requirements: ev("expansion") }, { objective: "converse", entity: "company", shape: "answer", depends_on: ["part1"] }],
  D3: [{ objective: "source", entity: "company", requirements: ev("expansion") }, { objective: "converse", entity: "company", shape: "answer", depends_on: ["part1"] }],
  D1: [{ objective: "source", entity: "company", requirements: ev("expansion") }],
  X1: [{ objective: "read", entity: "company", references: saved("my verified leads") }, { objective: "converse", entity: "company", shape: "answer", depends_on: ["part1"] }],
  X2: [{ objective: "read", entity: "company", references: saved("the companies we already have"), shape: "answer" }],
  X3: [{ objective: "converse", entity: "company", references: saved("our leads"), shape: "answer" }],
  D2: [{ objective: "converse", entity: "company", references: saved("our existing leads"), shape: "answer" }],
  F1: [{ objective: "research", entity: "company", references: all("those companies") }],
  F2: [{ objective: "converse", entity: "company", references: all("them"), shape: "answer" }],
  F3: [{ objective: "research", entity: "company", references: all("the companies LISA found") }],
};

Deno.test("round-2 eval expectations are reachable from an ideal reading", () => {
  const failures: string[] = [];
  for (const c of CASES.filter((x) => IDEAL[x.id])) {
    const parsed = parseRequestStrict(modelRequest(IDEAL[c.id]), c.message);
    if (!parsed.request) { failures.push(`${c.id}: ideal reading did not parse`); continue; }
    const d = decideWorkforce(parsed.request, { addressed: addressedAgent(null, c.message), panelMode: null, directives: readDirectives(c.message) });
    const f = judge(c.expect, d);
    if (f.length) failures.push(`${c.id}: ${f.join("; ")}`);
  }
  assertEquals(failures, []);
  assertEquals(Object.keys(IDEAL).length, 19, "every round-2 case has an ideal reading");
});
