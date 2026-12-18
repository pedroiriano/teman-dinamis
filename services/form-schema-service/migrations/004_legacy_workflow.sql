BEGIN;
SELECT pg_advisory_xact_lock(220101);
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=4) AS pending \gset
\if :pending
SET LOCAL ROLE form_owner;
-- Runtime F2.2 yang membuat draf saat rollback tidak mengenal workflows.
-- Deferred menjaga kompatibilitas dengan INSERT eksplisit aplikasi F2.3.
CREATE FUNCTION form_schema.initialize_workflow() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,form_schema AS $$
BEGIN
 INSERT INTO form_schema.workflows(draft_id) VALUES(NEW.id) ON CONFLICT(draft_id) DO NOTHING;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER draft_workflow AFTER INSERT ON form_schema.drafts
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION form_schema.initialize_workflow();
REVOKE ALL ON FUNCTION form_schema.initialize_workflow() FROM PUBLIC;
-- Identitas workflow tidak memerlukan hak mutasi oleh runtime.
REVOKE UPDATE ON form_schema.workflows FROM form_runtime;
GRANT UPDATE(revision,review_required,review_state,review_revision,approved_revision,
 approved_by,approved_at,reason,settings,desired_status,effective_status,desired_version,
 effective_version,sequence,acked_sequence,updated_at) ON form_schema.workflows TO form_runtime;
RESET ROLE;
-- FORCE RLS juga berlaku bagi form_owner. Hanya migrator administratif boleh
-- membaca seluruh baris untuk backfill ini; policy runtime tidak dilonggarkan.
-- Isi hanya representasi kosong legacy, tanpa mengganti ID/revisi/data bisnis.
UPDATE form_schema.drafts SET fields=jsonb_build_array(jsonb_build_object(
 'id',field_id,'type',field_type,'label',field_label,'required',field_required,'config','{}'::jsonb))
 WHERE fields='[]'::jsonb;
INSERT INTO form_schema.workflows(draft_id)
 SELECT id FROM form_schema.drafts ON CONFLICT(draft_id) DO NOTHING;
INSERT INTO form_schema.draft_revisions
 SELECT id,revision,title,fields,metadata,compiled_schema,updated_at FROM form_schema.drafts d
 WHERE NOT EXISTS(SELECT 1 FROM form_schema.draft_revisions h WHERE h.draft_id=d.id AND h.revision=d.revision)
 ON CONFLICT(draft_id,revision) DO NOTHING;
SET LOCAL ROLE form_owner;
INSERT INTO form_schema.schema_migrations(version) VALUES(4);
\endif
COMMIT;
