// Hosted acceptance at 8b49289d: signal-review decisions and the review writer's auth call, pinned at the source.
// (The auth-listener deadlock and the tool-availability probe are fixed and tested in d632f982.)
import { assert } from "https://deno.land/std@0.224.0/assert/mod.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const code = (src: string) => src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");

Deno.test("auth lock · a review write reads the local session, not a getUser() network call inside the lock", () => {
  const src = code(read("src/lib/signalReviews.ts"));
  const at = src.indexOf("async function currentUserId");
  const fn = src.slice(at, src.indexOf("\n}\n", at) + 2);
  assert(fn.includes("auth.getSession()") && !fn.includes("auth.getUser()"), fn);
});

Deno.test("learning · Save / Ignore record a decision and a refusal is logged with its reason; Mark reviewed stays neutral", () => {
  const src = code(read("src/hooks/useSignalReviews.ts"));
  assert(src.includes('subjectKind: "signal"') && src.includes("signal decision not recorded"), "refusals are visible");
  const model = code(read("src/lib/companyBrain/decisionEvents.ts"));
  assert(/s === 'ignored' \? 'rejected' : s === 'saved' \|\| s === 'actioned' \? 'accepted' : null/.test(model), "reviewed is not a verdict");
});
