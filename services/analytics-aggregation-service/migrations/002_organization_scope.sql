BEGIN;
SELECT pg_advisory_xact_lock(820101);
SET LOCAL ROLE analytics_owner;
SELECT NOT EXISTS (SELECT 1 FROM analytics.schema_migrations WHERE version=2) AS pending \gset
\if :pending
-- Summary sets the ceiling of visible units from IAM for every query in its
-- transaction. Ingest keeps its original exact unit write and read scope.
CREATE POLICY summary_units ON analytics.form_daily_aggregates AS RESTRICTIVE FOR SELECT TO analytics_runtime USING (
  nullif(current_setting('td.analytics_summary',true),'') IS NULL
  OR (unit_id IS NULL AND current_setting('td.analytics_include_entity',true)='true')
  OR unit_id = ANY(string_to_array(current_setting('td.analytics_units',true), ',')::uuid[])
);
INSERT INTO analytics.schema_migrations(version) VALUES (2);
\endif
COMMIT;
