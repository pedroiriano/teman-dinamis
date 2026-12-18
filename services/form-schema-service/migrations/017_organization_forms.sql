BEGIN;
SELECT pg_advisory_xact_lock(220101);
SELECT NOT EXISTS(SELECT 1 FROM form_schema.schema_migrations WHERE version=17) AS pending \gset
\if :pending
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='form_oversight_reader') THEN
        CREATE ROLE form_oversight_reader NOLOGIN;
    END IF;
END $$;
SET LOCAL ROLE form_owner;
GRANT USAGE ON SCHEMA form_schema TO form_oversight_reader;
GRANT SELECT (id,entity_id,unit_id,title,updated_at) ON form_schema.drafts TO form_oversight_reader;
GRANT SELECT (draft_id,effective_status) ON form_schema.workflows TO form_oversight_reader;

-- The reporting role is reachable only through the projection below. Existing
-- runtime policies for fields, revisions, publish and responses still apply.
CREATE POLICY oversight_draft_metadata ON form_schema.drafts FOR SELECT TO form_oversight_reader
    USING (entity_id = nullif(current_setting('td.entity_id',true),'')::uuid);
CREATE POLICY oversight_workflow_status ON form_schema.workflows FOR SELECT TO form_oversight_reader
    USING (EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id));

CREATE FUNCTION form_schema.list_organization_forms(
    target_entity uuid, allowed_units text[], include_entity boolean, search_title text,
    filter_status text, as_of timestamptz, after_update timestamptz, after_id uuid
) RETURNS TABLE(id uuid, unit_id uuid, title text, status text, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,form_schema AS $$
    SELECT d.id,d.unit_id,d.title,coalesce(w.effective_status,'DRAFT'),d.updated_at
    FROM form_schema.drafts d
    LEFT JOIN form_schema.workflows w ON w.draft_id=d.id
    WHERE d.entity_id=target_entity
      AND (d.unit_id=ANY(allowed_units::uuid[]) OR (include_entity AND d.unit_id IS NULL))
      AND (search_title='' OR strpos(lower(d.title),lower(search_title))>0)
      AND (filter_status='' OR coalesce(w.effective_status,'DRAFT')=filter_status)
      AND d.updated_at<=as_of
      AND (after_update IS NULL OR (d.updated_at,d.id)<(after_update,after_id))
    ORDER BY d.updated_at DESC,d.id DESC LIMIT 21
$$;
REVOKE ALL ON FUNCTION form_schema.list_organization_forms(uuid,text[],boolean,text,text,timestamptz,timestamptz,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_schema.list_organization_forms(uuid,text[],boolean,text,text,timestamptz,timestamptz,uuid) TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES (17);
RESET ROLE;
ALTER FUNCTION form_schema.list_organization_forms(uuid,text[],boolean,text,text,timestamptz,timestamptz,uuid) OWNER TO form_oversight_reader;
\endif
COMMIT;
