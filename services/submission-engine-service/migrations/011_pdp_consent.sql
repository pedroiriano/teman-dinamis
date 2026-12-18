BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=11) AS pending \gset
\if :pending
-- Migrasi aditif Fase P1.3: menyimpan bukti persetujuan eksplisit Privacy Notice UU PDP
-- beserta hash versi pemberitahuan saat responden mengirim jawaban.
ALTER TABLE submission.responses
  ADD COLUMN pdp_consent_accepted boolean NOT NULL DEFAULT false,
  ADD COLUMN pdp_notice_hash text,
  ADD COLUMN pdp_consented_at timestamptz;

INSERT INTO submission.schema_migrations(version) VALUES (11);
\endif
COMMIT;
