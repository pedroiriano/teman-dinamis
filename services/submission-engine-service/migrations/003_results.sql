BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=3) AS pending \gset
\if :pending
-- Identitas respons global tetap berada di ledger, tidak bergantung partisi.
ALTER TABLE submission.intake_ledger ADD COLUMN response_id uuid GENERATED ALWAYS AS ((receipt->>'id')::uuid) STORED;
ALTER TABLE submission.intake_ledger ADD COLUMN result_token text;
CREATE UNIQUE INDEX intake_response_id ON submission.intake_ledger(response_id);
CREATE TABLE submission.response_grades(
 response_id uuid PRIMARY KEY REFERENCES submission.intake_ledger(response_id) ON DELETE CASCADE,
 form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
 entity_id uuid NOT NULL,unit_id uuid,version integer NOT NULL,
 revision bigint NOT NULL CHECK(revision>0),result jsonb NOT NULL,released boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE submission.grade_commands(
 response_id uuid NOT NULL REFERENCES submission.intake_ledger(response_id) ON DELETE CASCADE,
 request_id uuid NOT NULL,form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
 entity_id uuid NOT NULL,unit_id uuid,actor_id uuid NOT NULL,action text NOT NULL,
 payload_hash text NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(response_id,request_id)
);
ALTER TABLE submission.response_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.response_grades FORCE ROW LEVEL SECURITY;
ALTER TABLE submission.grade_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.grade_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY grade_scope ON submission.response_grades TO submission_runtime USING(
 entity_id=nullif(current_setting('td.entity_id',true),'')::uuid AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid);
CREATE POLICY grade_command_scope ON submission.grade_commands TO submission_runtime USING(
 entity_id=nullif(current_setting('td.entity_id',true),'')::uuid AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid);
GRANT SELECT,INSERT ON submission.response_grades,submission.grade_commands TO submission_runtime;
GRANT UPDATE(revision,result,released,updated_at) ON submission.response_grades TO submission_runtime;
ALTER TABLE submission.response_outbox DROP CONSTRAINT response_outbox_event_type_check;
ALTER TABLE submission.response_outbox ADD CHECK(event_type IN('response.accepted.v1','grade.updated.v1','grade.released.v1'));
INSERT INTO submission.schema_migrations(version) VALUES(3);
\endif
COMMIT;
