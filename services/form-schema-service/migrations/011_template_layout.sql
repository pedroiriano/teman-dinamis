BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=11) AS pending \gset
\if :pending

-- Template lama mempertahankan representasi fields. Kolom opsional
-- menyimpan bagian dan referensi yang sudah dipetakan pada template baru.
ALTER TABLE form_schema.templates ADD COLUMN layout jsonb;

INSERT INTO form_schema.schema_migrations(version) VALUES(11);
\endif
COMMIT;
