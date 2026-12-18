BEGIN;
SELECT pg_advisory_xact_lock(120221);
SET LOCAL ROLE iam_owner;
SELECT NOT EXISTS (SELECT 1 FROM iam.schema_migrations WHERE version = 2) AS pending \gset
\if :pending
ALTER TABLE iam.entities ADD COLUMN category text CHECK (
    category IN ('PERSONAL', 'COMPANY', 'GOVERNMENT', 'WORK_UNIT', 'ORGANIZATION')
);

CREATE TABLE iam.accounts (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    email text NOT NULL UNIQUE CHECK (email = lower(trim(email))),
    password_salt bytea NOT NULL CHECK (octet_length(password_salt) = 16),
    password_hash bytea NOT NULL CHECK (octet_length(password_hash) = 32),
    totp_encrypted bytea NOT NULL,
    last_totp_step bigint NOT NULL DEFAULT -1,
    enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE iam.sessions (
    token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    account_id uuid NOT NULL REFERENCES iam.accounts(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_account_idx ON iam.sessions (account_id, expires_at);

CREATE TABLE iam.units (
    entity_id uuid NOT NULL REFERENCES iam.entities(id),
    id uuid NOT NULL DEFAULT uuidv7(),
    name text NOT NULL CHECK (length(trim(name)) > 0),
    PRIMARY KEY (entity_id, id)
);

CREATE TABLE iam.assignments (
    account_id uuid NOT NULL REFERENCES iam.accounts(id) ON DELETE CASCADE,
    entity_id uuid NOT NULL REFERENCES iam.entities(id),
    unit_id uuid,
    role text NOT NULL CHECK (role IN (
        'ROLE_SUPER_ADMIN', 'ROLE_ENTITY_OWNER', 'ROLE_UNIT_MANAGER',
        'ROLE_FORM_CREATOR', 'ROLE_DATA_ANALYST', 'ROLE_VERIFIER', 'ROLE_RESPONDENT'
    )),
    CHECK (role <> 'ROLE_UNIT_MANAGER' OR unit_id IS NOT NULL),
    CHECK (role NOT IN ('ROLE_SUPER_ADMIN', 'ROLE_ENTITY_OWNER') OR unit_id IS NULL),
    UNIQUE NULLS NOT DISTINCT (account_id, entity_id, unit_id, role),
    FOREIGN KEY (entity_id, unit_id) REFERENCES iam.units(entity_id, id)
);

-- Konteks kosong setelah transaksi pool berakhir harus menghasilkan nol baris.
ALTER TABLE iam.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE iam.entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE iam.units ENABLE ROW LEVEL SECURITY;

CREATE POLICY assignments_actor ON iam.assignments FOR SELECT TO iam_runtime USING (
    account_id = nullif(current_setting('td.actor_id', true), '')::uuid
    AND (nullif(current_setting('td.entity_id', true), '') IS NULL
        OR entity_id = nullif(current_setting('td.entity_id', true), '')::uuid)
);
CREATE POLICY entities_member ON iam.entities FOR SELECT TO iam_runtime USING (
    EXISTS (SELECT 1 FROM iam.assignments a WHERE a.entity_id = entities.id)
);
CREATE POLICY units_member ON iam.units FOR SELECT TO iam_runtime USING (
    EXISTS (SELECT 1 FROM iam.assignments a WHERE a.entity_id = units.entity_id
        AND (a.unit_id IS NULL OR a.unit_id = units.id))
);

GRANT SELECT ON iam.accounts, iam.sessions, iam.assignments, iam.entities, iam.units TO iam_runtime;
GRANT UPDATE (last_totp_step) ON iam.accounts TO iam_runtime;
GRANT INSERT, DELETE ON iam.sessions TO iam_runtime;
INSERT INTO iam.schema_migrations (version) VALUES (2);
\endif
COMMIT;
