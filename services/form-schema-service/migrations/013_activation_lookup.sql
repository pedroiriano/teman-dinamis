BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS(SELECT 1 FROM form_schema.schema_migrations WHERE version=13) AS pending \gset
\if :pending

-- Fungsi terbatas ini hanya membuka record outbox yang telah diotorisasi
-- pemilik. Pembacaan versi dan kunci selanjutnya tetap memakai RLS pemilik.
CREATE FUNCTION form_schema.activation_command(p_command uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,form_schema AS $$
 SELECT jsonb_build_object('id',id,'entity_id',entity_id,'unit_id',coalesce(unit_id::text,''),
    'owner_id',owner_id,'envelope',envelope,'status',status)
 FROM form_schema.commands WHERE id=p_command AND owner_authorized
$$;
REVOKE ALL ON FUNCTION form_schema.activation_command(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_schema.activation_command(uuid) TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES(13);
\endif
COMMIT;
