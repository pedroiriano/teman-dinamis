BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=5) AS pending \gset
\if :pending
CREATE TABLE submission.attachment_assets (
  id uuid PRIMARY KEY, form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
  entity_id uuid NOT NULL, unit_id uuid, version integer NOT NULL, ticket_id uuid NOT NULL, field_id uuid NOT NULL,
  name text NOT NULL, mime text NOT NULL, body bytea NOT NULL,
  size integer GENERATED ALWAYS AS (octet_length(body)) STORED,
  expires_at timestamptz NOT NULL, response_id uuid REFERENCES submission.intake_ledger(response_id) ON DELETE CASCADE,
  CHECK (octet_length(body) BETWEEN 1 AND 26214400),
  FOREIGN KEY(form_id,version) REFERENCES submission.form_versions(form_id,version) ON DELETE CASCADE
);
ALTER TABLE submission.attachment_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.attachment_assets FORCE ROW LEVEL SECURITY;
CREATE POLICY assets_scope ON submission.attachment_assets AS RESTRICTIVE TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY assets_read ON submission.attachment_assets FOR SELECT TO submission_runtime USING(true);
CREATE POLICY assets_insert ON submission.attachment_assets FOR INSERT TO submission_runtime WITH CHECK (response_id IS NULL);
CREATE POLICY assets_bind ON submission.attachment_assets FOR UPDATE TO submission_runtime USING(response_id IS NULL) WITH CHECK(response_id IS NOT NULL);
CREATE POLICY assets_discard ON submission.attachment_assets FOR DELETE TO submission_runtime USING(response_id IS NULL);
CREATE INDEX attachment_assets_unbound ON submission.attachment_assets(form_id,ticket_id,field_id) WHERE response_id IS NULL;
CREATE INDEX attachment_assets_expiring ON submission.attachment_assets(expires_at) WHERE response_id IS NULL;
GRANT SELECT,INSERT,DELETE ON submission.attachment_assets TO submission_runtime;
GRANT UPDATE(response_id) ON submission.attachment_assets TO submission_runtime;
CREATE POLICY assets_gc_read ON submission.attachment_assets FOR SELECT TO submission_owner USING(response_id IS NULL AND expires_at<=now());
CREATE POLICY assets_gc_delete ON submission.attachment_assets FOR DELETE TO submission_owner USING(response_id IS NULL AND expires_at<=now());
CREATE FUNCTION submission.purge_expired_attachments() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,submission AS $$
  DELETE FROM submission.attachment_assets WHERE id IN (
    SELECT id FROM submission.attachment_assets WHERE response_id IS NULL AND expires_at<=now() ORDER BY expires_at LIMIT 500
  )
$$;
REVOKE ALL ON FUNCTION submission.purge_expired_attachments() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION submission.purge_expired_attachments() TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(5);
\endif
COMMIT;
