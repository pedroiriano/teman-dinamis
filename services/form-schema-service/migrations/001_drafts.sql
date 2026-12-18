\getenv form_password FORM_DB_PASSWORD
BEGIN;
SELECT pg_advisory_xact_lock(220101);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'form_owner') THEN
        CREATE ROLE form_owner NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'form_runtime') THEN
        CREATE ROLE form_runtime LOGIN;
    END IF;
END
$$;
SELECT format('ALTER ROLE form_runtime PASSWORD %L', :'form_password') \gexec
CREATE SCHEMA IF NOT EXISTS form_schema AUTHORIZATION form_owner;
SET LOCAL ROLE form_owner;
CREATE TABLE IF NOT EXISTS form_schema.schema_migrations (
    version integer PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=1) AS pending \gset
\if :pending
CREATE TABLE form_schema.drafts (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    entity_id uuid NOT NULL,
    unit_id uuid,
    created_by uuid NOT NULL,
    title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
    field_id uuid NOT NULL DEFAULT uuidv7(),
    field_type text NOT NULL DEFAULT 'text_short' CHECK (field_type = 'text_short'),
    field_label text NOT NULL CHECK (length(trim(field_label)) BETWEEN 1 AND 300),
    field_required boolean NOT NULL DEFAULT false,
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX drafts_scope_idx ON form_schema.drafts (entity_id, unit_id, id DESC);
ALTER TABLE form_schema.drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.drafts FORCE ROW LEVEL SECURITY;
-- Semua operasi draf memakai konteks transaksi yang diperoleh dari jawaban IAM.
CREATE POLICY draft_scope ON form_schema.drafts TO form_runtime USING (
    entity_id = nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
    AND (current_setting('td.manage_all',true) = 'true'
        OR created_by = nullif(current_setting('td.actor_id',true),'')::uuid)
) WITH CHECK (
    entity_id = nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
    AND (current_setting('td.manage_all',true) = 'true'
        OR created_by = nullif(current_setting('td.actor_id',true),'')::uuid)
);
GRANT USAGE ON SCHEMA form_schema TO form_runtime;
GRANT SELECT ON form_schema.schema_migrations TO form_runtime;
GRANT SELECT, INSERT ON form_schema.drafts TO form_runtime;
-- Pemilik dan lingkup baris tidak dapat dipindahkan melalui role runtime.
GRANT UPDATE (title,field_label,field_required,revision,updated_at) ON form_schema.drafts TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES (1);
\endif
COMMIT;
