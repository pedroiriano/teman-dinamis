BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=10) AS pending \gset
\if :pending

-- Kolom opsional di akhir tabel mempertahankan kompatibilitas INSERT
-- lama. Snapshot yang sudah ada tidak perlu ditulis ulang.
ALTER TABLE form_schema.draft_revisions
    ADD COLUMN restored_from integer CHECK (restored_from > 0 AND restored_from < revision),
    ADD COLUMN saved_by uuid;

INSERT INTO form_schema.schema_migrations(version) VALUES(10);
\endif
COMMIT;
