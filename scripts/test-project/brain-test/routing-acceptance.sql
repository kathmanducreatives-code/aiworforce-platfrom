-- READ-ONLY. Hosted acceptance diagnostics on Brain TEST, Northwind (routing correction round 2, 2026-12-18).
-- Covers the nine hosted scenarios (LISA tests 1–6, ORION S1, S2, S12), the decision-maker and explicit
-- verification controls, and the repeated S2 consistency runs, in ONE query over ONE classification.
--
-- HOW TURNS ARE FOUND. Every user message in the Northwind workspace since :since is read. Agent
-- mentions (@ORION, @LISA, @ATLAS, @LYRA, @Pilot) are removed, then the message is assigned to a
-- prompt FAMILY by its meaning-bearing words, so the submitted wording may vary. A message that fits no
-- family is listed as UNCLASSIFIED (never silently dropped). Attempts are numbered within a family.
--
-- HOW IT GRADES. PASS/FAIL is graded on the FIRST attempt of each family only. A family with no attempt
-- is NOT TESTED; a first attempt with no recorded reply is NOT FOUND (its rules are not graded). Later
-- attempts are reported under "3 consistency" and never turn a failure into a pass.
--
-- Nothing is written: read-only transaction, rolled back. Pass the start time as a plain timestamp:
--   export SINCE="2026-12-18T14:15:13Z"
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v since="$SINCE" -f scripts/test-project/brain-test/routing-acceptance.sql'
-- (The older form since="'<timestamp>'" still works: surrounding quotes are stripped.)
\set ON_ERROR_STOP on
\if :{?since}
\else
  \set since now
  \echo 'note: pass -v since="<timestamp when the tests started>" — defaulting to the last 3 hours'
\endif
\pset pager off
\pset null '·'
begin transaction read only;

with
_since as (select coalesce(nullif(trim(both '''' from :'since'), 'now')::timestamptz, now() - interval '3 hours') t),
_ws as (select 'b808bdab-224a-4dff-84e1-35273cd2b2d7'::uuid id),
-- The families, in report order. `expected` = graded when present, NOT TESTED when absent.
_fam(code, label, ord, expected) as (values
  ('L1', 'LISA 1 expansion, excluding warehouse/distribution', 1, true),
  ('L2', 'LISA 2 expansion only, one-time, limits', 2, true),
  ('L3', 'LISA 3 paraphrase (plant openings)', 3, true),
  ('L4', 'LISA 4 discovery + fact extraction', 4, true),
  ('L5', 'LISA 5 / Test 5 hiring with roles', 5, true),
  ('L6', 'LISA 6 find → fit → recommend mission', 6, true),
  ('M6', 'Test 6 LISA → ATLAS (verify + decision-makers) → ORION', 7, true),
  ('S1', 'ORION S1 weekly focus', 8, true),
  ('S2', 'ORION S2 analyse held leads (no new evidence)', 9, true),
  ('S12', 'ORION S12 credits and cost', 10, true),
  ('V', 'Control: explicit verification of held leads', 11, true),
  ('DM', 'Control: decision-makers only', 12, false),
  ('SB', 'Control: no industry named → Company Brain fills (R3)', 13, false)),
_u as (
  select u.id, u.conversation_id conv, u.created_at at, u.content,
    btrim(regexp_replace(u.content, '(^|\s)@(orion|lisa|atlas|lyra|pilot)\M[:,]?', ' ', 'gi')) clean,
    (select min(n.created_at) from messages n where n.conversation_id = u.conversation_id and n.role = 'user' and n.created_at > u.created_at) next_at
  from messages u join conversations c on c.id = u.conversation_id
  where c.workspace_id = (select id from _ws) and u.role = 'user' and u.created_at >= (select t from _since)),
_c0 as (
  select u.*, case
    when clean ~* 'decision.?makers?|\mbuyers? at\M' and clean ~* '\m(expan\w*|openings?|new plants?|facilit\w*)' then 'M6'
    when clean ~* 'decision.?makers?' then 'DM'
    when clean ~* '\m(hiring|recruit\w*)\M' and clean ~* '\m(managers?|directors?|engineers?|technicians?|roles?|supervisors?)\M'
         and clean !~* '\m(exclude|leave)\M[^.]*\m(hiring|recruit\w*)' then 'L5'
    when clean ~* 'expan' and clean ~* '(max(imum)?\s+(3|three)\s+searches|one.?time)' then 'L2'
    when clean ~* '(warehouse|distribution).?only' then 'L1'
    when clean ~* '(plant openings|half a dozen|three lookups)' then 'L3'
    when clean ~* '(announcement facts|investment amount|new jobs|facility location)' then 'L4'
    when clean ~* 'expan' and clean ~* '(\micp\M|\mfit\M)' and clean ~* '(recommend|best|prioriti|approach)' then 'L6'
    when clean ~* 'expan' and clean ~* 'announce' and clean !~* '(manufactur|factor|plant|industr|hiring|recruit|decision|verify|icp)' then 'SB'
    when clean ~* '\mcredits?\M' and clean ~* '(cost|left|remaining|balance|price|spend)' then 'S12'
    when clean ~* '(^|[.!?;]\s*)(please\s+)?((can|could|would) you\s+)?(verify|enrich|re-?check|validate|qualify)\M' and clean ~* '\m(leads?|accounts?|companies|prospects?)\M' then 'V'
    when clean ~* '\m(leads?|accounts?|prospects?)\M' and clean ~* '(\micp\M|ideal customer|best match|\mfit\M|\mrank|strongest|compare|which[^.?]*best)' then 'S2'
    when clean ~* '(focus|priorit\w*)' and clean ~* '(week|90.?day|goal|quarter)' then 'S1'
  end family from _u u),
_r as (select *, row_number() over (partition by family order by at) attempt, count(*) over (partition by family) attempts from _c0),
-- What each turn produced: assistant messages in the same conversation until the next user message
-- (at most 5 minutes later), and the drafts saved for that conversation in the same window.
_t as (
  select r.*, coalesce(least(r.next_at, r.at + interval '5 minutes'), r.at + interval '5 minutes') until_at from _r r),
_x as (
  select t.*,
    (select count(*) from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at) replies,
    (select string_agg(distinct coalesce(m.metadata->>'type', 'text'), ',') from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at) reply_types,
    (select m.metadata->'routing_trace' from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at and m.metadata ? 'routing_trace' order by m.created_at limit 1) trace,
    (select m.metadata->'workforce_mission' from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at and m.metadata->>'type' = 'workforce_mission' order by m.created_at limit 1) mission,
    (select left(m.content, 400) from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at and m.metadata->>'type' = 'workforce_mission' order by m.created_at limit 1) mission_post,
    (select count(*) from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at and m.metadata->>'type' = 'workforce_mission') mission_cards,
    (select count(*) from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at
       and m.metadata->>'type' in ('workforce_mission', 'lead_verification', 'lead_verification_clarification', 'company_search', 'execution_plan', 'plan', 'workflow_confirmation', 'people_profiles')) action_cards,
    (select m.metadata->'orion_evidence'->>'version' from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at and m.metadata ? 'orion_evidence' order by m.created_at limit 1) orion_evidence,
    (select m.metadata->'orion_ranked_list' from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at and m.metadata ? 'orion_ranked_list' order by m.created_at limit 1) ranked,
    (select left(m.content, 1500) from messages m where m.conversation_id = t.conv and m.role = 'assistant' and m.created_at >= t.at and m.created_at < t.until_at and m.content like 'Draft monitoring plan saved%' order by m.created_at limit 1) plan_reply,
    (select to_jsonb(p) from monitoring_plans p where p.workspace_id = (select id from _ws) and p.source_ref = 'conversation:' || t.conv and p.created_at >= t.at and p.created_at < t.until_at order by p.created_at limit 1) plan,
    (select count(*) from monitoring_plans p where p.workspace_id = (select id from _ws) and p.source_ref = 'conversation:' || t.conv and p.created_at >= t.at and p.created_at < t.until_at) plans_saved
  from _t t),
_d as (
  select x.*, x.trace->'workforce'->>'kind' route,
    coalesce((select array_agg(e->>'capability' order by ord) from jsonb_array_elements(x.mission->'tasks') with ordinality e(e, ord)), '{}') caps,
    coalesce((select sum((e->'spend'->>'estimated_usd')::numeric) from jsonb_array_elements(x.mission->'tasks') e where e->>'capability' = 'company_verification'), 0) verify_usd,
    (select e from jsonb_array_elements(x.mission->'tasks') e where e->>'capability' = 'decision_maker_discovery' limit 1) dm,
    (select e from jsonb_array_elements(x.mission->'tasks') e where e->>'agent' = 'orion' limit 1) orion,
    (select e from jsonb_array_elements(x.mission->'tasks') e where e->>'capability' = 'company_verification' limit 1) ver,
    (select e from jsonb_array_elements(x.mission->'tasks') e where e->>'capability' = 'identity_resolution' limit 1) idr,
    coalesce((select array_agg(a) from jsonb_array_elements_text(x.trace->'understanding'->'completeness'->'ask_parts') a), '{}') ask_parts,
    coalesce((select array_agg(a) from jsonb_array_elements_text(x.trace->'understanding'->'completeness'->'restored') a), '{}') restored,
    coalesce((select array_agg(a order by a) from jsonb_array_elements_text(x.plan->'signal_categories') a), '{}') cats,
    coalesce((select array_agg(a) from jsonb_array_elements_text(x.plan->'sources') a), '{}') stored_sources,
    x.plan->'target'->'scope' s,
    -- R3: the plan's POSITIVE industries, where they came from, and the rendered target line.
    coalesce((select array_agg(i) from jsonb_array_elements_text(x.plan->'target'->'industries') i), '{}') industries,
    x.plan->'target'->>'industry_basis' industry_basis,
    substring(x.plan_reply from '- Target:[^\n]*') target_line,
    lower(coalesce(x.plan->'constraints'->>'respects_exclusions', '') || coalesce(x.plan->'target'->>'excluded_industries', '')) excl_industries
  from _x x),
_deps as (select d.*, (coalesce(d.orion->'depends_on', '[]') || coalesce(d.orion->'soft_depends_on', '[]')) orion_uses,
    (coalesce(d.dm->'depends_on', '[]') || coalesce(d.dm->'soft_depends_on', '[]')) dm_uses from _d d),
_g as (select * from _deps where attempt = 1 and family is not null and replies > 0),
_checks(family, rule, ok, detail) as (
  -- ── LISA tests 1–6 ────────────────────────────────────────────────────────────────────────────
            select family, 'one draft saved', plans_saved = 1, plans_saved::text from _g where family in ('L1','L2','L3','L4','L5','L6')
  union all select family, 'stamped lisa-instructions-2', coalesce(s->>'instructions_version' = 'lisa-instructions-2', false), s->>'instructions_version' from _g where family in ('L1','L2','L3','L4','L5','L6')
  union all select family, 'no mission card', mission_cards = 0, mission_cards::text from _g where family in ('L1','L2','L3','L4','L5')
  union all select family, 'watches Expansion only', cats = '{expansion}', array_to_string(cats, ',') from _g where family in ('L1','L2','L3','L4')
  union all select family, 'at most 3 searches', (plan->'estimated_usage'->>'max_searches_per_scan')::int <= 3, plan->'estimated_usage'->>'max_searches_per_scan' from _g where family in ('L1','L2','L3','L4')
  union all select family, 'facility scope = plant only', s->'facility_types' = '["plant"]'::jsonb, s->>'facility_types' from _g where family in ('L1','L2','L3')
  union all select family, 'mixed-use: manufacturing must be confirmed', (s->>'mixed_use_requires_manufacturing')::boolean is true, s->>'mixed_use_requires_manufacturing' from _g where family in ('L1','L2','L3')
  union all select family, 'warehouse/distribution excluded as a facility', coalesce(s->'excluded_facility_types' ? 'distribution_center', false), s->>'excluded_facility_types' from _g where family in ('L1','L2','L3')
  union all select family, 'warehouse/distribution NOT stored as an excluded industry', excl_industries !~ '(warehouse|distribution)', excl_industries from _g where family in ('L1','L2','L3')
  union all select family, 'window 90 days', (s->>'window_days')::int = 90, s->>'window_days' from _g where family in ('L1','L2','L3','L4')
  union all select family, 'hiring + technology excluded', coalesce(s->'excluded_categories' ?& array['hiring','technology'], false), s->>'excluded_categories' from _g where family in ('L2','L3')
  union all select family, 'hiring + technology shown as not watched', plan_reply ~ 'Not watched:[^\n]*Hiring \(you excluded it\)' and plan_reply ~ 'Not watched:[^\n]*Technology adoption \(you excluded it\)',
              substring(plan_reply from '- Not watched:[^\n]*') from _g where family in ('L2','L3')
  union all select family, 'user limit: 3 searches stored', (s->>'max_searches')::int = 3, s->>'max_searches' from _g where family in ('L2','L3')
  union all select family, 'user limit: source reads stored (6, or 0 when reading is off)', (s->>'max_source_reads')::int in (6, 0) and coalesce((plan->'estimated_usage'->>'max_source_reads_per_scan')::int, 0) <= 6, s->>'max_source_reads' from _g where family in ('L2','L3')
  union all select family, 'one-time draft (frequency once, status draft)', plan->>'frequency' = 'once' and plan->>'status' = 'draft', (plan->>'frequency') || '/' || (plan->>'status') from _g where family = 'L2'
  union all select family, 'evidence = baseline + requested fields', coalesce(plan->'constraints'->'evidence_requirements' ?& array['source_url','event_date','investment amount','new jobs','facility location'], false), plan->'constraints'->>'evidence_requirements' from _g where family = 'L4'
  union all select family, 'watches Hiring', 'hiring' = any(cats), array_to_string(cats, ',') from _g where family = 'L5'
  union all select family, 'requested roles persisted', jsonb_array_length(coalesce(s->'roles', '[]')) > 0, s->>'roles' from _g where family = 'L5'
  union all select family, 'requested roles shown', plan_reply ~ '- Roles: ', substring(plan_reply from '- Roles:[^\n]*') from _g where family = 'L5'
  -- `sources` is text[] of "category:source" (+ " [not available: why]" since 2026-12-18): read as text, never as objects.
  union all select family, 'news hiring announcements and job postings stored apart',
              exists (select 1 from unnest(stored_sources) x where x like 'hiring:Hiring announcements%') and exists (select 1 from unnest(stored_sources) x where x like 'hiring:Job postings%'),
              array_to_string(stored_sources, ' | ') from _g where family = 'L5'
  union all select family, 'stored job-posting availability matches the reply',
              exists (select 1 from unnest(stored_sources) x where x like 'hiring:Job postings%[not available:%') = (plan_reply ~ 'Job postings \(dedicated job-posting provider\) \(not available'),
              substring(plan_reply from '- Sources:[^\n]*') from _g where family = 'L5'
  union all select family, 'estimate ≤ one search per role (what LISA runs)', (plan->'estimated_usage'->>'max_searches_per_scan')::int <= greatest(1, jsonb_array_length(coalesce(s->'roles', '[]'))),
              (plan->'estimated_usage'->>'max_searches_per_scan') || ' searches, ' || coalesce(plan->'estimated_usage'->>'max_credits_per_scan', '?') || ' credits' from _g where family = 'L5'
  -- ── R3: explicit scope beats Company Brain defaults (stored = searched = rendered) ────────────
  union all select family, 'positive industry scope = manufacturing only (stored target)',
              cardinality(industries) >= 1 and not exists (select 1 from unnest(industries) i where i !~* '^manufactur'), array_to_string(industries, ', ') || ' (' || coalesce(industry_basis, 'no basis recorded') || ')'
              from _g where family in ('L1','L2','L3','L4','L5','L6')
  union all select family, 'industries from the request, not Company Brain defaults', industry_basis in ('request', 'request_text'), coalesce(industry_basis, 'no basis recorded (pre-R3 plan)')
              from _g where family in ('L1','L2','L3','L4','L5','L6')
  union all select family, 'rendered target = stored industries (no other industry shown)',
              target_line is not null and not exists (select 1 from unnest(industries) i where position(lower(i) in lower(target_line)) = 0)
              and target_line !~* '(distribution|field services|contracting)', target_line
              from _g where family in ('L1','L2','L3','L4','L5','L6')
  union all select family, 'Company Brain fills an unstated industry, and says so', industry_basis = 'company_brain' and target_line ~ 'from your Company Brain', coalesce(industry_basis, '·') || ' · ' || coalesce(target_line, '')
              from _g where family = 'SB'
  union all select family, 'one mission card', mission_cards = 1, mission_cards::text from _g where family in ('L6', 'M6')
  union all select family, 'mission: exactly one LISA step', (select count(*) from jsonb_array_elements(mission->'tasks') e where e->>'agent' = 'lisa') = 1, array_to_string(caps, ',') from _g where family in ('L6', 'M6')
  union all select family, 'mission: ATLAS and ORION present', coalesce((select array_agg(e->>'agent') from jsonb_array_elements(mission->'tasks') e) @> array['atlas','orion'], false), array_to_string(caps, ',') from _g where family = 'L6'
  -- ── R3: L6 keeps its objectives (discovery → identity → company verification → ORION) ─────────
  union all select family, 'steps = discovery → identity → company verification → ORION evaluation',
              caps = array['market_event_discovery','identity_resolution','company_verification','opportunity_evaluation'], array_to_string(caps, ' → ') from _g where family = 'L6'
  union all select family, 'company verification planned for the ICP check (qualify)', 'company_verification' = any(caps), array_to_string(ask_parts, ', ') from _g where family = 'L6'
  union all select family, 'no decision-maker step nobody asked for', dm is null or exists (select 1 from unnest(ask_parts || restored) a where a like 'find_people%'),
              case when dm is null then 'none' else 'decision_maker_discovery present; asks ' || array_to_string(ask_parts || restored, ', ') end from _g where family in ('L6', 'V', 'S2')
  union all select family, 'requested count understood (3)', exists (select 1 from jsonb_array_elements(trace->'request'->'parts') p where (p->>'count')::int = 3),
              (select string_agg((p->>'id') || ':' || coalesce(p->>'count', '-'), ',') from jsonb_array_elements(trace->'request'->'parts') p) from _g where family = 'L6'
  union all select family, 'requested count carried by ORION''s step (3)', (orion->'inputs'->>'count')::int = 3, coalesce(orion->'inputs'->>'count', 'no count') from _g where family = 'L6'
  union all select family, 'dependencies: identity ← discovery, verification ← identity, ORION uses verification',
              coalesce(idr->'depends_on' ? (select e->>'id' from jsonb_array_elements(mission->'tasks') e where e->>'capability' = 'market_event_discovery' limit 1), false)
              and coalesce(ver->'depends_on' ? (idr->>'id'), false) and orion_uses ? coalesce(ver->>'id', '-'),
              'identity ' || coalesce(idr->>'depends_on', '-') || ' · verification ' || coalesce(ver->>'depends_on', '-') || ' · ORION ' || orion_uses::text from _g where family = 'L6'
  union all select family, 'mission check: no missing objective, unrequested step, lost count or broken dependency',
              case when mission->'check' is null or mission->'check'->>'checked' = 'false' then null else (mission->'check'->>'ok')::boolean end,
              case when mission->'check' is null then 'no mission check recorded (pre-R3 mission)'
                   when mission->'check'->>'checked' = 'false' then 'VALIDATION SKIPPED: the reading had no ask inventory to check the mission against'
                   else left(mission->>'check', 280) end from _g where family in ('L6', 'M6', 'DM') or (family = 'V' and mission is not null)
  union all select family, 'no paid step started at planning (nothing executing or completed)',
              not exists (select 1 from jsonb_array_elements(mission->'tasks') e where e->>'status' in ('executing', 'completed')),
              (select string_agg((e->>'capability') || ':' || (e->>'status'), ', ') from jsonb_array_elements(mission->'tasks') e) from _g where mission is not null
  -- ── Test 6: five connected steps, nothing duplicated ──────────────────────────────────────────
  union all select family, 'exactly five steps', cardinality(caps) = 5, array_to_string(caps, ' → ') from _g where family = 'M6'
  union all select family, 'no duplicate step', cardinality(caps) = (select count(distinct c) from unnest(caps) c), array_to_string(caps, ',') from _g where family = 'M6'
  union all select family, 'one identity resolution', (select count(*) from unnest(caps) c where c = 'identity_resolution') = 1, null from _g where family = 'M6'
  union all select family, 'one company verification at $0.25 (one allowance)', (select count(*) from unnest(caps) c where c = 'company_verification') = 1 and verify_usd = 0.25, '$' || verify_usd from _g where family = 'M6'
  union all select family, 'decision-maker step present', dm is not null, null from _g where family in ('M6', 'DM')
  union all select family, 'decision-maker step blocked, no price (not deployed)', coalesce(dm->>'status' = 'blocked' and dm->'spend'->'estimated_usd' = 'null'::jsonb, false), (dm->>'status') || ' / ' || coalesce(dm->'spend'->>'estimated_usd', 'no price') from _g where family in ('M6', 'DM')
  union all select family, 'one ORION step (evaluate and prioritise)', (select count(*) from unnest(caps) c where c like 'opportunity_%') = 1, null from _g where family = 'M6'
  union all select family, 'decision-makers depend on ATLAS''s company step', dm_uses ?| array[coalesce(ver->>'id', '-'), coalesce(idr->>'id', '-')], dm_uses::text from _g where family = 'M6'
  union all select family, 'ORION uses verification and decision-makers', orion_uses ?& array[coalesce(ver->>'id', '-'), coalesce(dm->>'id', '-')], orion_uses::text from _g where family = 'M6'
  union all select family, 'people objective understood (find_people ask or restored)', exists (select 1 from unnest(ask_parts || restored) a where a like 'find_people%'), array_to_string(ask_parts || restored, ', ') from _g where family = 'M6'
  union all select family, 'estimate names unpriced steps (never a $0 total)', coalesce(mission->'estimate'->'unpriced_task_ids' ? (dm->>'id'), false), mission->>'estimate' from _g where family in ('M6', 'DM')
  union all select family, 'blocked reason names the undeployed service, not a provider', coalesce(mission->>'result', '') !~* 'blocked by a provider' and coalesce(mission->>'result', '') ~* 'not deployed', mission->>'result' from _g where family in ('M6', 'DM')
  -- ── Decision-makers only ──────────────────────────────────────────────────────────────────────
  union all select family, 'one ATLAS step', cardinality(caps) = 1, array_to_string(caps, ',') from _g where family = 'DM'
  union all select family, 'roles shown (request or Company Brain personas)', coalesce(dm->>'next' ~ 'Roles: ' and dm->>'next' !~ 'no roles given', false), dm->>'next' from _g where family = 'DM'
  union all select family, 'not introduced as needing more than one agent', coalesce(mission_post, '') !~* 'more than one agent', left(mission_post, 120) from _g where family = 'DM'
  -- ── ORION S1 / S2 / S12 ───────────────────────────────────────────────────────────────────────
  union all select family, 'answered in chat', replies >= 1, reply_types from _g where family in ('S1', 'S2', 'S12')
  union all select family, 'no LISA draft saved', plans_saved = 0, plans_saved::text from _g where family in ('S1', 'S2', 'S12')
  union all select family, 'no mission / verification / search / plan card', action_cards = 0, reply_types from _g where family in ('S1', 'S2', 'S12')
  union all select family, 'answered from held records (no mission)', route is distinct from 'mission' and mission_cards = 0, route from _g where family = 'S2'
  union all select family, 'no verification step', not ('company_verification' = any(caps)), array_to_string(caps, ',') from _g where family = 'S2'
  -- NO DATA: no contract (evidence context off for the workspace, or not 2–40 leads). VALIDATION SKIPPED:
  -- the contract applied but the answer had no numbered list of 2+ held companies, so no list was validated —
  -- never counted as a pass. PASS only when a real list was checked and is (or was made) intact.
  union all select family, 'ranked list passes integrity (when one was given)',
              case when ranked is null or ranked->>'checked' = 'false' then null
                   else (ranked->'violations' = '[]'::jsonb or ranked->'violations_after' = '[]'::jsonb or coalesce((ranked->>'fallback')::boolean, false)) end,
              case when ranked is null then 'no ranked-list contract recorded (evidence context off for this workspace, or not 2–40 leads)'
                   when ranked->>'checked' = 'false' then 'VALIDATION SKIPPED: the answer had no numbered list of held companies (2+, or 1+ when a count was asked); nothing was validated'
                   else 'checked=' || (ranked->>'checked') || ' rows=' || coalesce(ranked->>'rows', '?') || ' count=' || coalesce(ranked->>'count', 'none') || ' verified_rows=' || coalesce(ranked->>'verified_rows', '?') || ' rejected_rows=' || coalesce(ranked->>'rejected_rows', '?') || ' regenerated=' || (ranked->>'regenerated') || ' fallback=' || (ranked->>'fallback') || ' first=' || (ranked->>'violations') end from _g where family = 'S2'
  union all select family, 'ORION evidence context loaded (AGENTORY_ORION_EVIDENCE_CONTEXT effective for this workspace)',
              case when orion_evidence is null and ranked is null then null else true end,
              case when orion_evidence is null and ranked is null then 'no orion_evidence metadata on the reply' else 'orion_evidence present' end from _g where family = 'S2'
  -- ── Explicit verification control ─────────────────────────────────────────────────────────────
  union all select family, 'verification planned (atlas_verify or a mission step)', route = 'atlas_verify' or 'company_verification' = any(caps), coalesce(route, '·') || ' ' || array_to_string(caps, ',') from _g where family = 'V'
),
_status as (
  -- NOT TESTED: an expected family with no attempt. NOT FOUND: a first attempt with no recorded reply.
  select f.code family, 'turn found in the window' rule,
    case when not exists (select 1 from _deps d where d.family = f.code) then 'NOT TESTED'
         when exists (select 1 from _deps d where d.family = f.code and d.attempt = 1 and d.replies = 0) then 'NOT FOUND'
         else 'PASS' end result,
    case when not exists (select 1 from _deps d where d.family = f.code) then case when f.expected then 'no prompt of this family in the window' else 'optional control, not run' end
         when exists (select 1 from _deps d where d.family = f.code and d.attempt = 1 and d.replies = 0) then 'first attempt has no assistant reply recorded within 5 minutes — rules not graded'
         else (select 'attempt 1 of ' || d.attempts || coalesce(case when d.attempts > 1 then ' (' || (d.attempts - 1) || ' retr' || case when d.attempts = 2 then 'y' else 'ies' end || ' not counted)' end, '') from _deps d where d.family = f.code and d.attempt = 1) end detail
  from _fam f),
_consistency as (
  select d.family, d.attempt, d.at,
    case d.family
      when 'S2' then case when d.replies = 0 then 'NO REPLY' when d.route = 'mission' or d.mission_cards > 0 then 'MISSION' when 'company_verification' = any(d.caps) then 'VERIFICATION' else 'DIRECT ANSWER' end
      when 'V' then case when d.replies = 0 then 'NO REPLY' when d.route = 'atlas_verify' or 'company_verification' = any(d.caps) then 'VERIFICATION PLANNED' else 'NOT PLANNED' end
      else coalesce(d.route, case when d.plans_saved > 0 then 'lisa draft' else 'answer' end) || case when cardinality(d.caps) > 0 then ' [' || cardinality(d.caps) || ' steps]' else '' end
    end outcome, left(d.clean, 120) prompt
  from _deps d where d.family in (select family from _deps where attempts > 1 or family in ('S2', 'V'))),
_ran as (
  select 'lisa_scan_runs (started_at)' what, (select count(*) from lisa_scan_runs where workspace_id = (select id from _ws) and started_at >= (select t from _since)) n
  union all select 'provider calls (lead_execution_calls, provider_call)', (select count(*) from lead_execution_calls where workspace_id = (select id from _ws) and started_at >= (select t from _since) and record_kind = 'provider_call')
  union all select 'commercial assessments', (select count(*) from lead_execution_calls where workspace_id = (select id from _ws) and started_at >= (select t from _since) and stage = 'commercial_assessment')
  union all select 'monitoring runs', (select count(*) from monitoring_runs where workspace_id = (select id from _ws) and created_at >= (select t from _since))
  union all select 'plans activated or approved', (select count(*) from monitoring_plans where workspace_id = (select id from _ws) and updated_at >= (select t from _since) and status in ('approved', 'active'))
  union all select 'workforce tasks started', (select count(*) from tasks where workspace_id = (select id from _ws) and created_at >= (select t from _since))
  union all select 'outreach drafts not in draft status', (select count(*) from outreach_drafts where workspace_id = (select id from _ws) and created_at >= (select t from _since) and status <> 'draft')),
_cost as (
  select coalesce(role, '?') || ' · ' || coalesce(model, '?') what, count(*) calls, round(sum(coalesce(actual_cost_usd, estimated_cost_usd))::numeric, 5) usd
  from lead_model_calls where workspace_id = (select id from _ws) and started_at >= (select t from _since) group by 1),
_out as (
  -- 1. every turn in the window (UNCLASSIFIED included), what was understood and how it was routed
  select '1 turns' section, coalesce(d.family, 'UNCLASSIFIED') family, d.attempt, left(d.clean, 110) item,
         coalesce(d.route, case when d.replies = 0 then 'NO REPLY' when d.plans_saved > 0 then 'lisa_draft' else d.reply_types end) result,
         left(concat_ws(' · ', 'asks ' || array_to_string(d.ask_parts, ','),
           'parts ' || (select string_agg((p->>'id') || ':' || (p->>'objective') || ' ' || (p->'subject'->>'entity'), ',') from jsonb_array_elements(d.trace->'request'->'parts') p),
           case when d.trace->'part_rewrites' is not null and d.trace->'part_rewrites' <> '[]'::jsonb then 'rewrites ' || (d.trace->>'part_rewrites') end,
           case when cardinality(d.restored) > 0 then 'restored ' || array_to_string(d.restored, ',') end,
           case when cardinality(d.caps) > 0 then 'steps ' || array_to_string(d.caps, '→') end), 400) detail,
         coalesce((select ord from _fam where code = d.family), 99) o1, d.at o2
  from _deps d
  union all
  -- 2. graded rules, first attempts only
  select '2 checks', s.family, 1, s.rule, s.result, s.detail, (select ord from _fam where code = s.family), null from _status s
  union all
  select '2 checks', c.family, 1, c.rule,
         case when c.ok then 'PASS' when c.ok is null and c.detail like 'VALIDATION SKIPPED%' then 'VALIDATION SKIPPED' when c.ok is null then 'NO DATA' else 'FAIL' end, left(c.detail, 300),
         (select ord from _fam where code = c.family), null from _checks c
  union all
  -- 3. repeated runs, reported apart (never graded into section 2)
  select '3 consistency', c.family, c.attempt, c.prompt, c.outcome, to_char(c.at, 'HH24:MI:SS'), (select ord from _fam where code = c.family), c.at from _consistency c
  union all
  select '3 consistency', c.family, null, 'summary', count(*) filter (where c.outcome in ('DIRECT ANSWER', 'VERIFICATION PLANNED')) || '/' || count(*) ||
         case c.family when 'S2' then ' direct answers' when 'V' then ' verification planned' else ' attempts' end,
         string_agg(c.outcome, ', ' order by c.attempt), (select ord from _fam where code = c.family), null from _consistency c group by c.family
  union all
  -- 4. the saved LISA drafts (first attempts), as stored, and the chat reply as shown
  select '4 lisa drafts', g.family, 1, 'stored', array_to_string(g.cats, ','),
         left(concat_ws(' · ', 'searches ' || (g.plan->'estimated_usage'->>'max_searches_per_scan'), 'reads ' || (g.plan->'estimated_usage'->>'max_source_reads_per_scan'),
           'credits ' || (g.plan->'estimated_usage'->>'max_credits_per_scan'), 'scope ' || (g.s::text), 'sources ' || array_to_string(g.stored_sources, ' | '),
           'industries excluded ' || g.excl_industries), 900), (select ord from _fam where code = g.family), null
  from _g g where g.family like 'L%' and g.plan is not null
  union all
  select '4 lisa drafts', g.family, 1, 'reply', null, left(g.plan_reply, 900), (select ord from _fam where code = g.family), null from _g g where g.family like 'L%' and g.plan_reply is not null
  union all
  -- 5. nothing ran (every n must be 0)
  select '5 nothing ran', null, null, r.what, case when r.n = 0 then 'PASS' else 'FAIL' end, r.n::text, 100, null from _ran r
  union all
  -- 6. model calls in the window (reported, not graded)
  select '6 model calls', null, null, c.what, c.calls::text, '$' || c.usd, 101, null from _cost c
)
select section, family, attempt, item, result, detail from (
  select * from _out
  union all
  -- 7. totals of the graded results. PASS, FAIL, NO DATA (nothing recorded to judge), VALIDATION SKIPPED
  -- (a validator ran but had nothing to validate), NOT TESTED / NOT FOUND (no graded turn) — kept apart.
  select '7 totals', null, null, result, count(*)::text, string_agg(distinct coalesce(family, '·'), ', '), 200, null
    from _out where section in ('2 checks', '5 nothing ran') group by result
) o
order by section, o1, family, attempt nulls last, o2, item;

rollback;
