BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=4) AS pending \gset
\if :pending
-- Simpan penanda minimal agar retry dan aktivasi lama tidak menghidupkan formulir.
CREATE TABLE submission.form_deletions (
  form_id uuid PRIMARY KEY, entity_id uuid NOT NULL, unit_id uuid, actor_id uuid NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE submission.form_deletions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.form_deletions FORCE ROW LEVEL SECURITY;
CREATE POLICY deletion_scope ON submission.form_deletions TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
GRANT SELECT,INSERT ON submission.form_deletions TO submission_runtime;
CREATE POLICY gate_delete_empty ON submission.form_gates FOR DELETE TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
  AND accepted_count=0
  AND NOT EXISTS(SELECT 1 FROM submission.intake_ledger l WHERE l.form_id=form_gates.form_id)
  AND NOT EXISTS(SELECT 1 FROM submission.responses r WHERE r.form_id=form_gates.form_id)
);
GRANT DELETE ON submission.form_gates TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(4);
\endif
COMMIT;
