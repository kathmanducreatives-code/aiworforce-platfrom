// Strategic intelligence P5 — decision events, adversarially (held migration 20261224120000).
// Real Postgres + PostgREST; every claim is judged by what landed. Fictional data only.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, join, key, opts, person, review, sql, team, uuid } from "./lib/brainMemory.ts";
import { loadCompanyBrainContext, type LoaderDb } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";
import {
  learningPass, readDecisionEvents, recordDecision, rejectedLearnedKeys, submitLearned, type DecisionRecordInput, type RpcDb, type QueryDb,
} from "../../supabase/functions/_shared/brainStrategy/decisionEvents.ts";

const NOW = new Date();
const PROFILE = {
  company: { name: "DockFlow", description: "Dock scheduling software for warehouses" },
  target_customer: { industries: ["Logistics", "Software"], geography: ["United States"] },
};
type Person = { id: string; session: string };
const svc = async () => await as("service_role");
const decide = async (ws: string, p: Person, over: Partial<DecisionRecordInput> = {}) =>
  await recordDecision(await svc() as unknown as RpcDb, {
    workspace_id: ws, actor_id: p.id, session_id: p.session, subject_kind: "account", subject_ref: `acct-${uuid()}`,
    outcome: "rejected", source_surface: "orion_card", features: { industry: "Software Development", location: "Austin, Texas" },
    idempotency_key: key(), ...over,
  });
const rows = async (ws: string) => await sql`select * from public.brain_decision_events where workspace_id = ${ws} order by decided_at`;

Deno.test("only an editor-or-better member with a live session can record a decision", opts, async () => {
  const t = await team(PROFILE);
  assertEquals((await decide(t.ws, t.owner)).outcome, "ok");
  assertEquals((await decide(t.ws, t.editor)).outcome, "ok");
  assertEquals((await decide(t.ws, t.viewer)).outcome, "forbidden_role", "a viewer's decisions never teach the Brain");
  assertEquals((await decide(t.ws, await person())).outcome, "not_member");
  assertEquals((await decide(t.ws, { id: t.editor.id, session: uuid() })).outcome, "session_invalid");
  assertEquals((await rows(t.ws)).length, 2);
  assertEquals((await rows(t.ws)).map((r) => r.decided_by).sort(), [t.owner.id, t.editor.id].sort());
});

Deno.test("clients cannot write directly or call the writer; members read only their own workspace", opts, async () => {
  const t = await team(PROFILE);
  const other = await team(PROFILE);
  await decide(t.ws, t.editor); await decide(other.ws, other.editor);
  const asEditor = await as("authenticated", t.editor.id);
  const ins = await asEditor.from("brain_decision_events").insert({
    workspace_id: t.ws, subject_kind: "lead", subject_ref: "x", outcome: "accepted", decided_by: t.editor.id, source_surface: "orion_card", idempotency_key: key(),
  });
  assert(ins.error, "no direct insert");
  const rpc = await asEditor.rpc("brain_decision_record", { p_workspace_id: t.ws, p_actor_id: t.editor.id, p_session_id: t.editor.session, p_payload: {}, p_idempotency_key: key() });
  assert(rpc.error, "authenticated cannot call the writer");
  const anon = await (await as("anon")).from("brain_decision_events").select("id");
  assertEquals(anon.data?.length ?? 0, 0);
  const mine = await asEditor.from("brain_decision_events").select("workspace_id");
  assertEquals(mine.data!.map((r) => r.workspace_id), [t.ws], "RLS: only this workspace");
  const del = await asEditor.from("brain_decision_events").delete().eq("workspace_id", t.ws).select("id");
  assertEquals(del.data?.length ?? 0, 0); assertEquals((await rows(t.ws)).length, 1, "no deletes");
  const upd = await asEditor.from("brain_decision_events").update({ outcome: "accepted" }).eq("workspace_id", t.ws).select("id");
  assertEquals(upd.data?.length ?? 0, 0); assertEquals((await rows(t.ws))[0].outcome, "rejected", "no updates");
});

Deno.test("a retried call replays and records once; a malformed decision records nothing", opts, async () => {
  const t = await team(PROFILE);
  const idem = key();
  const a = await decide(t.ws, t.editor, { idempotency_key: idem });
  const b = await decide(t.ws, t.editor, { idempotency_key: idem, outcome: "accepted" });
  assertEquals(a.outcome, "ok"); assertEquals(b.outcome, "ok");
  assert(a.outcome === "ok" && b.outcome === "ok" && a.id === b.id && !a.replayed && b.replayed);
  assertEquals((await rows(t.ws)).length, 1); assertEquals((await rows(t.ws))[0].outcome, "rejected", "the first outcome stands");
  for (const bad of [
    { subject_kind: "person" }, { outcome: "maybe" }, { source_surface: "email" }, { reason_code: "Not A Code!" }, { subject_ref: "" }, { idempotency_key: "short" },
  ] as Array<Partial<DecisionRecordInput>>) {
    assertEquals((await decide(t.ws, t.editor, bad)).outcome, "invalid", JSON.stringify(bad));
  }
  assertEquals((await rows(t.ws)).length, 1);
});

Deno.test("features are an allow-list: unknown keys, wrong types and unknown triggers are dropped; text is capped", opts, async () => {
  const t = await team(PROFILE);
  await decide(t.ws, t.editor, { features: {
    industry: "Logistics", location: "x".repeat(500), employee_count: 120.7, trigger: "expansion", persona: "VP Operations",
    // deno-lint-ignore no-explicit-any
    ...({ email: "someone@example.com", phone: "+1 555 0100 222", notes: "free text" } as any),
  } });
  await decide(t.ws, t.editor, { features: { employee_count: "120" as unknown as number, trigger: "gossip" as never, industry: 7 as never } });
  const [a, b] = await rows(t.ws);
  assertEquals(Object.keys(a.features).sort(), ["employee_count", "industry", "location", "persona", "trigger"]);
  assertEquals(a.features.employee_count, 120); assertEquals(a.features.location.length, 120);
  assertEquals(b.features, {});
});

Deno.test("retention: prune keeps the learning window and refuses anything shorter", opts, async () => {
  const t = await team(PROFILE);
  await decide(t.ws, t.editor);
  await sql`insert into public.brain_decision_events (workspace_id, subject_kind, subject_ref, outcome, decided_by, decided_at, source_surface, idempotency_key)
            values (${t.ws}, 'lead', 'old-1', 'rejected', ${t.editor.id}, now() - interval '400 days', 'orion_card', ${key()})`;
  const s = await svc();
  assert((await s.rpc("brain_decision_events_prune", { p_older_than: "30 days" })).error, "shorter than the window is refused");
  const ok = await s.rpc("brain_decision_events_prune", { p_older_than: "365 days" });
  assertEquals(ok.error, null); assert((ok.data as number) >= 1);
  assertEquals((await rows(t.ws)).map((r) => r.subject_ref).includes("old-1"), false);
  assertEquals((await rows(t.ws)).length, 1);
  assert((await (await as("authenticated", t.owner.id)).rpc("brain_decision_events_prune", {})).error, "members cannot prune");
});

Deno.test("end to end: decisions → learned proposal → a person approves → every agent's strategy ranks with it", opts, async () => {
  const t = await team(PROFILE);
  for (let i = 0; i < 5; i++) assertEquals((await decide(t.ws, i % 2 ? t.owner : t.editor)).outcome, "ok");
  const s = await svc();
  const load = async () => (await loadCompanyBrainContext(s as unknown as LoaderDb, t.ws, { skipMembershipCheck: true, now: NOW })).context!;

  const events = await readDecisionEvents(s as unknown as QueryDb, t.ws, NOW);
  assertEquals(events.length, 5);
  const pass = learningPass(await load(), events, { now: NOW, rejected_dedupe_keys: await rejectedLearnedKeys(s as unknown as QueryDb, t.ws) });
  assertEquals(pass.refused, []);
  const p = pass.ready.find((x) => x.value.feature === "industry_family" && x.value.key === "software");
  assert(p, JSON.stringify(pass));
  assertEquals(p!.value.direction, "deprioritize");
  assertEquals(await load().then((c) => c.strategy!.learned.length), 0, "nothing is served before approval");

  const [sub] = await submitLearned(s as unknown as RpcDb, t.ws, [p!]);
  assertEquals(sub.outcome, "created");
  const [prop] = await sql`select * from public.company_brain_memory_proposals where id = ${sub.proposal_id!}`;
  assertEquals([prop.kind, prop.category, prop.status, prop.proposed_by_agent], ["preference", "learned_ranking", "pending", "orion"]);
  assertEquals((await review(t.ws, t.owner, sub.proposal_id!, "approve")).outcome, "ok");

  const after = await load();
  assertEquals(after.strategy!.learned.map((l) => `${l.feature}:${l.key}:${l.direction}`), ["industry_family:software:deprioritize"]);
  assertEquals(after.exclusions.industries, [], "learning never excludes");
  const again = learningPass(after, await readDecisionEvents(s as unknown as QueryDb, t.ws, NOW), { now: NOW });
  assertEquals(again.ready.filter((x) => x.value.key === "software").length, 0, "already served → not proposed again");
});

Deno.test("a person's rejection of a learned proposal is final: it is not proposed again", opts, async () => {
  const t = await team(PROFILE);
  for (let i = 0; i < 5; i++) await decide(t.ws, t.editor);
  const s = await svc();
  const ctx = (await loadCompanyBrainContext(s as unknown as LoaderDb, t.ws, { skipMembershipCheck: true, now: NOW })).context!;
  const first = learningPass(ctx, await readDecisionEvents(s as unknown as QueryDb, t.ws, NOW), { now: NOW });
  const sw = first.ready.find((x) => x.value.key === "software")!;
  assert(sw && first.ready.length >= 2, "these decisions teach the industry AND the place");
  const subs = await submitLearned(s as unknown as RpcDb, t.ws, first.ready);
  const sub = subs.find((x) => x.dedupe_key === sw.dedupe_key)!;
  assertEquals((await review(t.ws, t.editor, sub.proposal_id!, "reject", { note: "we still sell to software" })).outcome, "ok");
  const keys = await rejectedLearnedKeys(s as unknown as QueryDb, t.ws);
  assertEquals([...keys], [sw.dedupe_key], "only the one the person rejected");
  const second = learningPass(ctx, await readDecisionEvents(s as unknown as QueryDb, t.ws, NOW), { now: NOW, rejected_dedupe_keys: keys });
  assertEquals(second.ready.some((x) => x.dedupe_key === sw.dedupe_key), false);
  assertEquals(second.ready.length, first.ready.length - 1, "the other pattern is still offered (and still awaits review)");
  assertEquals((await submitLearned(s as unknown as RpcDb, t.ws, [sw]))[0].outcome, "previously_rejected", "and the database agrees");
  const others = await submitLearned(s as unknown as RpcDb, t.ws, second.ready);
  assert(others.every((o) => o.outcome === "duplicate_pending"), "a pending proposal is not queued twice");
  // A second workspace's identical pattern is unaffected by this one's rejection.
  const o = await team(PROFILE); const ed = await person(); await join(o.ws, ed, "editor");
  for (let i = 0; i < 5; i++) await decide(o.ws, ed);
  const oc = (await loadCompanyBrainContext(s as unknown as LoaderDb, o.ws, { skipMembershipCheck: true, now: NOW })).context!;
  assertEquals(learningPass(oc, await readDecisionEvents(s as unknown as QueryDb, o.ws, NOW), { now: NOW, rejected_dedupe_keys: await rejectedLearnedKeys(s as unknown as QueryDb, o.ws) }).ready.some((x) => x.dedupe_key === sw.dedupe_key), true);
});
