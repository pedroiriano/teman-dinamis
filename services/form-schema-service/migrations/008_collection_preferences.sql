BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=8) AS pending \gset
\if :pending

-- Preferensi koleksi melekat pada akun dan berlaku di semua ruang kerja.
-- ID diambil dari sesi IAM, tanpa akses tulis ke skema IAM.
CREATE TABLE form_schema.collection_preferences (
    actor_id uuid PRIMARY KEY,
    view_mode text NOT NULL CHECK (view_mode IN ('CARD','LIST','TABLE'))
);
ALTER TABLE form_schema.collection_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.collection_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY collection_preferences_self ON form_schema.collection_preferences TO form_runtime USING (
    actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
);
GRANT SELECT,INSERT ON form_schema.collection_preferences TO form_runtime;
GRANT UPDATE(view_mode) ON form_schema.collection_preferences TO form_runtime;

INSERT INTO form_schema.schema_migrations(version) VALUES(8);
\endif
COMMIT;
