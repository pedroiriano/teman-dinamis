BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=9) AS pending \gset
\if :pending

CREATE TABLE form_schema.collection_folders (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    actor_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    unit_id uuid,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX collection_folders_name ON form_schema.collection_folders
    (actor_id,entity_id,unit_id,lower(name)) NULLS NOT DISTINCT;
CREATE INDEX collection_folders_page ON form_schema.collection_folders (actor_id,entity_id,unit_id,id);
ALTER TABLE form_schema.collection_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.collection_folders FORCE ROW LEVEL SECURITY;
CREATE POLICY collection_folders_self ON form_schema.collection_folders TO form_runtime USING (
    actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
    AND entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
GRANT SELECT,INSERT,DELETE ON form_schema.collection_folders TO form_runtime;
GRANT UPDATE(name) ON form_schema.collection_folders TO form_runtime;

-- Lokasi dan favorit disimpan terpisah dari draf, sehingga keduanya
-- tidak dapat mengganti kepemilikan atau memberi akses ke isi.
CREATE TABLE form_schema.collection_organization (
    actor_id uuid NOT NULL,
    draft_id uuid NOT NULL REFERENCES form_schema.drafts(id) ON DELETE CASCADE,
    folder_id uuid REFERENCES form_schema.collection_folders(id) ON DELETE SET NULL,
    favorite boolean NOT NULL DEFAULT false,
    PRIMARY KEY (actor_id,draft_id)
);
CREATE INDEX collection_organization_folder ON form_schema.collection_organization(folder_id) WHERE folder_id IS NOT NULL;
ALTER TABLE form_schema.collection_organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.collection_organization FORCE ROW LEVEL SECURITY;
CREATE POLICY collection_organization_self ON form_schema.collection_organization TO form_runtime USING (
    actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id)
) WITH CHECK (
    actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id)
    AND (folder_id IS NULL OR EXISTS (SELECT 1 FROM form_schema.collection_folders f WHERE f.id=folder_id))
);
GRANT SELECT,INSERT ON form_schema.collection_organization TO form_runtime;
GRANT UPDATE(folder_id,favorite) ON form_schema.collection_organization TO form_runtime;

-- Snapshot template hanya berisi struktur pertanyaan dan metadata
-- template. Izin baca unit berlaku pada unit yang tepat, bukan induknya.
CREATE TABLE form_schema.templates (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    actor_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    unit_id uuid,
    audience text NOT NULL CHECK (audience IN ('PERSONAL','UNIT') AND (audience<>'UNIT' OR unit_id IS NOT NULL)),
    title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    description text NOT NULL CHECK (length(description)<=1000),
    purpose text NOT NULL CHECK (purpose IN ('FORM','SURVEY','REGISTRATION','ATTENDANCE','EVALUATION','QUIZ','DATA_COLLECTION','COMPLAINT')),
    fields jsonb NOT NULL CHECK (jsonb_typeof(fields)='array')
);
CREATE INDEX templates_scope_page ON form_schema.templates(entity_id,unit_id,id DESC);
ALTER TABLE form_schema.templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.templates FORCE ROW LEVEL SECURITY;
CREATE POLICY templates_scope ON form_schema.templates AS RESTRICTIVE TO form_runtime USING (
    entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
    AND nullif(current_setting('td.actor_id',true),'') IS NOT NULL
);
CREATE POLICY templates_read ON form_schema.templates FOR SELECT TO form_runtime USING (
    audience='UNIT' OR actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
);
CREATE POLICY templates_owner_write ON form_schema.templates FOR ALL TO form_runtime USING (
    actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
) WITH CHECK (
    actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
    AND (audience='PERSONAL' OR current_setting('td.can_manage_unit_templates',true)='true')
);
GRANT SELECT,INSERT,DELETE ON form_schema.templates TO form_runtime;
GRANT UPDATE(title,description) ON form_schema.templates TO form_runtime;

INSERT INTO form_schema.schema_migrations(version) VALUES(9);
\endif
COMMIT;
