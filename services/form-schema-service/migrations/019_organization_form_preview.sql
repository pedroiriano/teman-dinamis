BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS(SELECT 1 FROM form_schema.schema_migrations WHERE version=19) AS pending \gset
\if :pending

GRANT SELECT (fields) ON form_schema.drafts TO form_oversight_reader;

-- IAM supplies the permitted branch. This read-only projection keeps the RLS
-- entity guard and exposes question text and choice labels, never full field data.
CREATE FUNCTION form_schema.preview_organization_form(
    target_entity uuid, allowed_units uuid[], include_entity boolean, target_form uuid
) RETURNS TABLE(id uuid, title text, questions jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,form_schema AS $$
    SELECT d.id, d.title, coalesce((
        SELECT jsonb_agg(jsonb_build_object(
            'label', field->>'label',
            'description', coalesce(field->>'description',''),
            'type', field->>'type',
            'required', coalesce(field->'required','false'::jsonb),
            'options', coalesce((
                SELECT jsonb_agg(option->>'label' ORDER BY option_position)
                FROM jsonb_array_elements(
                    CASE WHEN jsonb_typeof(field->'options')='array' THEN field->'options' ELSE '[]'::jsonb END
                ) WITH ORDINALITY AS o(option, option_position)
            ), '[]'::jsonb)
        ) ORDER BY field_position)
        FROM jsonb_array_elements(d.fields) WITH ORDINALITY AS f(field, field_position)
    ), '[]'::jsonb)
    FROM form_schema.drafts d
    WHERE d.id=target_form AND d.entity_id=target_entity
      AND (d.unit_id=ANY(allowed_units) OR (include_entity AND d.unit_id IS NULL))
$$;

REVOKE ALL ON FUNCTION form_schema.preview_organization_form(uuid,uuid[],boolean,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_schema.preview_organization_form(uuid,uuid[],boolean,uuid) TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES (19);
RESET ROLE;
ALTER FUNCTION form_schema.preview_organization_form(uuid,uuid[],boolean,uuid) OWNER TO form_oversight_reader;
\endif
COMMIT;
