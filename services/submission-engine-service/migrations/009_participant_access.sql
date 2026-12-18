BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=9) AS pending \gset
\if :pending
CREATE TABLE submission.participant_links (
  id uuid PRIMARY KEY, form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
  entity_id uuid NOT NULL, unit_id uuid, version integer NOT NULL, actor_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN('TOKEN','PREFILL')), label text NOT NULL,
  secret_hash text UNIQUE, defaults jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  revoked_at timestamptz, response_id uuid REFERENCES submission.intake_ledger(response_id) ON DELETE CASCADE,
  FOREIGN KEY(form_id,version) REFERENCES submission.form_versions(form_id,version) ON DELETE CASCADE,
  CHECK((kind='TOKEN' AND secret_hash IS NOT NULL AND defaults IS NULL)
     OR (kind='PREFILL' AND secret_hash IS NULL AND defaults IS NOT NULL AND response_id IS NULL))
);
CREATE INDEX ON submission.participant_links(form_id,created_at DESC);
ALTER TABLE submission.participant_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.participant_links FORCE ROW LEVEL SECURITY;
CREATE POLICY participant_link_scope ON submission.participant_links TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY participant_token_routing ON submission.participant_links FOR SELECT TO submission_owner USING(kind='TOKEN');
GRANT SELECT,INSERT ON submission.participant_links TO submission_runtime;
GRANT UPDATE(revoked_at,response_id) ON submission.participant_links TO submission_runtime;
CREATE FUNCTION submission.participant_token_scope(target uuid, digest text)
RETURNS TABLE(id uuid,entity_id uuid,unit_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,submission AS $$
  SELECT l.id,l.entity_id,l.unit_id FROM submission.participant_links l
  WHERE l.form_id=target AND l.secret_hash=digest AND l.kind='TOKEN'
    AND l.revoked_at IS NULL AND l.expires_at>now()
$$;
REVOKE ALL ON FUNCTION submission.participant_token_scope(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION submission.participant_token_scope(uuid,text) TO submission_runtime;

ALTER TABLE submission.responses ADD COLUMN participant_email text,
  ADD COLUMN edit_revision integer NOT NULL DEFAULT 1 CHECK(edit_revision>0),
  ADD COLUMN edited_at timestamptz;
ALTER TABLE submission.intake_ledger ADD COLUMN edit_token text;
GRANT UPDATE(answers,edit_revision,edited_at) ON submission.responses TO submission_runtime;
CREATE TABLE submission.response_edits (
  form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
  request_id uuid NOT NULL, entity_id uuid NOT NULL, unit_id uuid,
  response_id uuid NOT NULL REFERENCES submission.intake_ledger(response_id) ON DELETE CASCADE,
  payload_hash text NOT NULL, revision integer NOT NULL, edited_at timestamptz NOT NULL,
  PRIMARY KEY(form_id,request_id)
);
ALTER TABLE submission.response_edits ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.response_edits FORCE ROW LEVEL SECURITY;
CREATE POLICY response_edit_scope ON submission.response_edits TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
GRANT SELECT,INSERT ON submission.response_edits TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(9);
\endif
COMMIT;
