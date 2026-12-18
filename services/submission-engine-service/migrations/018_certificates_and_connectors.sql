BEGIN;
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=18) AS pending \gset
\if :pending
-- R7.2: Ledger sertifikat kelulusan/penyelesaian dengan verifikasi QR minimal
-- dan pencabutan segera. Verifikasi publik memakai fungsi SECURITY DEFINER
-- yang hanya mengembalikan kolom non-PII tanpa membuka RLS tabel utama.
CREATE TABLE submission.certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_number text NOT NULL UNIQUE,
  verify_code text NOT NULL UNIQUE,
  form_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  unit_id uuid,
  response_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  recipient_label text NOT NULL,
  form_title text NOT NULL,
  score_summary text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  issued_by uuid NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid,
  revoked_at timestamptz,
  revoke_reason text NOT NULL DEFAULT '',
  UNIQUE(form_id, response_id)
);
CREATE INDEX certificates_form_idx ON submission.certificates(form_id, issued_at DESC);

-- R7.2: Katalog grant konektor terkurasi (Teman Belajar, Webhook HTTPS, Sheets)
-- dengan scope minimum, pencabutan efektif, dan ledger deduplikasi pengiriman.
CREATE TABLE submission.connector_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  unit_id uuid,
  connector_id text NOT NULL CHECK (connector_id IN ('teman_belajar', 'webhook_https', 'google_sheets')),
  scopes text[] NOT NULL,
  target_url text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid,
  revoked_at timestamptz,
  revoke_reason text NOT NULL DEFAULT ''
);
CREATE INDEX connector_grants_form_idx ON submission.connector_grants(form_id, created_at DESC);

CREATE TABLE submission.connector_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id uuid NOT NULL REFERENCES submission.connector_grants(id) ON DELETE CASCADE,
  form_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  unit_id uuid,
  delivery_key text NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  http_status integer NOT NULL DEFAULT 0,
  status text NOT NULL CHECK (status IN ('DELIVERED', 'QUEUED', 'FAILED')),
  attempts integer NOT NULL DEFAULT 1,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(grant_id, delivery_key)
);

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['certificates', 'connector_grants', 'connector_deliveries'] LOOP
    EXECUTE format('ALTER TABLE submission.%I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE submission.%I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format($p$CREATE POLICY scope ON submission.%I TO submission_runtime USING (
      entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
      AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
    ) WITH CHECK (
      entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
      AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id', true), '')::uuid
    )$p$, relation);
  END LOOP;
END $$;

-- Fungsi verifikasi publik minimal (tanpa PII, tanpa identitas tenant internal, tanpa jawaban).
CREATE OR REPLACE FUNCTION submission.verify_certificate(p_code text)
RETURNS TABLE(
  certificate_number text,
  recipient_label text,
  form_title text,
  score_summary text,
  status text,
  issued_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text
) LANGUAGE sql SECURITY DEFINER SET search_path = submission, pg_temp AS $$
  SELECT c.certificate_number, c.recipient_label, c.form_title, c.score_summary,
         c.status, c.issued_at, c.revoked_at, c.revoke_reason
  FROM submission.certificates c
  WHERE c.verify_code = p_code
  LIMIT 1;
$$;

GRANT SELECT, INSERT, UPDATE ON submission.certificates TO submission_runtime;
GRANT SELECT, INSERT, UPDATE ON submission.connector_grants TO submission_runtime;
GRANT SELECT, INSERT, UPDATE ON submission.connector_deliveries TO submission_runtime;
GRANT EXECUTE ON FUNCTION submission.verify_certificate(text) TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(18);
\endif
COMMIT;
