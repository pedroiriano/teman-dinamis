BEGIN;
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS(SELECT 1 FROM form_schema.schema_migrations WHERE version=14) AS pending \gset
\if :pending
CREATE POLICY draft_delete_owner ON form_schema.drafts FOR DELETE TO form_runtime USING (
  created_by=nullif(current_setting('td.actor_id',true),'')::uuid
);
GRANT DELETE ON form_schema.drafts TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES(14);
\endif
COMMIT;
