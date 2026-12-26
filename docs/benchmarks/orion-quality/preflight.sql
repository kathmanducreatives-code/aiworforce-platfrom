-- ORION live acceptance · READ-ONLY preflight for one workspace (default: Northwind on Brain TEST).
-- Writes nothing, calls no model or provider. Run it before asking ORION anything, and again after.
--   psql "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f docs/benchmarks/orion-quality/preflight.sql
-- Optional: -v ws=<workspace uuid> -v ceiling=0.25
\if :{?ws} \else \set ws b808bdab-224a-4dff-84e1-35273cd2b2d7 \endif
\if :{?ceiling} \else \set ceiling 0.25 \endif
begin read only;

\echo == 1. When does budget open? (rolling 30 days; assumes no new model calls)
with calls as (
  select started_at, coalesce(actual_cost_usd, estimated_cost_usd, 0) usd from public.lead_model_calls
   where workspace_id = :'ws' and started_at > now() - interval '30 days'
), checks as (select now() as at union select max(started_at) + interval '30 days 1 second' from calls group by (started_at at time zone 'utc')::date)
select to_char(k.at at time zone 'utc', 'YYYY-MM-DD HH24:MI') as utc,
       round(coalesce(sum(c.usd), 0)::numeric, 5) as meter_usd,
       round((:ceiling - coalesce(sum(c.usd), 0))::numeric, 5) as room_usd
  from checks k left join calls c on c.started_at > k.at - interval '30 days'
 group by k.at order by k.at;

\echo == 2. The last ORION replies: what ranked, what was corrected, and what the learning order would move
select to_char(m.created_at at time zone 'utc', 'YYYY-MM-DD HH24:MI') as utc,
       jsonb_array_length(coalesce(m.metadata->'orion_recommendations'->'cards', '[]')) as cards,
       m.metadata->'orion_ranked_list'->>'regenerated' as regenerated, m.metadata->'orion_ranked_list'->>'fallback' as fallback,
       m.metadata->'orion_goal_order'->>'applied' as applied, m.metadata->'orion_goal_order'->>'ties' as ties,
       m.metadata->'orion_goal_order'->>'moved' as moved, m.metadata->'orion_goal_order'->'rows' as order_rows
  from public.messages m join public.conversations c on c.id = m.conversation_id
 where c.workspace_id = :'ws' and m.role = 'assistant' and (m.metadata ? 'orion_ranked_list' or m.metadata ? 'orion_goal_order')
 order by m.created_at desc limit 12;

\echo == 3. Saved companies and what can separate them. ORION ties companies whose five answers are equal.
\echo ==    (tier: 0 verified, 1 not verified or pending, 2 out. ORION also moves Company Brain exclusions to 2 and an out-of-date verification to 1.)
\echo ==    (outreach_score is the discovery order: title, phone, industry words. ORION does not rank by it. team_decision: "rejected" takes the company out.)
with latest as (
  select distinct on (a.id) a.id, a.name, a.domain, a.industry, a.location, a.employee_count, l.fit_score as outreach_score, l.status, l.signal_id is not null as signal_on_lead,
         l.raw->'agentory_pipeline'->'company_verification'->>'verdict' as verdict,
         l.raw->'agentory_pipeline'->'company_verification'->>'verified_at' as verified_at
    from public.lead_candidates l join public.accounts a on a.id = l.account_id and a.workspace_id = l.workspace_id
   where l.workspace_id = :'ws' order by a.id, l.created_at desc
), decided as (
  select t.*, (select e.outcome from public.brain_decision_events e where e.workspace_id = :'ws' and (
           (e.subject_kind = 'recommendation' and e.subject_ref = t.domain) or (e.subject_kind = 'account' and e.subject_ref = t.id::text)
           or (e.subject_kind = 'lead' and e.subject_ref in (select l2.id::text from public.lead_candidates l2 where l2.account_id = t.id and l2.workspace_id = :'ws')))
         order by e.decided_at desc limit 1) as team_decision from latest t
)
select case when team_decision = 'rejected' or status in ('disqualified','dismissed','archived') or verdict = 'rejected' then 2 when verdict = 'qualified' then 0 else 1 end as tier,
       name, domain, industry, location, employee_count, status, verdict, verified_at, signal_on_lead, team_decision, outreach_score
  from decided order by tier, name;

\echo == 4. What the team has already decided
select to_char(decided_at at time zone 'utc', 'YYYY-MM-DD HH24:MI') as utc, subject_kind, subject_ref, outcome, features
  from public.brain_decision_events where workspace_id = :'ws' order by decided_at;

\echo == 5. Learned rankings: waiting for review, and approved
select 'waiting' as state, fact_key, value from public.company_brain_memory_proposals
 where workspace_id = :'ws' and category = 'learned_ranking' and status = 'pending'
union all
select lifecycle_status, fact_key, value from public.company_brain_memory
 where workspace_id = :'ws' and category = 'learned_ranking';

rollback;
