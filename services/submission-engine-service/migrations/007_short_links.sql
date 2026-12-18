BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=7) AS pending \gset
\if :pending
-- Nama lama tetap dicadangkan untuk formulir asal, termasuk setelah form
-- dihapus, agar tautan yang pernah dibagikan tidak membuka formulir lain.
CREATE TABLE submission.short_link_names (
  slug text PRIMARY KEY CHECK (length(slug) BETWEEN 3 AND 48 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  form_id uuid NOT NULL, entity_id uuid NOT NULL, unit_id uuid,
  UNIQUE(form_id,slug)
);
CREATE TABLE submission.short_links (
  form_id uuid PRIMARY KEY REFERENCES submission.form_gates ON DELETE CASCADE,
  entity_id uuid NOT NULL, unit_id uuid, slug text, revision integer NOT NULL CHECK(revision>0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(form_id,slug) REFERENCES submission.short_link_names(form_id,slug)
);
ALTER TABLE submission.short_link_names ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.short_link_names FORCE ROW LEVEL SECURITY;
ALTER TABLE submission.short_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.short_links FORCE ROW LEVEL SECURITY;
CREATE POLICY name_scope ON submission.short_link_names TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY link_scope ON submission.short_links TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY link_resolver ON submission.short_links FOR SELECT TO submission_owner USING(true);
CREATE UNIQUE INDEX short_links_active_slug ON submission.short_links(slug) WHERE slug IS NOT NULL;
GRANT SELECT,INSERT ON submission.short_link_names, submission.short_links TO submission_runtime;
GRANT UPDATE(slug,revision,updated_at) ON submission.short_links TO submission_runtime;

-- Pemanggil anonim hanya mendapatkan ID yang sudah boleh dibuka lewat /f/.
CREATE FUNCTION submission.resolve_short_link(requested text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,submission AS $$
  SELECT l.form_id FROM submission.short_links l
  JOIN submission.form_gates g ON g.form_id=l.form_id
  JOIN submission.form_versions v ON v.form_id=g.form_id AND v.version=g.version
  WHERE l.slug=requested AND g.status='PUBLISHED' AND v.settings->>'access_mode'='PUBLIC'
$$;
REVOKE ALL ON FUNCTION submission.resolve_short_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION submission.resolve_short_link(text) TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(7);
\endif
COMMIT;
