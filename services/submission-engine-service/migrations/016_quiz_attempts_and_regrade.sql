BEGIN;
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=16) AS pending \gset
\if :pending
-- R5.1: Riwayat regrade berversi yang tidak menimpa jejak nilai awal.
CREATE TABLE submission.grade_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  response_id uuid NOT NULL,
  form_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  unit_id uuid,
  version integer NOT NULL,
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  previous_revision bigint NOT NULL,
  new_revision bigint NOT NULL,
  reason text NOT NULL,
  previous_result jsonb NOT NULL,
  new_result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX grade_history_form_version_idx ON submission.grade_history(form_id, version, created_at DESC);
CREATE UNIQUE INDEX grade_history_req_resp_uidx ON submission.grade_history(form_id, request_id, response_id);

-- R5.2: Ledger percobaan ujian otoritatif di server (paket soal acak beku,
-- timer berdasarkan jam server, batas percobaan, dan pengikatan respons).
CREATE TABLE submission.quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  unit_id uuid,
  version integer NOT NULL,
  participant_key text NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number >= 1),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUBMITTED', 'EXPIRED')),
  question_order jsonb NOT NULL,
  option_orders jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  deadline_at timestamptz,
  submitted_at timestamptz,
  response_id uuid,
  UNIQUE(form_id, version, participant_key, attempt_number)
);
CREATE INDEX quiz_attempts_lookup_idx ON submission.quiz_attempts(form_id, version, participant_key, attempt_number DESC);
CREATE INDEX quiz_attempts_response_idx ON submission.quiz_attempts(response_id) WHERE response_id IS NOT NULL;

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['grade_history', 'quiz_attempts'] LOOP
    EXECUTE format('ALTER TABLE submission.%I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE submission.%I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format($p$CREATE POLICY scope ON submission.%I TO submission_runtime USING (
      entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
      AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
    ) WITH CHECK (
      entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
      AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
    )$p$, relation);
  END LOOP;
END $$;

GRANT SELECT, INSERT ON submission.grade_history TO submission_runtime;
GRANT SELECT, INSERT, UPDATE ON submission.quiz_attempts TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(16);
\endif
COMMIT;
