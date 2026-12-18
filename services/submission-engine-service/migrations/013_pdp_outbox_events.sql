BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=13) AS pending \gset
\if :pending
ALTER TABLE submission.response_outbox DROP CONSTRAINT IF EXISTS response_outbox_event_type_check;
ALTER TABLE submission.response_outbox ADD CONSTRAINT response_outbox_event_type_check CHECK(event_type IN (
  'response.accepted.v1','response.edited.v1','grade.updated.v1','grade.released.v1','asset.downloaded.v1',
  'pdp.dlp_flagged.v1','pdp.response_unmask.v1','pdp.response_export.v1','pdp.retention_purge.v1'
));
INSERT INTO submission.schema_migrations(version) VALUES (13);
\endif
COMMIT;
