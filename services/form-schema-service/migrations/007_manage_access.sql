BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=7) AS pending \gset
\if :pending

-- Pemeriksaan owner dijalankan sebagai form_owner dengan policy terbatas.
-- Memakai draft_read dari acl akan berulang kembali ke draft_access.
CREATE POLICY draft_owner_lookup ON form_schema.drafts FOR SELECT TO form_owner USING (
    created_by=nullif(current_setting('td.actor_id',true),'')::uuid
    AND entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE FUNCTION form_schema.owns_draft(p_draft uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,form_schema AS $$
    SELECT EXISTS (SELECT 1 FROM form_schema.drafts WHERE id=p_draft)
$$;
REVOKE ALL ON FUNCTION form_schema.owns_draft(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_schema.owns_draft(uuid) TO form_runtime;

CREATE POLICY acl_owner ON form_schema.draft_acl FOR ALL TO form_runtime USING (
    form_schema.owns_draft(draft_id)
) WITH CHECK (
    form_schema.owns_draft(draft_id) AND actor_id<>nullif(current_setting('td.actor_id',true),'')::uuid
);
GRANT INSERT,DELETE ON form_schema.draft_acl TO form_runtime;
GRANT UPDATE(access_role) ON form_schema.draft_acl TO form_runtime;

-- Visibilitas pemilik ke beberapa grant tidak mengubah arti akses milik aktor.
CREATE OR REPLACE FUNCTION form_schema.draft_access(p_draft uuid, p_owner uuid) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,form_schema AS $$
    SELECT CASE WHEN p_owner=nullif(current_setting('td.actor_id',true),'')::uuid
           THEN 'OWNER' ELSE (SELECT a.access_role FROM form_schema.draft_acl a
               WHERE a.draft_id=p_draft AND a.actor_id=nullif(current_setting('td.actor_id',true),'')::uuid) END
$$;

-- Penilai sendiri boleh memeriksa penugasannya dalam scope yang tepat,
-- sementara fungsi draft_access tetap hanya melihat ACL VIEW/EDIT.
CREATE TABLE form_schema.grader_assignments (
    draft_id uuid NOT NULL REFERENCES form_schema.drafts(id) ON DELETE CASCADE,
    actor_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    unit_id uuid,
    PRIMARY KEY (draft_id,actor_id)
);
ALTER TABLE form_schema.grader_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.grader_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY grade_scope ON form_schema.grader_assignments AS RESTRICTIVE TO form_runtime USING (
    entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY grade_self ON form_schema.grader_assignments FOR SELECT TO form_runtime USING (
    actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
);
CREATE POLICY grade_owner ON form_schema.grader_assignments FOR ALL TO form_runtime USING (
    form_schema.owns_draft(draft_id)
) WITH CHECK (
    form_schema.owns_draft(draft_id) AND actor_id<>nullif(current_setting('td.actor_id',true),'')::uuid
);
GRANT SELECT,INSERT,DELETE ON form_schema.grader_assignments TO form_runtime;

CREATE TABLE form_schema.access_events (
    draft_id uuid NOT NULL REFERENCES form_schema.drafts(id) ON DELETE CASCADE,
    subject_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision>0),
    actor_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    unit_id uuid,
    old_role text NOT NULL CHECK (old_role IN ('NONE','VIEW','EDIT')),
    new_role text NOT NULL CHECK (new_role IN ('NONE','VIEW','EDIT')),
    old_grader boolean NOT NULL,
    new_grader boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (draft_id,subject_id,revision),
    CHECK (old_role<>new_role OR old_grader<>new_grader)
);
ALTER TABLE form_schema.access_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.access_events FORCE ROW LEVEL SECURITY;
CREATE POLICY access_event_read ON form_schema.access_events FOR SELECT TO form_runtime USING (form_schema.owns_draft(draft_id));
CREATE POLICY access_event_append ON form_schema.access_events FOR INSERT TO form_runtime WITH CHECK (
    form_schema.owns_draft(draft_id)
    AND actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
    AND entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
GRANT SELECT,INSERT ON form_schema.access_events TO form_runtime;

INSERT INTO form_schema.schema_migrations(version) VALUES(7);
\endif
COMMIT;
