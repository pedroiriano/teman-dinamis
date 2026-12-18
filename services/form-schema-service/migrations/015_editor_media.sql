BEGIN;
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS(SELECT 1 FROM form_schema.schema_migrations WHERE version=15) AS pending \gset
\if :pending
-- Satu ikatan objek per baris. Versi dan revisi menggunakan aset immutable
-- milik draf yang sama. Salinan berizin mendapat ikatan yang independen.
CREATE TABLE form_schema.editor_media (
  asset_id uuid NOT NULL DEFAULT gen_random_uuid(),
  draft_id uuid REFERENCES form_schema.drafts ON DELETE CASCADE,
  template_id uuid REFERENCES form_schema.templates ON DELETE CASCADE,
  mime text NOT NULL CHECK(mime IN ('image/png','image/jpeg')),
  body bytea NOT NULL CHECK(octet_length(body) BETWEEN 1 AND 2097152),
  expires_at timestamptz,
  CHECK(num_nonnulls(draft_id,template_id)=1),
  UNIQUE(draft_id,asset_id),
  UNIQUE(template_id,asset_id)
);
ALTER TABLE form_schema.editor_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.editor_media FORCE ROW LEVEL SECURITY;
CREATE POLICY editor_media_read ON form_schema.editor_media FOR SELECT TO form_runtime USING (
  EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id)
  OR EXISTS(SELECT 1 FROM form_schema.templates t WHERE t.id=template_id)
);
CREATE POLICY editor_media_insert ON form_schema.editor_media FOR INSERT TO form_runtime WITH CHECK (
  EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id AND form_schema.draft_access(d.id,d.created_by) IN ('OWNER','EDIT'))
  OR EXISTS(SELECT 1 FROM form_schema.templates t WHERE t.id=template_id AND t.actor_id=nullif(current_setting('td.actor_id',true),'')::uuid)
);
CREATE POLICY editor_media_pin ON form_schema.editor_media FOR UPDATE TO form_runtime USING (
  EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id AND form_schema.draft_access(d.id,d.created_by) IN ('OWNER','EDIT'))
) WITH CHECK(expires_at IS NULL);
CREATE POLICY editor_media_expired ON form_schema.editor_media FOR DELETE TO form_runtime USING (
  expires_at<=now() AND EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id AND form_schema.draft_access(d.id,d.created_by) IN ('OWNER','EDIT'))
);
GRANT SELECT,INSERT,DELETE ON form_schema.editor_media TO form_runtime;
GRANT UPDATE(expires_at) ON form_schema.editor_media TO form_runtime;
-- Dipakai sesudah Submission memeriksa gerbang dan referensi snapshot efektif.
CREATE POLICY editor_media_public_read ON form_schema.editor_media FOR SELECT TO form_owner USING(draft_id IS NOT NULL AND expires_at IS NULL);
CREATE FUNCTION form_schema.read_published_editor_media(form uuid, asset uuid)
RETURNS TABLE(mime text,body bytea) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,form_schema AS $$
  SELECT m.mime,m.body FROM form_schema.editor_media m WHERE m.draft_id=form AND m.asset_id=asset
$$;
REVOKE ALL ON FUNCTION form_schema.read_published_editor_media(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_schema.read_published_editor_media(uuid,uuid) TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES(15);
\endif
COMMIT;
