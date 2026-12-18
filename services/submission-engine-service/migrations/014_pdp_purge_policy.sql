BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=14) AS pending \gset
\if :pending
-- Baris yang baru disetel pii_purged_at = now() harus tetap lolos policy SELECT
-- milik submission_owner di akhir UPDATE pada fungsi purge_expired_pdp.
ALTER POLICY responses_pdp_purge_read ON submission.responses
  USING (pii_expires_at IS NOT NULL);
INSERT INTO submission.schema_migrations(version) VALUES (14);
\endif
COMMIT;
