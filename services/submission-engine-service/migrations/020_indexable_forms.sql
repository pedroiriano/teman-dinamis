BEGIN;
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=20) AS pending \gset
\if :pending
-- Only effective, currently open PUBLIC IDs can cross the tenant boundary.
-- Never return the stored projection, settings, or participant records.
CREATE FUNCTION submission.indexable_forms() RETURNS TABLE(form_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,submission AS $$
  SELECT g.form_id FROM submission.form_gates g
  JOIN submission.form_versions v ON v.form_id=g.form_id AND v.version=g.version
  WHERE g.status='PUBLISHED' AND v.settings->>'access_mode'='PUBLIC'
    AND v.settings->'indexable'='true'::jsonb
    AND (v.settings->>'starts_at' IS NULL OR (v.settings->>'starts_at')::timestamptz <= now())
    AND (v.settings->>'ends_at' IS NULL OR (v.settings->>'ends_at')::timestamptz > now())
    AND (v.settings->>'quota' IS NULL OR g.accepted_count < (v.settings->>'quota')::bigint)
  ORDER BY g.form_id LIMIT 50000
$$;
REVOKE ALL ON FUNCTION submission.indexable_forms() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION submission.indexable_forms() TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES (20);
\endif
COMMIT;
