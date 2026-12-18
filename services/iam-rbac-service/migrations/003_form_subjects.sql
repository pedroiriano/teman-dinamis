BEGIN;
SELECT pg_advisory_xact_lock(120221);
SET LOCAL ROLE iam_owner;
SELECT NOT EXISTS (SELECT 1 FROM iam.schema_migrations WHERE version=3) AS pending \gset
\if :pending

-- Pencarian lintas akun melewati RLS self hanya pada lingkup peminta.
-- Jalur internal mengirim daftar peran dari kebijakan IAM, dengan
-- pemeriksaan kepemilikan objek tetap berada di Form Schema.
CREATE FUNCTION iam.form_subjects(
    p_entity uuid, p_unit uuid, p_roles text[], p_search text, p_ids uuid[], p_after uuid
) RETURNS TABLE (id uuid, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,iam AS $$
    SELECT a.id,a.email
    FROM iam.accounts a
    WHERE a.enabled AND a.id<>nullif(current_setting('td.actor_id',true),'')::uuid
      AND p_entity=nullif(current_setting('td.entity_id',true),'')::uuid
      AND EXISTS (
          SELECT 1 FROM iam.assignments m
          WHERE m.account_id=nullif(current_setting('td.actor_id',true),'')::uuid
            AND m.entity_id=p_entity AND (m.unit_id IS NULL OR m.unit_id=p_unit)
            AND m.role=ANY(p_roles)
      )
      AND (p_unit IS NULL OR EXISTS (SELECT 1 FROM iam.units u WHERE u.id=p_unit AND u.entity_id=p_entity))
      AND EXISTS (
          SELECT 1 FROM iam.assignments m
          WHERE m.account_id=a.id AND m.entity_id=p_entity
            AND (m.unit_id IS NULL OR m.unit_id=p_unit) AND m.role=ANY(p_roles)
      )
      AND (p_after IS NULL OR a.id>p_after)
      AND CASE WHEN p_ids IS NOT NULL THEN a.id=ANY(p_ids)
               ELSE length(p_search) BETWEEN 3 AND 100 AND strpos(a.email,lower(p_search))>0 END
    ORDER BY a.id
    LIMIT 21
$$;
REVOKE ALL ON FUNCTION iam.form_subjects(uuid,uuid,text[],text,uuid[],uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION iam.form_subjects(uuid,uuid,text[],text,uuid[],uuid) TO iam_runtime;

INSERT INTO iam.schema_migrations(version) VALUES(3);
\endif
COMMIT;
