BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=6) AS pending \gset
\if :pending
DROP POLICY gate_delete_empty ON submission.form_gates;
-- gate_scope memberi izin scope. Aturan kosong harus digabungkan dengan AND.
CREATE POLICY gate_delete_empty ON submission.form_gates AS RESTRICTIVE FOR DELETE TO submission_runtime USING (
  accepted_count=0
  AND NOT EXISTS(SELECT 1 FROM submission.intake_ledger l WHERE l.form_id=form_gates.form_id)
  AND NOT EXISTS(SELECT 1 FROM submission.responses r WHERE r.form_id=form_gates.form_id)
);
INSERT INTO submission.schema_migrations(version) VALUES(6);
\endif
COMMIT;
