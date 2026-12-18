BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=15) AS pending \gset
\if :pending
-- DELETE ... WHERE membutuhkan policy SELECT untuk submission_owner di bawah FORCE RLS.
CREATE POLICY pdp_blind_owner_select ON submission.pdp_blind_indexes FOR SELECT TO submission_owner USING (true);
CREATE POLICY assets_pdp_purge_select ON submission.attachment_assets FOR SELECT TO submission_owner USING (response_id IS NOT NULL);
INSERT INTO submission.schema_migrations(version) VALUES (15);
\endif
COMMIT;
