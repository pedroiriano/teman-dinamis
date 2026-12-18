BEGIN;
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=19) AS pending \gset
\if :pending
-- R7.2: Kebijakan RLS minimal khusus fungsi SECURITY DEFINER submission.verify_certificate
-- agar verifikasi QR publik tetap mematuhi FORCE ROW LEVEL SECURITY dan hanya dapat
-- membaca tepat satu baris yang cocok dengan verify_code acak tanpa membuka RLS tenant.
CREATE POLICY verify_by_code ON submission.certificates FOR SELECT TO submission_owner USING (
  verify_code = nullif(current_setting('td.verify_code', true), '')
);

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
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = submission, pg_temp AS $$
BEGIN
  PERFORM set_config('td.verify_code', p_code, true);
  RETURN QUERY
    SELECT c.certificate_number, c.recipient_label, c.form_title, c.score_summary,
           c.status, c.issued_at, c.revoked_at, c.revoke_reason
    FROM submission.certificates c
    WHERE c.verify_code = p_code
    LIMIT 1;
END;
$$;

GRANT EXECUTE ON FUNCTION submission.verify_certificate(text) TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES(19);
\endif
COMMIT;
