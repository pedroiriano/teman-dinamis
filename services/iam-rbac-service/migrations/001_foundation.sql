\getenv iam_password IAM_DB_PASSWORD

BEGIN;

-- Kunci ini menjaga bootstrap peran dan pencatatan versi tetap atomik saat job diulang.
SELECT pg_advisory_xact_lock(120221);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'iam_owner') THEN
        CREATE ROLE iam_owner NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'iam_runtime') THEN
        CREATE ROLE iam_runtime LOGIN;
    END IF;
END
$$;

SELECT format('ALTER ROLE iam_runtime PASSWORD %L', :'iam_password') \gexec

CREATE SCHEMA IF NOT EXISTS iam AUTHORIZATION iam_owner;
SET LOCAL ROLE iam_owner;

CREATE TABLE IF NOT EXISTS iam.schema_migrations (
    version integer PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS iam.entities (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    name text NOT NULL CHECK (length(trim(name)) > 0)
);

-- Layanan saat ini hanya memerlukan pemeriksaan versi skema. Izin entitas dimulai di F1.3.
GRANT USAGE ON SCHEMA iam TO iam_runtime;
GRANT SELECT ON iam.schema_migrations TO iam_runtime;

INSERT INTO iam.schema_migrations (version) VALUES (1) ON CONFLICT DO NOTHING;
COMMIT;
