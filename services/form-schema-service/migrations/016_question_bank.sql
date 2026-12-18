BEGIN;
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS(SELECT 1 FROM form_schema.schema_migrations WHERE version=16) AS pending \gset
\if :pending
-- Bank soal berizin R5.2: menyimpan definisi pertanyaan beserta tag, tingkat kesulitan,
-- dan aturan kuis opsional dalam lingkup entitas/unit. Impor ke draf selalu membuat UUID baru.
CREATE TABLE form_schema.question_bank (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid NOT NULL,
  unit_id uuid,
  created_by uuid NOT NULL,
  visibility text NOT NULL DEFAULT 'PRIVATE' CHECK (visibility IN ('PRIVATE', 'UNIT')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  field jsonb NOT NULL,
  quiz_rule jsonb,
  tags text[] NOT NULL DEFAULT '{}',
  difficulty text NOT NULL DEFAULT '' CHECK (difficulty IN ('', 'EASY', 'MEDIUM', 'HARD')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX question_bank_scope_idx ON form_schema.question_bank(entity_id, unit_id, updated_at DESC);
CREATE INDEX question_bank_tags_idx ON form_schema.question_bank USING gin(tags);

ALTER TABLE form_schema.question_bank ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.question_bank FORCE ROW LEVEL SECURITY;

CREATE POLICY question_bank_read ON form_schema.question_bank FOR SELECT TO form_runtime USING (
  entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
  AND (
    created_by = nullif(current_setting('td.actor_id', true), '')::uuid
    OR visibility = 'UNIT'
  )
);
CREATE POLICY question_bank_insert ON form_schema.question_bank FOR INSERT TO form_runtime WITH CHECK (
  entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
  AND created_by = nullif(current_setting('td.actor_id', true), '')::uuid
);
CREATE POLICY question_bank_delete ON form_schema.question_bank FOR DELETE TO form_runtime USING (
  entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
  AND created_by = nullif(current_setting('td.actor_id', true), '')::uuid
);

GRANT SELECT, INSERT, DELETE ON form_schema.question_bank TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES(16);
\endif
COMMIT;
