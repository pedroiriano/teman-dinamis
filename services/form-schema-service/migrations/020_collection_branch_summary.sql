BEGIN;
SELECT pg_advisory_xact_lock(220101);
SELECT NOT EXISTS(SELECT 1 FROM form_schema.schema_migrations WHERE version=20) AS pending \gset
\if :pending
CREATE ROLE form_collection_summary_reader NOLOGIN;
SET LOCAL ROLE form_owner;
GRANT USAGE ON SCHEMA form_schema TO form_collection_summary_reader;
GRANT SELECT (id,entity_id,unit_id,created_by) ON form_schema.drafts TO form_collection_summary_reader;
GRANT SELECT (draft_id,actor_id,access_role) ON form_schema.draft_acl TO form_collection_summary_reader;
GRANT SELECT (draft_id,effective_status) ON form_schema.workflows TO form_collection_summary_reader;

-- Peran internal ini hanya memiliki kolom yang diperlukan untuk agregat.
-- RLS operasi draf biasa tetap memakai unit tepat dan aturan pemilik/ACL.
CREATE POLICY collection_summary_drafts ON form_schema.drafts FOR SELECT TO form_collection_summary_reader
    USING (entity_id=nullif(current_setting('td.entity_id',true),'')::uuid);
CREATE POLICY collection_summary_acl ON form_schema.draft_acl FOR SELECT TO form_collection_summary_reader
    USING (actor_id=nullif(current_setting('td.actor_id',true),'')::uuid);
CREATE POLICY collection_summary_workflows ON form_schema.workflows FOR SELECT TO form_collection_summary_reader
    USING (EXISTS (SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id));

CREATE FUNCTION form_schema.collection_branch_summary(target_entity uuid, allowed_units uuid[], include_entity boolean)
RETURNS TABLE(visible bigint, owned bigint, shared bigint, published bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,form_schema AS $$
    SELECT count(*), count(*) FILTER (WHERE ownership.role='OWNER'),
           count(*) FILTER (WHERE ownership.role IN ('VIEW','EDIT')),
           count(*) FILTER (WHERE w.effective_status='PUBLISHED')
    FROM form_schema.drafts d
    LEFT JOIN form_schema.draft_acl a ON a.draft_id=d.id
      AND a.actor_id=nullif(current_setting('td.actor_id',true),'')::uuid
    CROSS JOIN LATERAL (SELECT CASE WHEN d.created_by=nullif(current_setting('td.actor_id',true),'')::uuid
         THEN 'OWNER' ELSE a.access_role END AS role) ownership
    LEFT JOIN form_schema.workflows w ON w.draft_id=d.id
    WHERE d.entity_id=target_entity AND ownership.role IS NOT NULL
      AND (d.unit_id=ANY(allowed_units) OR (include_entity AND d.unit_id IS NULL))
$$;
REVOKE ALL ON FUNCTION form_schema.collection_branch_summary(uuid,uuid[],boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_schema.collection_branch_summary(uuid,uuid[],boolean) TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES (20);
RESET ROLE;
ALTER FUNCTION form_schema.collection_branch_summary(uuid,uuid[],boolean) OWNER TO form_collection_summary_reader;
\endif
COMMIT;
