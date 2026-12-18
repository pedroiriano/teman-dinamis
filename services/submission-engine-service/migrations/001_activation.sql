\getenv submission_password SUBMISSION_DB_PASSWORD
BEGIN;
SELECT pg_advisory_xact_lock(410101);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='submission_owner') THEN
        CREATE ROLE submission_owner NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='submission_runtime') THEN
        CREATE ROLE submission_runtime LOGIN;
    END IF;
END $$;
SELECT format('ALTER ROLE submission_runtime PASSWORD %L', :'submission_password') \gexec
CREATE SCHEMA IF NOT EXISTS submission AUTHORIZATION submission_owner;
SET LOCAL ROLE submission_owner;
CREATE TABLE IF NOT EXISTS submission.schema_migrations(version integer PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now());
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=1) AS pending \gset
\if :pending

CREATE TABLE submission.form_gates(
    form_id uuid PRIMARY KEY,
    entity_id uuid NOT NULL,
    unit_id uuid,
    sequence bigint NOT NULL CHECK(sequence>0),
    version integer NOT NULL CHECK(version>=0),
    version_hash text NOT NULL,
    status text NOT NULL CHECK(status IN ('PUBLISHED','CLOSED','ARCHIVED')),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE submission.form_versions(
    form_id uuid NOT NULL REFERENCES submission.form_gates(form_id) ON DELETE CASCADE,
    entity_id uuid NOT NULL,
    unit_id uuid,
    version integer NOT NULL CHECK(version>0),
    version_hash text NOT NULL,
    source_revision integer NOT NULL CHECK(source_revision>0),
    projection jsonb NOT NULL,
    settings jsonb NOT NULL,
    grading jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(form_id,version)
);
CREATE TABLE submission.activation_ledger(
    command_id uuid PRIMARY KEY,
    form_id uuid NOT NULL REFERENCES submission.form_gates(form_id) ON DELETE CASCADE,
    entity_id uuid NOT NULL,
    unit_id uuid,
    sequence bigint NOT NULL,
    payload_hash text NOT NULL,
    ack jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(form_id,sequence)
);
ALTER TABLE submission.form_gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.form_gates FORCE ROW LEVEL SECURITY;
ALTER TABLE submission.form_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.form_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE submission.activation_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.activation_ledger FORCE ROW LEVEL SECURITY;
-- Runtime menggunakan konteks hasil command terautentikasi. Setiap tabel
-- memeriksa lingkup yang sama, termasuk unit kosong pada tingkat entitas.
CREATE POLICY gate_scope ON submission.form_gates TO submission_runtime USING(
    entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY version_scope ON submission.form_versions TO submission_runtime USING(
    entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY ledger_scope ON submission.activation_ledger TO submission_runtime USING(
    entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
GRANT USAGE ON SCHEMA submission TO submission_runtime;
GRANT SELECT ON submission.schema_migrations TO submission_runtime;
GRANT SELECT,INSERT ON submission.form_gates,submission.form_versions,submission.activation_ledger TO submission_runtime;
GRANT UPDATE(sequence,version,version_hash,status,updated_at) ON submission.form_gates TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(1);
\endif
COMMIT;
