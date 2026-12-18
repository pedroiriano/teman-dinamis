BEGIN;
SELECT pg_advisory_xact_lock(410101);
SET LOCAL ROLE submission_owner;
SELECT NOT EXISTS(SELECT 1 FROM submission.schema_migrations WHERE version=10) AS pending \gset
\if :pending
ALTER TABLE submission.response_outbox
  ADD COLUMN attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN next_attempt timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN lease_token uuid,
  ADD COLUMN delivered_at timestamptz,
  ADD COLUMN rejected_at timestamptz;
ALTER TABLE submission.response_outbox DROP CONSTRAINT response_outbox_event_type_check;
ALTER TABLE submission.response_outbox ADD CHECK(event_type IN (
  'response.accepted.v1','response.edited.v1','grade.updated.v1','grade.released.v1','asset.downloaded.v1'
));
CREATE INDEX response_outbox_pending ON submission.response_outbox(next_attempt,created_at,id)
  WHERE delivered_at IS NULL AND rejected_at IS NULL;
CREATE POLICY outbox_delivery ON submission.response_outbox TO submission_owner USING(true);
-- Otorisasi lintas-scope hanya untuk pengambilan event kanonis dan status
-- pengirimannya. Runtime tidak mendapat hak baca payload bebas lintas scope.
CREATE FUNCTION submission.claim_response_event()
RETURNS TABLE(lease uuid,event jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,submission AS $$
  UPDATE submission.response_outbox e SET lease_token=gen_random_uuid(),
    next_attempt=now()+interval '15 seconds',attempts=e.attempts+1
  WHERE e.id=(SELECT id FROM submission.response_outbox WHERE delivered_at IS NULL AND rejected_at IS NULL
    AND next_attempt<=now() ORDER BY next_attempt,created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
  RETURNING e.lease_token,jsonb_build_object('id',e.id,'form_id',e.form_id,'entity_id',e.entity_id,
    'unit_id',coalesce(e.unit_id::text,''),'type',e.event_type,'occurred_at',e.created_at,
    'version',e.payload->'version','response_id',e.payload->'response_id','actor_id',coalesce(e.payload->>'actor_id',''))
$$;
CREATE FUNCTION submission.finish_response_event(token uuid, delivery text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,submission AS $$
  UPDATE submission.response_outbox SET
    lease_token=NULL, delivered_at=CASE WHEN delivery='OK' THEN now() END,
    rejected_at=CASE WHEN delivery='REJECT' THEN now() END,
    next_attempt=now()+make_interval(secs=>least(60,power(2,least(attempts,6)))::int)
  WHERE lease_token=token AND delivered_at IS NULL AND rejected_at IS NULL
    AND delivery IN('OK','REJECT','RETRY')
$$;
REVOKE ALL ON FUNCTION submission.claim_response_event(), submission.finish_response_event(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION submission.claim_response_event(), submission.finish_response_event(uuid,text) TO submission_runtime;
INSERT INTO submission.schema_migrations(version) VALUES (10);
\endif
COMMIT;
