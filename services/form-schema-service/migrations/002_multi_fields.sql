BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=2) AS pending \gset
\if :pending
ALTER TABLE form_schema.drafts ADD COLUMN fields jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE form_schema.drafts ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE form_schema.drafts ADD COLUMN compiled_schema jsonb NOT NULL DEFAULT '{}'::jsonb;
-- Legacy field_id dipertahankan. Klien lama tetap menerima proyeksi field pertama.
UPDATE form_schema.drafts SET fields=jsonb_build_array(jsonb_build_object(
    'id',field_id,'type',field_type,'label',field_label,'required',field_required,'config','{}'::jsonb));
CREATE TABLE form_schema.draft_revisions (
    draft_id uuid NOT NULL REFERENCES form_schema.drafts(id) ON DELETE CASCADE,
    revision integer NOT NULL,
    title text NOT NULL,
    fields jsonb NOT NULL,
    metadata jsonb NOT NULL,
    compiled_schema jsonb NOT NULL,
    saved_at timestamptz NOT NULL,
    PRIMARY KEY (draft_id,revision)
);
INSERT INTO form_schema.draft_revisions
SELECT id,revision,title,fields,metadata,compiled_schema,updated_at FROM form_schema.drafts;
ALTER TABLE form_schema.draft_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.draft_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY revisions_scope ON form_schema.draft_revisions TO form_runtime USING (
    EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id)
) WITH CHECK (
    EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id AND d.revision=draft_revisions.revision)
);
GRANT SELECT,INSERT ON form_schema.draft_revisions TO form_runtime;
GRANT UPDATE (fields,metadata,compiled_schema) ON form_schema.drafts TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES(2);
\endif
COMMIT;
