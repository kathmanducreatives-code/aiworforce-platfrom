// Strategic intelligence P5 — decision events, adversarially (held migration 20261224120000).
// Real Postgres + PostgREST; every claim is judged by what landed. Fictional data only.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, join, key, opts, person, review, sql, team, uuid } from "./lib/brainMemory.ts";
import { loadCompanyBrainContext, type LoaderDb } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { recordArgs } from "../../supabase/functions/_shared/lisa/persistence.ts";
import { loadFixture, replay } from "../edge-functions/_shared/lisa/lisaFixtures.ts";
import {
  learningPass, readDecisionEvents, recordDecision, recordFeedback, rejectedLearnedKeys, submitLearned, type DecisionRecordInput, type FeedbackRecordInput,
  type RpcDb, type QueryDb,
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
const say = async (ws: string, p: Person, ids: string[], over: Partial<FeedbackRecordInput> = {}) =>
  await recordFeedback(await svc() as unknown as RpcDb, {
    workspace_id: ws, actor_id: p.id, session_id: p.session, decision_event_ids: ids, reasons: [], note: null, via: "later", idempotency_key: key(), ...over,
  });
const idOf = (r: Awaited<ReturnType<typeof decide>>) => { assert(r.outcome === "ok", JSON.stringify(r)); return (r as { id: string }).id; };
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
    ...({ email: "someone@example.com", phone: "+1 555 0100 222", notes: "free text" } as any), // eslint-disable-line @typescript-eslint/no-explicit-any -- deliberately malformed input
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
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) ids.push(idOf(await decide(t.ws, i % 2 ? t.owner : t.editor)));
  const s = await svc();
  const load = async () => (await loadCompanyBrainContext(s as unknown as LoaderDb, t.ws, { skipMembershipCheck: true, now: NOW })).context!;

  // F1: five identical rejections with no reason teach NOTHING (industry or place? nothing to compare).
  const silent = learningPass(await load(), await readDecisionEvents(s as unknown as QueryDb, t.ws, NOW), { now: NOW });
  assertEquals(silent.ready, [], "a count is not a reason");
  // The team says why on three of them: wrong industry.
  assertEquals((await say(t.ws, t.editor, ids.slice(0, 3), { reasons: ["wrong_industry"] })).outcome, "ok");

  const events = await readDecisionEvents(s as unknown as QueryDb, t.ws, NOW);
  assertEquals(events.length, 5);
  assertEquals(events.filter((e) => e.reasons?.includes("wrong_industry")).length, 3);
  const pass = learningPass(await load(), events, { now: NOW, rejected_dedupe_keys: await rejectedLearnedKeys(s as unknown as QueryDb, t.ws) });
  assertEquals(pass.refused, []);
  assertEquals(pass.ready.map((x) => `${x.value.feature}:${x.value.key}:${x.value.basis}`), ["industry_family:software:stated"], "industry only: nobody said the place mattered");
  const p = pass.ready[0];
  assertEquals(p!.value.direction, "deprioritize");
  assertEquals(await load().then((c) => c.strategy!.learned.length), 0, "nothing is served before approval");

  const [sub] = await submitLearned(s as unknown as RpcDb, t.ws, [p!]);
  assertEquals(sub.outcome, "created");
  const [prop] = await sql`select * from public.company_brain_memory_proposals where id = ${sub.proposal_id!}`;
  assertEquals([prop.kind, prop.category, prop.status, prop.proposed_by_agent], ["preference", "learned_ranking", "pending", "orion"]);
  assertEquals((await review(t.ws, t.owner, sub.proposal_id!, "approve")).outcome, "ok");

  const after = await load();
  assertEquals(after.strategy!.learned.map((l) => `${l.feature}:${l.key}:${l.direction}`), ["industry_family:software:deprioritize"]);
  assertEquals(after.strategy!.learned[0].basis, "stated", "agents can say the team told us, not that we guessed");
  assertEquals(after.exclusions.industries, [], "learning never excludes");
  const again = learningPass(after, await readDecisionEvents(s as unknown as QueryDb, t.ws, NOW), { now: NOW });
  assertEquals(again.ready.filter((x) => x.value.key === "software").length, 0, "already served → not proposed again");
});

Deno.test("a person's rejection of a learned proposal is final: it is not proposed again", opts, async () => {
  const t = await team(PROFILE);
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) ids.push(idOf(await decide(t.ws, t.editor)));
  assertEquals((await say(t.ws, t.editor, ids, { reasons: ["wrong_industry", "wrong_location"] })).outcome, "ok");
  const s = await svc();
  const ctx = (await loadCompanyBrainContext(s as unknown as LoaderDb, t.ws, { skipMembershipCheck: true, now: NOW })).context!;
  const first = learningPass(ctx, await readDecisionEvents(s as unknown as QueryDb, t.ws, NOW), { now: NOW });
  const sw = first.ready.find((x) => x.value.key === "software")!;
  assert(sw && first.ready.length >= 2, "the team said both the industry AND the place were wrong");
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
  const oids: string[] = [];
  for (let i = 0; i < 5; i++) oids.push(idOf(await decide(o.ws, ed)));
  await say(o.ws, ed, oids, { reasons: ["wrong_industry"] });
  const oc = (await loadCompanyBrainContext(s as unknown as LoaderDb, o.ws, { skipMembershipCheck: true, now: NOW })).context!;
  assertEquals(learningPass(oc, await readDecisionEvents(s as unknown as QueryDb, o.ws, NOW), { now: NOW, rejected_dedupe_keys: await rejectedLearnedKeys(s as unknown as QueryDb, o.ws) }).ready.some((x) => x.dedupe_key === sw.dedupe_key), true);
});

// ───────────────────────────── W7 + W8: the exact flows company-brain-memory runs ──
import { learningRunAction, recordDecisionAction, type ServiceDb } from "../../supabase/functions/_shared/brainStrategy/decisionActions.ts";

const account = async (ws: string, a: { name: string; domain: string; industry: string; location: string; employee_count?: string }) =>
  (await sql`insert into public.accounts (workspace_id, name, domain, industry, location, employee_count)
             values (${ws}, ${a.name}, ${a.domain}, ${a.industry}, ${a.location}, ${a.employee_count ?? null}) returning id`)[0].id as string;
const act = async (ws: string, p: Person, kind: "lead" | "account" | "signal" | "recommendation", ref: string, outcome: "accepted" | "rejected" = "rejected",
  fb: { reasons?: string[]; note?: string | null } = {}) =>
  await recordDecisionAction(await svc() as unknown as ServiceDb, {
    workspace_id: ws, actor_id: p.id, session_id: p.session, subject_kind: kind, subject_ref: ref, outcome,
    reason_code: null, source_surface: "orion_card", idempotency_key: key(), ...fb,
  });

Deno.test("W7 action: features are read from the stored record of THIS workspace; anything else writes nothing", opts, async () => {
  const t = await team(PROFILE); const other = await team(PROFILE);
  const acc = await account(t.ws, { name: "Buckeye Logistics", domain: "www.buckeye.example", industry: "Logistics", location: "Columbus, OH", employee_count: "120" });
  const [lead] = await sql`insert into public.lead_candidates (workspace_id, account_id) values (${t.ws}, ${acc}) returning id`;
  const viaLead = await act(t.ws, t.editor, "lead", lead.id);
  assertEquals(viaLead.status, 200);
  assertEquals(viaLead.body.features, { industry: "Logistics", location: "Columbus, OH", employee_count: 120 });
  const viaCard = await act(t.ws, t.editor, "recommendation", "https://buckeye.example/", "accepted");
  assertEquals(viaCard.status, 200);
  const stored = await rows(t.ws);
  assertEquals(stored.map((r) => [r.subject_kind, r.subject_ref]), [["lead", lead.id], ["recommendation", "buckeye.example"]]);
  assertEquals(stored[1].features, { industry: "Logistics", location: "Columbus, OH", employee_count: 120 });
  // Another workspace's record, an unknown company, a viewer: nothing is written.
  assertEquals((await act(other.ws, other.editor, "lead", lead.id)).status, 404);
  assertEquals((await act(t.ws, t.editor, "recommendation", "nobody.example")).status, 404);
  const v = await act(t.ws, t.viewer, "account", acc);
  assertEquals([v.status, v.body.outcome], [403, "forbidden_role"]);
  assertEquals((await rows(t.ws)).length, 2); assertEquals((await rows(other.ws)).length, 0);
});

Deno.test("W7 · LISA signals: stored with no account_id, the decision reaches the company's account by the signal's stored domain (same workspace only)", opts, async () => {
  const t = await team(PROFILE); const other = await team(PROFILE);
  const acc = await account(t.ws, { name: "Buckeye Logistics", domain: "www.buckeye.example", industry: "Logistics", location: "Columbus, OH", employee_count: "120" });
  // The other tenant holds an account on the same domain: it must never be the one matched.
  await account(other.ws, { name: "Buckeye Logistics", domain: "buckeye.example", industry: "Software", location: "Austin, TX" });
  const f = loadFixture("funding");
  const one = await replay(f, { brain: null, store: { record: () => Promise.resolve({ status: "new", event_id: null }) } });
  const svcDb = await svc();
  const store = async (over: Record<string, unknown>) => {
    const args = await recordArgs({ ...one.signals[0], workspace_id: t.ws, dedupe_key: `contract:${uuid()}`, ...over } as never);
    const { error } = await svcDb.rpc("lisa_record_signal", args);
    assert(!error, JSON.stringify(error));
    const [r] = await sql`select id, account_id from public.signal_events where workspace_id = ${t.ws} and dedupe_key = ${args.p_event.dedupe_key as string}`;
    assertEquals(r.account_id, null, "LISA stores the company on the signal, never an account_id");
    return r.id as string;
  };
  const withDomain = await store({ company_name: "Buckeye Logistics", company_domain: "buckeye.example" });
  const nameOnly = await store({ company_name: "Unlisted Freight Co", company_domain: null });

  const a = await act(t.ws, t.editor, "signal", withDomain, "accepted");
  assertEquals(a.status, 200, JSON.stringify(a.body));
  assertEquals(a.body.identity, "domain_matched");
  assertEquals((a.body.features as Record<string, unknown>).industry, "Logistics", "this workspace's account, not the other tenant's");
  assertEquals((a.body.features as Record<string, unknown>).location, "Columbus, OH");
  assertEquals((a.body.features as Record<string, unknown>).trigger, "funding", "LISA's own category, not its canonical 'growth'");

  const b = await act(t.ws, t.editor, "signal", nameOnly, "rejected");
  assertEquals(b.status, 200, "a name-only signal still records the decision");
  assertEquals(b.body.identity, "name_only");
  assertEquals(b.body.features, { trigger: "funding" }, "unknown company facts are omitted, never guessed");

  const stored = await rows(t.ws);
  assertEquals(stored.length, 2, "both reviews became decisions");
  assertEquals(stored.map((r) => r.subject_kind), ["signal", "signal"]);
  assertEquals((await rows(other.ws)).length, 0);
  assert(acc);
});

Deno.test("W8 action: preview writes nothing; submit queues at most 3 per run and 5 per day; every proposal waits for a person", opts, async () => {
  const t = await team(PROFILE);
  const s = await svc();
  const ctx = async () => (await loadCompanyBrainContext(s as unknown as LoaderDb, t.ws, { skipMembershipCheck: true, now: NOW })).context!;
  // Two rejection patterns, each with three STATED reasons (industry, place, size) = 6 suggestions.
  for (let i = 0; i < 5; i++) {
    const a = await account(t.ws, { name: `Soft ${i}`, domain: `soft${i}.example`, industry: "Software Development", location: "Austin, Texas", employee_count: "40" });
    const b = await account(t.ws, { name: `Build ${i}`, domain: `build${i}.example`, industry: "Construction", location: "Denver, Colorado", employee_count: "3000" });
    const ra = await act(t.ws, t.editor, "account", a, "rejected", { reasons: ["wrong_industry", "wrong_location", "too_small"] });
    assertEquals([ra.status, (ra.body.feedback as Record<string, unknown>)?.outcome], [200, "ok"]);
    assertEquals((await act(t.ws, t.owner, "account", b, "rejected", { reasons: ["wrong_industry", "wrong_location", "too_large"] })).status, 200);
  }
  const count = async () => (await sql`select count(*)::int as n from public.company_brain_memory_proposals where workspace_id = ${t.ws}`)[0].n;

  const preview = await learningRunAction(s as unknown as ServiceDb, await ctx(), "preview", NOW);
  assertEquals(preview.decisions_considered, 10);
  assert((preview.ready ?? []).length >= 4, JSON.stringify(preview.ready));
  assertEquals(preview.would_submit!.length, 3);
  assertEquals(await count(), 0, "preview writes nothing");
  assert(!JSON.stringify(preview).includes("decision:"), "no raw evidence ids in the answer");

  const first = await learningRunAction(s as unknown as ServiceDb, await ctx(), "submit", NOW);
  assertEquals(first.submitted!.map((x) => x.outcome), ["created", "created", "created"]);
  assertEquals(await count(), 3);
  const second = await learningRunAction(s as unknown as ServiceDb, await ctx(), "submit", NOW);
  assertEquals(second.caps.per_run, 2, "5 per day minus the 3 already queued");
  assertEquals(second.already_waiting, 3, "the 3 waiting for review are not offered again");
  assertEquals(second.submitted!.map((x) => x.outcome), ["created", "created"], "so the next suggestions get the slots");
  const third = await learningRunAction(s as unknown as ServiceDb, await ctx(), "submit", NOW);
  assertEquals(third.caps.per_run, 0); assertEquals(third.submitted, []);
  assertEquals(await count(), 5, "never more than 5 a day");
  const st = await sql`select distinct status, category, kind from public.company_brain_memory_proposals where workspace_id = ${t.ws}`;
  assertEquals(st.map((r) => [r.status, r.category, r.kind]), [["pending", "learned_ranking", "preference"]]);
  assertEquals((await ctx()).strategy!.learned.length, 0, "nothing is served before a person approves");
});

// ───────────────────────────── F1: optional reasons, notes and questions (held 20261225120000) ──
import { decisionFeedbackAction } from "../../supabase/functions/_shared/brainStrategy/decisionActions.ts";
const fbRows = async (ws: string) => await sql`select * from public.brain_decision_feedback where workspace_id = ${ws} order by given_at, idempotency_key`;

Deno.test("F1 feedback: only an editor-or-better member, only on this workspace's decisions, only reasons that fit", opts, async () => {
  const t = await team(PROFILE); const other = await team(PROFILE);
  const rej = idOf(await decide(t.ws, t.editor));
  const acc = idOf(await decide(t.ws, t.editor, { outcome: "accepted" }));
  const theirs = idOf(await decide(other.ws, other.editor));
  assertEquals((await say(t.ws, t.owner, [rej], { reasons: ["too_small"] })).outcome, "ok", "any editor may explain a decision");
  assertEquals((await say(t.ws, t.viewer, [rej], { reasons: ["too_small"] })).outcome, "forbidden_role");
  assertEquals((await say(t.ws, await person(), [rej], { reasons: ["too_small"] })).outcome, "not_member");
  assertEquals((await say(t.ws, { id: t.editor.id, session: uuid() }, [rej], { reasons: ["too_small"] })).outcome, "session_invalid");
  assertEquals((await say(t.ws, t.editor, [theirs], { reasons: ["too_small"] })).outcome, "not_found", "another workspace's decision");
  assertEquals((await say(t.ws, t.editor, [rej, theirs], { reasons: ["too_small"] })).outcome, "not_found", "all or nothing");
  for (const bad of [
    { reasons: ["right_industry"] }, // cannot explain a rejection
    { reasons: ["because"] }, // not on the closed list
    { reasons: ["too_small", "not_now", "wrong_location", "wrong_buyer", "no_trigger"] }, // more than 4
    { reasons: [] }, // nothing at all
    { note: "x".repeat(281) },
    { note: "ask jane.doe@example.com" }, { note: "call +1 415 555 0100" },
    { via: "email" as never },
  ] as Array<Partial<FeedbackRecordInput>>) {
    assertEquals((await say(t.ws, t.editor, [rej], bad)).outcome, "invalid", JSON.stringify(bad));
  }
  assertEquals((await say(t.ws, t.editor, [acc], { reasons: ["too_small"] })).outcome, "invalid", "a rejection reason on an acceptance");
  assertEquals((await say(t.ws, t.editor, [acc], { reasons: ["right_size", "duplicate"] })).outcome, "ok");
  assertEquals((await rows(t.ws)).length, 2); assertEquals((await fbRows(t.ws)).length, 2); assertEquals((await fbRows(other.ws)).length, 0);
});

Deno.test("F1 feedback: append-only, replay-safe, member-readable; the latest feedback is what learning reads", opts, async () => {
  const t = await team(PROFILE); const other = await team(PROFILE);
  const id = idOf(await decide(t.ws, t.editor));
  await say(other.ws, other.editor, [idOf(await decide(other.ws, other.editor))], { reasons: ["not_now"] });
  const idem = key();
  const a = await say(t.ws, t.editor, [id], { reasons: ["too_small"], idempotency_key: idem });
  const b = await say(t.ws, t.editor, [id], { reasons: ["wrong_industry"], idempotency_key: idem });
  assert(a.outcome === "ok" && b.outcome === "ok" && !a.replayed && b.replayed && a.ids[0] === b.ids[0]);
  assertEquals((await fbRows(t.ws)).map((r) => r.reasons), [["too_small"]], "the replay wrote nothing");
  // A correction is a new row; the earlier one stays as history; learning reads the latest.
  await say(t.ws, t.editor, [id], { reasons: ["wrong_location"], note: "they only operate in Texas" });
  assertEquals((await fbRows(t.ws)).length, 2);
  const [ev] = await readDecisionEvents(await svc() as unknown as QueryDb, t.ws, NOW);
  assertEquals(ev.reasons, ["wrong_location"]);
  const asEditor = await as("authenticated", t.editor.id);
  assert((await asEditor.from("brain_decision_feedback").insert({ workspace_id: t.ws, decision_event_id: id, reasons: ["too_small"], given_by: t.editor.id, via: "later", idempotency_key: key() })).error, "no direct insert");
  assert((await asEditor.rpc("brain_decision_feedback_record", { p_workspace_id: t.ws, p_actor_id: t.editor.id, p_session_id: t.editor.session, p_payload: {}, p_idempotency_key: key() })).error);
  assertEquals((await asEditor.from("brain_decision_feedback").select("workspace_id")).data!.map((r) => r.workspace_id), [t.ws, t.ws], "RLS: only this workspace");
  assertEquals((await asEditor.from("brain_decision_feedback").update({ reasons: ["not_now"] }).eq("workspace_id", t.ws).select("id")).data?.length ?? 0, 0);
  assertEquals((await asEditor.from("brain_decision_feedback").delete().eq("workspace_id", t.ws).select("id")).data?.length ?? 0, 0);
  assertEquals((await (await as("authenticated", t.viewer.id)).from("brain_decision_feedback").select("id")).data!.length, 2, "viewers read, never write");
  // Retention follows the decision.
  await sql`update public.brain_decision_events set decided_at = now() - interval '400 days' where id = ${id}`;
  await (await svc()).rpc("brain_decision_events_prune", { p_older_than: "365 days" });
  assertEquals((await fbRows(t.ws)).length, 0, "pruning a decision removes its feedback");
});

Deno.test("F1 end to end: an ambiguous cluster becomes a question; the answer becomes stated feedback on exactly those decisions", opts, async () => {
  const t = await team(PROFILE);
  const s = await svc();
  const ctx = async () => (await loadCompanyBrainContext(s as unknown as LoaderDb, t.ws, { skipMembershipCheck: true, now: NOW })).context!;
  for (let i = 0; i < 5; i++) {
    const a = await account(t.ws, { name: `Soft ${i}`, domain: `soft${i}.example`, industry: "Software Development", location: "Austin, Texas", employee_count: "40" });
    assertEquals((await act(t.ws, t.editor, "account", a)).status, 200);
  }
  for (const [i, loc, n] of [[0, "Wichita, Kansas", "120"], [1, "Atlanta, Georgia", "300"], [2, "Portland, Oregon", "700"], [3, "Boise, Idaho", "2000"]] as const) {
    const b = await account(t.ws, { name: `Haul ${i}`, domain: `haul${i}.example`, industry: "Logistics", location: loc, employee_count: n });
    assertEquals((await act(t.ws, t.owner, "account", b, "accepted")).status, 200);
  }
  const before = await learningRunAction(s as unknown as ServiceDb, await ctx(), "preview", NOW);
  assertEquals(before.ready, [], "three features, five rejections: Agentory cannot tell which mattered");
  assertEquals(before.questions.length, 1);
  const q = before.questions[0];
  assertEquals(q.options.map((o) => `${o.feature}:${o.key}`), ["industry_family:software", "place:texas", "size_band:11-50"]);
  assert(!JSON.stringify(before).includes("decision_ids"), "decision ids stay on the server");
  assertEquals(before.evidence, { explained: 0, unexplained: 9, explanations: {}, baseline_rejection_rate: 0.556, stated_without_value: 0, feedback_available: true });

  const answer = (choices: string[], question_key = q.question_key, p: Person = t.editor) => decisionFeedbackAction(s as unknown as ServiceDb, null as never, {
    workspace_id: t.ws, actor_id: p.id, session_id: p.session, idempotency_key: key(), target: { kind: "question", question_key, choices },
  }, NOW).catch(() => ({ status: 500, body: {} }));
  const withCtx = async (choices: string[], question_key = q.question_key, p: Person = t.editor) => decisionFeedbackAction(s as unknown as ServiceDb, await ctx(), {
    workspace_id: t.ws, actor_id: p.id, session_id: p.session, idempotency_key: key(), target: { kind: "question", question_key, choices },
  }, NOW);
  assertEquals((await answer(["size_band:11-50"])).status, 500, "a question needs the Brain context");
  assertEquals((await withCtx(["place:ohio"])).status, 400, "only this question's options");
  assertEquals((await withCtx(["size_band:11-50"], "q:deprioritize:place.mars")).status, 409, "a question that no longer applies");
  assertEquals((await withCtx(["size_band:11-50"], q.question_key, t.viewer)).body.outcome, "forbidden_role");
  assertEquals(await fbRows(t.ws).then((r) => r.length), 0);

  const ok = await withCtx(["size_band:11-50"]);
  assertEquals([ok.status, ok.body.recorded_on, ok.body.reasons], [200, 5, ["wrong_size"]]);
  const fb = await fbRows(t.ws);
  assertEquals([fb.length, new Set(fb.map((r) => r.via)).size, fb[0].via], [5, 1, "question_answer"]);

  const after = await learningRunAction(s as unknown as ServiceDb, await ctx(), "preview", NOW);
  assertEquals(after.questions, []);
  assertEquals(after.ready!.map((r) => `${r.feature}:${r.key}:${r.direction}:${r.basis}`), ["size_band:11-50:deprioritize:stated"], "size only, as the team said");
  assertEquals(after.evidence.explained, 5);
});

Deno.test("F1 notes: words are stored and suggested back, never counted; a Brain correction is only offered", opts, async () => {
  const t = await team(PROFILE);
  const a = await account(t.ws, { name: "Tiny Soft", domain: "tiny.example", industry: "Software Development", location: "Austin, Texas", employee_count: "8" });
  const r = await act(t.ws, t.editor, "account", a, "rejected", { note: "Too small for us. We never sell to hospitals." });
  assertEquals(r.status, 200);
  assertEquals(r.body.suggestions, { reasons: ["too_small"], brain_corrections: [{ add_kind: "exclude_industry", value: "Hospitals", label: "Never target hospitals" }] });
  const [row] = await fbRows(t.ws);
  assertEquals([row.reasons, row.note, row.via], [[], "Too small for us. We never sell to hospitals.", "at_decision"]);
  const [ev] = await readDecisionEvents(await svc() as unknown as QueryDb, t.ws, NOW);
  assertEquals(ev.reasons, [], "an unconfirmed note is not a reason");
  const ctx = (await loadCompanyBrainContext(await svc() as unknown as LoaderDb, t.ws, { skipMembershipCheck: true, now: NOW })).context!;
  assertEquals(ctx.exclusions.industries, [], "nothing became an exclusion");
  // The person confirms the chip: now it is a stated reason.
  const later = await decisionFeedbackAction(await svc() as unknown as ServiceDb, null, {
    workspace_id: t.ws, actor_id: t.editor.id, session_id: t.editor.session, idempotency_key: key(),
    target: { kind: "decision", decision_event_id: ev.id, reasons: ["too_small"], note: null },
  }, NOW);
  assertEquals(later.status, 200);
  assertEquals((await readDecisionEvents(await svc() as unknown as QueryDb, t.ws, NOW))[0].reasons, ["too_small"]);
  // A note with contact data is refused and the decision still stands.
  const b = await account(t.ws, { name: "Other", domain: "other.example", industry: "Logistics", location: "Ohio" });
  const c = await act(t.ws, t.editor, "account", b, "rejected", { note: "email bob@example.com" });
  assertEquals([c.status, (c.body.feedback as Record<string, unknown>).outcome], [200, "invalid"]);
  assertEquals((await rows(t.ws)).length, 2); assertEquals((await fbRows(t.ws)).length, 2);
});
