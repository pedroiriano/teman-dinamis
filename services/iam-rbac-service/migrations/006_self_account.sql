BEGIN;
SELECT pg_advisory_xact_lock(120221);
SET LOCAL ROLE iam_owner;
SELECT NOT EXISTS(SELECT 1 FROM iam.schema_migrations WHERE version=6) AS pending \gset
\if :pending
-- Account settings do not belong to an entity. Audit only actor, action and time.
CREATE TABLE iam.self_account_events (
    account_id uuid NOT NULL REFERENCES iam.accounts(id) ON DELETE CASCADE,
    action text NOT NULL CHECK (action IN ('PROFILE_UPDATE', 'PASSWORD_CHANGE')),
    occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX self_account_events_account ON iam.self_account_events(account_id, occurred_at);
ALTER TABLE iam.self_account_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE iam.self_account_events FORCE ROW LEVEL SECURITY;
CREATE POLICY self_account_events_write ON iam.self_account_events FOR INSERT TO iam_runtime
    WITH CHECK (account_id=nullif(current_setting('td.actor_id', true), '')::uuid);
GRANT INSERT ON iam.self_account_events TO iam_runtime;
INSERT INTO iam.schema_migrations(version) VALUES (6);
\endif
COMMIT;
