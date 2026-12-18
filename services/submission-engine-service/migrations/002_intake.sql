BEGIN;
SET LOCAL TIME ZONE 'UTC';
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=2) AS pending \gset
\if :pending
ALTER TABLE submission.form_gates ADD COLUMN accepted_count bigint NOT NULL DEFAULT 0 CHECK(accepted_count>=0);
GRANT UPDATE(accepted_count) ON submission.form_gates TO submission_runtime;

-- Ledger global sengaja tidak dipartisi: request yang melintasi bulan tidak
-- boleh memperoleh identitas baru hanya karena partisi respons berganti.
CREATE TABLE submission.intake_ledger(
 form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
 request_id uuid NOT NULL, entity_id uuid NOT NULL, unit_id uuid,
 ticket_hash text NOT NULL, payload_hash text NOT NULL,
 receipt jsonb NOT NULL, retry_until timestamptz NOT NULL,
 PRIMARY KEY(form_id,request_id)
);
CREATE TABLE submission.responses(
 received_at timestamptz NOT NULL, id uuid NOT NULL,
 form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
 entity_id uuid NOT NULL, unit_id uuid, version integer NOT NULL,
 version_hash text NOT NULL, answers jsonb NOT NULL,
 PRIMARY KEY(received_at,id),
 FOREIGN KEY(form_id,version) REFERENCES submission.form_versions(form_id,version)
) PARTITION BY RANGE(received_at);
-- Partisi dibuat oleh migrator, bukan runtime. DEFAULT menjaga penerimaan
-- tetap aman jika operator belum menyiapkan bulan berikutnya.
SELECT format('CREATE TABLE submission.responses_%s PARTITION OF submission.responses FOR VALUES FROM (%L) TO (%L)',
 to_char(period,'YYYYMM'),period,period+interval '1 month')
 FROM generate_series(date_trunc('month',now())-interval '1 month',date_trunc('month',now())+interval '1 month',interval '1 month') period \gexec
CREATE TABLE submission.responses_default PARTITION OF submission.responses DEFAULT;
CREATE INDEX ON submission.responses(form_id,received_at);
CREATE TABLE submission.response_outbox(
 id uuid PRIMARY KEY, form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
 entity_id uuid NOT NULL, unit_id uuid, event_type text NOT NULL CHECK(event_type='response.accepted.v1'),
 payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE submission.intake_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.intake_ledger FORCE ROW LEVEL SECURITY;
ALTER TABLE submission.responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.responses FORCE ROW LEVEL SECURITY;
ALTER TABLE submission.response_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.response_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY intake_scope ON submission.intake_ledger TO submission_runtime USING(
 entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
 AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid);
CREATE POLICY response_scope ON submission.responses TO submission_runtime USING(
 entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
 AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid);
CREATE POLICY event_scope ON submission.response_outbox TO submission_runtime USING(
 entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
 AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid);
GRANT SELECT,INSERT ON submission.intake_ledger,submission.responses,submission.response_outbox TO submission_runtime;
-- Bootstrap publik hanya mengembalikan lingkup untuk mode PUBLIC. Tidak ada
-- fungsi SECURITY DEFINER yang mengekspor snapshot privat atau kunci kuis.
CREATE POLICY routing_gate ON submission.form_gates FOR SELECT TO submission_owner USING(true);
CREATE POLICY routing_version ON submission.form_versions FOR SELECT TO submission_owner USING(true);
CREATE FUNCTION submission.public_scope(target uuid) RETURNS TABLE(entity_id uuid,unit_id uuid)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,submission AS $$
 SELECT g.entity_id,g.unit_id FROM submission.form_gates g
 JOIN submission.form_versions v ON v.form_id=g.form_id AND v.version=g.version
 WHERE g.form_id=target AND v.settings->>'access_mode'='PUBLIC'
 $$;
REVOKE ALL ON FUNCTION submission.public_scope(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION submission.public_scope(uuid) TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(2);
\endif
COMMIT;
