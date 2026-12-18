BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=5) AS pending \gset
\if :pending

-- created_by adalah pemilik yang sudah tersimpan dan tidak bisa diubah runtime.
-- ACL baru kosong. Tidak ada pemberian akses otomatis kepada peran administratif.
CREATE TABLE form_schema.draft_acl (
    draft_id uuid NOT NULL REFERENCES form_schema.drafts(id) ON DELETE CASCADE,
    actor_id uuid NOT NULL,
    access_role text NOT NULL CHECK (access_role IN ('VIEW','EDIT')),
    PRIMARY KEY (draft_id, actor_id)
);
ALTER TABLE form_schema.draft_acl ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.draft_acl FORCE ROW LEVEL SECURITY;
CREATE POLICY acl_self ON form_schema.draft_acl FOR SELECT TO form_runtime USING (
    actor_id = nullif(current_setting('td.actor_id', true), '')::uuid
);
GRANT SELECT ON form_schema.draft_acl TO form_runtime;

CREATE FUNCTION form_schema.draft_access(p_draft uuid, p_owner uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, form_schema AS $$
    SELECT CASE WHEN p_owner = nullif(current_setting('td.actor_id', true), '')::uuid
           THEN 'OWNER' ELSE (SELECT a.access_role FROM form_schema.draft_acl a WHERE a.draft_id = p_draft) END
$$;
REVOKE ALL ON FUNCTION form_schema.draft_access(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_schema.draft_access(uuid, uuid) TO form_runtime;

-- Scope harus tepat untuk baca maupun tulis. Rollback binary lama juga
-- melewati policy ini sehingga td.manage_all tidak bisa menjadi bypass.
DROP POLICY draft_scope ON form_schema.drafts;
CREATE POLICY draft_scope ON form_schema.drafts AS RESTRICTIVE TO form_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
    AND nullif(current_setting('td.actor_id', true), '') IS NOT NULL
);
CREATE POLICY draft_read ON form_schema.drafts FOR SELECT TO form_runtime USING (
    form_schema.draft_access(id, created_by) IS NOT NULL
);
CREATE POLICY draft_create ON form_schema.drafts FOR INSERT TO form_runtime WITH CHECK (
    created_by = nullif(current_setting('td.actor_id', true), '')::uuid
);
CREATE POLICY draft_edit ON form_schema.drafts FOR UPDATE TO form_runtime USING (
    form_schema.draft_access(id, created_by) IN ('OWNER','EDIT')
);

-- Revisi dan versi mengikuti izin baca draf. Hanya editor/pemilik yang dapat
-- menulis snapshot revisi aktif, dan hanya pemilik yang dapat membuat versi.
ALTER POLICY revisions_scope ON form_schema.draft_revisions WITH CHECK (
    EXISTS (SELECT 1 FROM form_schema.drafts d
            WHERE d.id = draft_id AND d.revision = draft_revisions.revision
            AND form_schema.draft_access(d.id, d.created_by) IN ('OWNER','EDIT'))
);
ALTER POLICY versions_scope ON form_schema.versions WITH CHECK (
    EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id = draft_id
            AND d.created_by = nullif(current_setting('td.actor_id', true), '')::uuid)
);

ALTER POLICY commands_scope ON form_schema.commands USING (
    EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id = draft_id
            AND d.created_by = nullif(current_setting('td.actor_id', true), '')::uuid)
);
ALTER POLICY events_scope ON form_schema.workflow_events USING (
    EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id = draft_id
            AND d.created_by = nullif(current_setting('td.actor_id', true), '')::uuid)
);

DROP POLICY workflows_scope ON form_schema.workflows;
CREATE POLICY workflows_read ON form_schema.workflows FOR SELECT TO form_runtime USING (
    EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id = draft_id)
);
CREATE POLICY workflows_insert ON form_schema.workflows FOR INSERT TO form_runtime WITH CHECK (
    EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id = draft_id
            AND d.created_by = nullif(current_setting('td.actor_id', true), '')::uuid)
);
CREATE POLICY workflows_edit ON form_schema.workflows FOR UPDATE TO form_runtime USING (
    EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id = draft_id
            AND form_schema.draft_access(d.id, d.created_by) IN ('OWNER','EDIT'))
);

-- Simpan draf bersama harus bisa membatalkan review pada revisi lama.
-- Editor hanya boleh menghasilkan reset yang persis sama dengan operasi simpan.
CREATE FUNCTION form_schema.guard_editor_workflow() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, form_schema AS $$
BEGIN
    IF current_user <> 'form_runtime' OR EXISTS (
        SELECT 1 FROM form_schema.drafts d WHERE d.id = OLD.draft_id
        AND d.created_by = nullif(current_setting('td.actor_id', true), '')::uuid
    ) THEN
        RETURN NEW;
    END IF;
    IF to_jsonb(NEW) = to_jsonb(OLD) || jsonb_build_object(
        'review_state', 'DRAFT', 'review_revision', NULL, 'approved_revision', NULL,
        'approved_by', NULL, 'approved_at', NULL, 'reason', '',
        'revision', OLD.revision + 1, 'updated_at', now()
    ) THEN
        RETURN NEW;
    END IF;
    RAISE insufficient_privilege USING MESSAGE = 'Hanya pemilik yang dapat mengubah publikasi';
END
$$;
CREATE TRIGGER guard_editor_workflow BEFORE UPDATE ON form_schema.workflows
FOR EACH ROW EXECUTE FUNCTION form_schema.guard_editor_workflow();
REVOKE ALL ON FUNCTION form_schema.guard_editor_workflow() FROM PUBLIC;

INSERT INTO form_schema.schema_migrations(version) VALUES(5);
\endif
COMMIT;
