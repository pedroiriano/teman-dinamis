BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=12) AS pending \gset
\if :pending

-- Simpan kunci terpisah dari fields/metadata/compiled_schema yang dapat
-- dibaca kolaborator. Revisi append-only mengacu snapshot draf yang sama.
CREATE TABLE form_schema.quiz_revisions (
    draft_id uuid NOT NULL,
    revision integer NOT NULL,
    config jsonb NOT NULL,
    saved_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (draft_id,revision),
    FOREIGN KEY (draft_id,revision) REFERENCES form_schema.draft_revisions(draft_id,revision) ON DELETE CASCADE
);
ALTER TABLE form_schema.quiz_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.quiz_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY quiz_owner ON form_schema.quiz_revisions TO form_runtime USING (
    EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id
      AND d.created_by=nullif(current_setting('td.actor_id',true),'')::uuid)
) WITH CHECK (
    saved_by=nullif(current_setting('td.actor_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id
      AND d.revision=quiz_revisions.revision
      AND d.created_by=nullif(current_setting('td.actor_id',true),'')::uuid)
);
GRANT SELECT,INSERT ON form_schema.quiz_revisions TO form_runtime;

INSERT INTO form_schema.schema_migrations(version) VALUES(12);
\endif
COMMIT;
