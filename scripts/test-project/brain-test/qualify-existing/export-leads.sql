-- READ-ONLY. Exports the latest ATLAS (lead_pipeline) leads for Northwind on Brain TEST as one
-- JSON document: the input of qualify.ts. No secrets, no writes.
-- Usage (from the repo root):
--   scripts/test-env/agentory-test-env run -- psql -w -qAt "$TEST_DB_URL" \
--     -f scripts/test-project/brain-test/qualify-existing/export-leads.sql > "$Q/leads.json"
\set ON_ERROR_STOP on
begin read only;
select coalesce(json_agg(row_to_json(t) order by t.created_at desc), '[]'::json)
  from (
    select lc.id lead_id, lc.account_id, lc.contact_id, lc.status, lc.created_at,
           a.name, a.domain, a.linkedin_url, a.location provider_location,
           to_jsonb(a.industry) provider_industry, a.employee_count provider_employees,
           c.title contact_title,
           lc.raw->'agentory_pipeline'->'statuses' statuses,
           (select coalesce(json_agg(json_build_object('criterion_id', ch->>'criterion_id', 'dimension', ch->>'dimension',
                                                       'result', ch->>'result', 'reason', ch->>'reason')), '[]'::json)
              from jsonb_array_elements(coalesce(lc.raw->'agentory_pipeline'->'qualification'->'checks', '[]'::jsonb)) ch) stored_checks
      from lead_candidates lc
      join accounts a on a.id = lc.account_id
      left join contacts c on c.id = lc.contact_id
     where lc.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and lc.lead_type = 'lead_pipeline'
     order by lc.created_at desc
     limit 10
  ) t;
rollback;
