\getenv service_password ANALYTICS_DB_PASSWORD
BEGIN;
SELECT pg_advisory_xact_lock(450101);
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='analytics_owner') THEN
    CREATE ROLE analytics_owner NOLOGIN;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='analytics_runtime') THEN
    CREATE ROLE analytics_runtime LOGIN;
  END IF;
END $$;
SELECT format('ALTER ROLE analytics_runtime PASSWORD %L', :'service_password') \gexec
CREATE SCHEMA IF NOT EXISTS analytics AUTHORIZATION analytics_owner;
SET LOCAL ROLE analytics_owner;
CREATE TABLE IF NOT EXISTS analytics.schema_migrations(version int PRIMARY KEY);
SELECT NOT EXISTS(SELECT 1 FROM analytics.schema_migrations WHERE version=1) AS pending \gset
\if :pending
-- Proyeksi analitik non-PII: dilarang menyimpan jawaban responden, plaintext PII,
-- tanda tangan visual, maupun kunci kuis. Idempoten per event_id terhadap replay.
CREATE TABLE analytics.processed_events(
  event_id uuid PRIMARY KEY,
  event_type text NOT NULL,
  entity_id uuid NOT NULL,
  unit_id uuid,
  form_id uuid NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE analytics.form_daily_aggregates(
  entity_id uuid NOT NULL,
  unit_id uuid,
  unit_scope_key text NOT NULL,
  form_id uuid NOT NULL,
  day date NOT NULL,
  total_responses bigint NOT NULL DEFAULT 0,
  edited_responses bigint NOT NULL DEFAULT 0,
  dlp_flagged_count bigint NOT NULL DEFAULT 0,
  pii_purged_count bigint NOT NULL DEFAULT 0,
  quiz_graded_count bigint NOT NULL DEFAULT 0,
  quiz_released_count bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(entity_id, unit_scope_key, form_id, day)
);
CREATE INDEX analytics_daily_entity_day_idx ON analytics.form_daily_aggregates(entity_id, day DESC);

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['processed_events','form_daily_aggregates'] LOOP
    EXECUTE format('ALTER TABLE analytics.%I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE analytics.%I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format($p$CREATE POLICY scope_rw ON analytics.%I TO analytics_runtime USING (
      entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
      AND (
        coalesce(current_setting('td.unit_id', true), '') = ''
        OR unit_id = nullif(current_setting('td.unit_id', true), '')::uuid
      )
    ) WITH CHECK (
      entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
      AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
    )$p$, relation);
  END LOOP;
END $$;

GRANT USAGE ON SCHEMA analytics TO analytics_runtime;
GRANT SELECT ON analytics.schema_migrations TO analytics_runtime;
GRANT SELECT, INSERT ON analytics.processed_events TO analytics_runtime;
GRANT SELECT, INSERT, UPDATE ON analytics.form_daily_aggregates TO analytics_runtime;
INSERT INTO analytics.schema_migrations(version) VALUES(1);
\endif
COMMIT;
