BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=8) AS pending \gset
\if :pending
CREATE TABLE submission.asset_reads (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  asset_id uuid NOT NULL REFERENCES submission.attachment_assets(id) ON DELETE CASCADE,
  form_id uuid NOT NULL REFERENCES submission.form_gates(form_id) ON DELETE CASCADE,
  entity_id uuid NOT NULL, unit_id uuid, actor_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE submission.asset_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.asset_reads FORCE ROW LEVEL SECURITY;
CREATE POLICY asset_reads_scope ON submission.asset_reads FOR INSERT TO submission_runtime WITH CHECK (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
GRANT INSERT ON submission.asset_reads TO submission_runtime;
GRANT USAGE ON SEQUENCE submission.asset_reads_id_seq TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(8);
\endif
COMMIT;
