BEGIN;
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=17) AS pending \gset
\if :pending
-- R6.2: Job snapshot ekspor berizin (CSV/XLSX/JSON/PDF/ATTENDANCE_PDF)
-- dengan masa kedaluwarsa, checksum SHA-256, dan isolasi tenant/unit RLS.
CREATE TABLE submission.export_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  unit_id uuid,
  actor_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  format text NOT NULL CHECK (format IN ('CSV', 'XLSX', 'JSON', 'PDF', 'ATTENDANCE_PDF')),
  unmask boolean NOT NULL DEFAULT false,
  reason text NOT NULL DEFAULT '',
  search_filter text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'READY' CHECK (status IN ('READY', 'EXPIRED', 'REVOKED')),
  row_count integer NOT NULL DEFAULT 0,
  filename text NOT NULL,
  content_type text NOT NULL,
  sha256 text NOT NULL,
  payload bytea NOT NULL,
  snapshot_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX export_jobs_form_idx ON submission.export_jobs(form_id, created_at DESC);

ALTER TABLE submission.export_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.export_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY scope ON submission.export_jobs TO submission_runtime USING (
  entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
) WITH CHECK (
  entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
);

GRANT SELECT, INSERT, UPDATE ON submission.export_jobs TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(17);
\endif
COMMIT;
