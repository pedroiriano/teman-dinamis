\getenv service_password NOTIFICATION_DB_PASSWORD
BEGIN;
SELECT pg_advisory_xact_lock(440101);
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='notification_owner') THEN
    CREATE ROLE notification_owner NOLOGIN;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='notification_runtime') THEN
    CREATE ROLE notification_runtime LOGIN;
  END IF;
END $$;
SELECT format('ALTER ROLE notification_runtime PASSWORD %L', :'service_password') \gexec
CREATE SCHEMA IF NOT EXISTS notification AUTHORIZATION notification_owner;
SET LOCAL ROLE notification_owner;
CREATE TABLE IF NOT EXISTS notification.schema_migrations(version int PRIMARY KEY);
SELECT NOT EXISTS(SELECT 1 FROM notification.schema_migrations WHERE version=1) AS pending \gset
\if :pending
CREATE TABLE notification.events(
  id uuid PRIMARY KEY, seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE, form_id uuid NOT NULL,
  entity_id uuid NOT NULL, unit_id uuid, payload jsonb NOT NULL, received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notification.events(form_id,seq);
CREATE TABLE notification.subscriptions(
  form_id uuid PRIMARY KEY, entity_id uuid NOT NULL, unit_id uuid, target text NOT NULL, revision integer NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notification.subscription_audit(
  form_id uuid NOT NULL, entity_id uuid NOT NULL, unit_id uuid, actor_id uuid NOT NULL,
  revision integer NOT NULL, target text NOT NULL, changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(form_id, revision)
);
CREATE TABLE notification.deliveries(
  event_id uuid PRIMARY KEY REFERENCES notification.events(id), form_id uuid NOT NULL,
  entity_id uuid NOT NULL, unit_id uuid, target text NOT NULL, revision integer NOT NULL,
  attempts integer NOT NULL DEFAULT 0, next_attempt timestamptz NOT NULL DEFAULT now(), lease_token uuid,
  state text NOT NULL DEFAULT 'PENDING' CHECK(state IN('PENDING','DELIVERED','CANCELLED','FAILED'))
);
CREATE INDEX webhook_pending ON notification.deliveries(next_attempt,event_id) WHERE state='PENDING';
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['events','subscriptions','subscription_audit','deliveries'] LOOP
    EXECUTE format('ALTER TABLE notification.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE notification.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format($p$CREATE POLICY scope ON notification.%I TO notification_runtime USING (
      entity_id=nullif(current_setting('td.entity_id',true),'')::uuid AND
      unit_id IS NOT DISTINCT FROM nullif(current_setting('td.unit_id',true),'')::uuid)$p$,relation);
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA notification TO notification_runtime;
GRANT SELECT ON notification.schema_migrations TO notification_runtime;
GRANT SELECT,INSERT ON notification.events,notification.subscriptions,notification.deliveries TO notification_runtime;
GRANT INSERT ON notification.subscription_audit TO notification_runtime;
GRANT UPDATE(target,revision,changed_at) ON notification.subscriptions TO notification_runtime;
GRANT USAGE ON SEQUENCE notification.events_seq_seq TO notification_runtime;
CREATE POLICY work ON notification.events FOR SELECT TO notification_owner USING(true);
CREATE POLICY work ON notification.subscriptions FOR SELECT TO notification_owner USING(true);
CREATE POLICY work ON notification.deliveries TO notification_owner USING(true);
CREATE FUNCTION notification.claim_delivery() RETURNS TABLE(lease uuid,target text,payload jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,notification AS $$
  WITH next AS (
    SELECT d.event_id FROM notification.deliveries d
    WHERE d.state='PENDING' AND d.next_attempt<=now()
    ORDER BY d.next_attempt,d.event_id LIMIT 1 FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE notification.deliveries d SET attempts=d.attempts+1,
      lease_token=gen_random_uuid(),next_attempt=now()+interval '15 seconds'
    FROM next WHERE d.event_id=next.event_id RETURNING d.*
  )
  SELECT d.lease_token,
    coalesce((SELECT s.target FROM notification.subscriptions s WHERE s.form_id=d.form_id
      AND s.entity_id=d.entity_id AND s.unit_id IS NOT DISTINCT FROM d.unit_id
      AND s.target=d.target AND s.revision=d.revision),''),
    e.payload
  FROM claimed d JOIN notification.events e ON e.id=d.event_id
$$;
CREATE FUNCTION notification.finish_delivery(token uuid,result text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,notification AS $$
  UPDATE notification.deliveries SET lease_token=NULL,
    state=CASE WHEN result<>'RETRY' THEN result WHEN attempts>=10 THEN 'FAILED' ELSE 'PENDING' END,
    next_attempt=now()+make_interval(secs=>least(120,power(2,least(attempts,7)))::int)
  WHERE lease_token=token AND state='PENDING' AND result IN('RETRY','DELIVERED','CANCELLED','FAILED')
$$;
REVOKE ALL ON FUNCTION notification.claim_delivery(),notification.finish_delivery(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION notification.claim_delivery(),notification.finish_delivery(uuid,text) TO notification_runtime;
INSERT INTO notification.schema_migrations VALUES(1);
\endif
COMMIT;
