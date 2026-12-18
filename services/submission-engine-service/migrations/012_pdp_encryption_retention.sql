BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=12) AS pending \gset
\if :pending

-- 1. Tabel kunci enkripsi terbungkus (DEK & Blind Index Key per form, terbungkus KEK).
CREATE TABLE submission.form_keys (
  entity_id uuid NOT NULL,
  unit_id uuid,
  form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
  key_epoch integer NOT NULL DEFAULT 1,
  key_id text NOT NULL UNIQUE,
  wrapped_dek text NOT NULL,
  wrapped_blind_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (form_id, key_epoch)
);
ALTER TABLE submission.form_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.form_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY form_keys_scope ON submission.form_keys AS RESTRICTIVE TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY form_keys_rw ON submission.form_keys FOR ALL TO submission_runtime USING (true) WITH CHECK (true);
GRANT SELECT, INSERT ON submission.form_keys TO submission_runtime;

-- 2. Tabel Blind Index HMAC-SHA256 untuk penegakan keunikan field PII tanpa plaintext.
CREATE TABLE submission.pdp_blind_indexes (
  form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
  field_id uuid NOT NULL,
  blind_hash text NOT NULL,
  response_id uuid NOT NULL REFERENCES submission.intake_ledger(response_id) ON DELETE CASCADE,
  entity_id uuid NOT NULL,
  unit_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (form_id, field_id, blind_hash)
);
CREATE INDEX pdp_blind_indexes_response_idx ON submission.pdp_blind_indexes (response_id);
ALTER TABLE submission.pdp_blind_indexes ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.pdp_blind_indexes FORCE ROW LEVEL SECURITY;
CREATE POLICY pdp_blind_scope ON submission.pdp_blind_indexes AS RESTRICTIVE TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY pdp_blind_rw ON submission.pdp_blind_indexes FOR ALL TO submission_runtime USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, DELETE ON submission.pdp_blind_indexes TO submission_runtime;

-- 3. Tabel penghitung atomik untuk blok unique_numbering (teman-dinamis/4, non-PII).
CREATE TABLE submission.field_sequences (
  form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
  field_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  unit_id uuid,
  last_value bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (form_id, field_id)
);
ALTER TABLE submission.field_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.field_sequences FORCE ROW LEVEL SECURITY;
CREATE POLICY field_sequences_scope ON submission.field_sequences AS RESTRICTIVE TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY field_sequences_rw ON submission.field_sequences FOR ALL TO submission_runtime USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON submission.field_sequences TO submission_runtime;

-- 4. Log audit akses sensitif PDP (unmask, export terbuka, runtime DLP) bebas plaintext.
CREATE TABLE submission.pdp_access_logs (
  id uuid PRIMARY KEY,
  form_id uuid NOT NULL REFERENCES submission.form_gates ON DELETE CASCADE,
  entity_id uuid NOT NULL,
  unit_id uuid,
  actor_id uuid NOT NULL,
  action text NOT NULL,
  response_id uuid,
  field_ids text[] NOT NULL DEFAULT '{}',
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pdp_access_logs_form_idx ON submission.pdp_access_logs (form_id, created_at DESC);
ALTER TABLE submission.pdp_access_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission.pdp_access_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY pdp_access_logs_scope ON submission.pdp_access_logs AS RESTRICTIVE TO submission_runtime USING (
  entity_id=nullif(current_setting('td.entity_id',true),'')::uuid
  AND unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid
);
CREATE POLICY pdp_access_logs_rw ON submission.pdp_access_logs FOR ALL TO submission_runtime USING (true) WITH CHECK (true);
GRANT SELECT, INSERT ON submission.pdp_access_logs TO submission_runtime;

-- 5. Kolom retensi & penanda runtime DLP pada submission.responses (aditif).
ALTER TABLE submission.responses
  ADD COLUMN IF NOT EXISTS pii_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS pii_purged_at timestamptz,
  ADD COLUMN IF NOT EXISTS dlp_flagged boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS responses_pii_expiring_idx
  ON submission.responses (pii_expires_at)
  WHERE pii_expires_at IS NOT NULL AND pii_purged_at IS NULL;

-- Policy khusus submission_owner untuk eksekusi fungsi SECURITY DEFINER retensi otomatis.
CREATE POLICY responses_pdp_purge_read ON submission.responses FOR SELECT TO submission_owner
  USING (pii_expires_at IS NOT NULL AND pii_purged_at IS NULL);
CREATE POLICY responses_pdp_purge_update ON submission.responses FOR UPDATE TO submission_owner
  USING (pii_expires_at IS NOT NULL AND pii_purged_at IS NULL) WITH CHECK (true);
CREATE POLICY pdp_blind_owner_delete ON submission.pdp_blind_indexes FOR DELETE TO submission_owner USING (true);
CREATE POLICY assets_pdp_purge_delete ON submission.attachment_assets FOR DELETE TO submission_owner USING (response_id IS NOT NULL);
CREATE POLICY outbox_pdp_purge_insert ON submission.response_outbox FOR INSERT TO submission_owner WITH CHECK (true);

-- 6. Fungsi retensi otomatis: membersihkan ciphertext, blind index, dan aset privat kadaluwarsa
--    tanpa menghapus ledger idempotensi atau merusak hitungan total agregat respons.
CREATE FUNCTION submission.purge_expired_pdp(batch_limit integer DEFAULT 200)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, submission
AS $$
DECLARE
  rec record;
  purged_ts text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  new_answers jsonb;
  kv record;
  purged_count integer := 0;
BEGIN
  FOR rec IN
    SELECT r.received_at, r.id, r.form_id, r.entity_id, r.unit_id, r.answers
    FROM submission.responses r
    WHERE r.pii_expires_at IS NOT NULL
      AND r.pii_expires_at <= now()
      AND r.pii_purged_at IS NULL
    ORDER BY r.pii_expires_at
    LIMIT greatest(1, least(batch_limit, 1000))
    FOR UPDATE SKIP LOCKED
  LOOP
    new_answers := '{}'::jsonb;
    FOR kv IN SELECT key, value FROM jsonb_each(rec.answers) LOOP
      IF jsonb_typeof(kv.value) = 'object' AND (kv.value ? 'enc_v' OR kv.value ? 'asset_id') THEN
        new_answers := new_answers || jsonb_build_object(
          kv.key, jsonb_build_object('purged', true, 'purged_at', purged_ts)
        );
      ELSIF jsonb_typeof(kv.value) = 'array' AND jsonb_array_length(kv.value) > 0
            AND jsonb_typeof(kv.value->0) = 'object' AND (kv.value->0 ? 'id') AND (kv.value->0 ? 'mime') THEN
        new_answers := new_answers || jsonb_build_object(
          kv.key, jsonb_build_object('purged', true, 'purged_at', purged_ts)
        );
      ELSE
        new_answers := new_answers || jsonb_build_object(kv.key, kv.value);
      END IF;
    END LOOP;

    UPDATE submission.responses
    SET answers = new_answers,
        participant_email = NULL,
        pii_purged_at = now()
    WHERE received_at = rec.received_at AND id = rec.id;

    DELETE FROM submission.pdp_blind_indexes WHERE response_id = rec.id;
    DELETE FROM submission.attachment_assets WHERE response_id = rec.id;

    INSERT INTO submission.response_outbox(id, form_id, entity_id, unit_id, event_type, payload)
    VALUES (
      gen_random_uuid(),
      rec.form_id,
      rec.entity_id,
      rec.unit_id,
      'pdp.retention_purge.v1',
      jsonb_build_object('form_id', rec.form_id, 'response_id', rec.id, 'purged_at', purged_ts)
    );

    purged_count := purged_count + 1;
  END LOOP;
  RETURN purged_count;
END;
$$;

REVOKE ALL ON FUNCTION submission.purge_expired_pdp(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION submission.purge_expired_pdp(integer) TO submission_runtime;

INSERT INTO submission.schema_migrations(version) VALUES(12);
\endif
COMMIT;
