BEGIN;
SELECT pg_advisory_xact_lock(220101);
SELECT NOT EXISTS(SELECT 1 FROM form_schema.schema_migrations WHERE version=18) AS pending \gset
\if :pending
SET LOCAL ROLE form_owner;

-- Use PostgreSQL's own Unicode tables so libc and ICU database defaults cannot
-- change collection matches. Collapse only the dot on Latin i, preserving accents.
CREATE FUNCTION form_schema.collection_search_key(value text)
RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN normalize(
    pg_catalog.replace(
        pg_catalog.lower(normalize(value, NFC) COLLATE pg_catalog.pg_c_utf8) COLLATE pg_catalog."C",
        U&'i\0307', 'i'
    ),
    NFC
);

REVOKE ALL ON FUNCTION form_schema.collection_search_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_schema.collection_search_key(text) TO form_runtime;

INSERT INTO form_schema.schema_migrations(version) VALUES (18);
\endif
COMMIT;
