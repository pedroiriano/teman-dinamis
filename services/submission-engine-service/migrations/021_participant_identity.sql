BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=21) AS pending \gset
\if :pending
ALTER TABLE submission.responses ADD COLUMN participant_identity jsonb NOT NULL DEFAULT '{}'::jsonb;
GRANT UPDATE (participant_email,participant_identity,pii_expires_at) ON submission.responses TO submission_runtime;

CREATE INDEX responses_legacy_email_idx ON submission.responses (received_at,id)
  WHERE participant_email IS NOT NULL AND pii_purged_at IS NULL;
CREATE POLICY responses_legacy_email_candidates ON submission.responses FOR SELECT TO submission_owner
  USING (participant_email IS NOT NULL AND pii_purged_at IS NULL);

-- The worker discovers only IDs and scope. Reading the legacy value still requires
-- entering the exact response scope with the ordinary runtime RLS policy.
CREATE FUNCTION submission.legacy_email_candidates()
RETURNS TABLE(entity_id uuid,unit_id uuid,form_id uuid,response_id uuid,received_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,submission AS $$
  SELECT r.entity_id,r.unit_id,r.form_id,r.id,r.received_at FROM submission.responses r
  WHERE r.participant_email IS NOT NULL AND r.pii_purged_at IS NULL
  ORDER BY r.received_at,r.id LIMIT 100
$$;
REVOKE ALL ON FUNCTION submission.legacy_email_candidates() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION submission.legacy_email_candidates() TO submission_runtime;

-- Clear identity in the same operation that marks retention purged and
-- records the existing purge event. No changes to the response ledger.
CREATE FUNCTION submission.clear_purged_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,submission AS $$ BEGIN
  NEW.participant_identity := '{}'::jsonb;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION submission.clear_purged_identity() FROM PUBLIC;
CREATE TRIGGER responses_clear_purged_identity BEFORE UPDATE OF pii_purged_at ON submission.responses
FOR EACH ROW WHEN (OLD.pii_purged_at IS NULL AND NEW.pii_purged_at IS NOT NULL)
EXECUTE FUNCTION submission.clear_purged_identity();

INSERT INTO submission.schema_migrations(version) VALUES (21);
\endif
COMMIT;
