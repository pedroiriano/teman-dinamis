BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=3) AS pending \gset
\if :pending
-- Draf/revisi F2.1–F2.2 tetap utuh; versi terbit memiliki identitas sendiri.
CREATE TABLE form_schema.workflows (
 draft_id uuid PRIMARY KEY REFERENCES form_schema.drafts(id) ON DELETE CASCADE,
 code text NOT NULL UNIQUE DEFAULT ('TD-'||replace(uuidv7()::text,'-','')),
 revision integer NOT NULL DEFAULT 1,
 review_required boolean NOT NULL DEFAULT true,
 review_state text NOT NULL DEFAULT 'DRAFT' CHECK(review_state IN ('DRAFT','IN_REVIEW','APPROVED')),
 review_revision integer,
 approved_revision integer,
 approved_by uuid,
 approved_at timestamptz,
 reason text NOT NULL DEFAULT '',
 settings jsonb NOT NULL DEFAULT '{"access_mode":"PUBLIC","indexable":false,"timezone":"Asia/Jakarta"}',
 desired_status text NOT NULL DEFAULT 'DRAFT' CHECK(desired_status IN ('DRAFT','PUBLISHED','CLOSED','ARCHIVED')),
 effective_status text NOT NULL DEFAULT 'DRAFT' CHECK(effective_status IN ('DRAFT','PUBLISHED','CLOSED','ARCHIVED')),
 desired_version integer,
 effective_version integer,
 sequence bigint NOT NULL DEFAULT 0,
 acked_sequence bigint NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO form_schema.workflows(draft_id) SELECT id FROM form_schema.drafts;
CREATE TABLE form_schema.versions (
 draft_id uuid NOT NULL REFERENCES form_schema.drafts(id) ON DELETE CASCADE,
 version integer NOT NULL,
 id uuid NOT NULL UNIQUE,
 digest text NOT NULL,
 snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(draft_id,version)
);
CREATE TABLE form_schema.commands (
 id uuid PRIMARY KEY,
 draft_id uuid NOT NULL REFERENCES form_schema.drafts(id) ON DELETE CASCADE,
 entity_id uuid NOT NULL,
 unit_id uuid,
 owner_id uuid NOT NULL,
 sequence bigint NOT NULL,
 envelope jsonb NOT NULL,
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACKED','SUPERSEDED')),
 lease uuid,
 lease_until timestamptz,
 attempts integer NOT NULL DEFAULT 0,
 next_attempt timestamptz NOT NULL DEFAULT now(),
 last_error text NOT NULL DEFAULT '',
 acknowledged_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(draft_id,sequence)
);
CREATE INDEX commands_delivery_idx ON form_schema.commands(next_attempt,created_at) WHERE status='PENDING';
CREATE TABLE form_schema.workflow_events (
 id uuid PRIMARY KEY DEFAULT uuidv7(),
 draft_id uuid NOT NULL REFERENCES form_schema.drafts(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 action text NOT NULL,
 request_hash text NOT NULL,
 reason text NOT NULL,
 response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(draft_id,request_id)
);
ALTER TABLE form_schema.workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.workflows FORCE ROW LEVEL SECURITY;
ALTER TABLE form_schema.versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.versions FORCE ROW LEVEL SECURITY;
ALTER TABLE form_schema.commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.commands FORCE ROW LEVEL SECURITY;
ALTER TABLE form_schema.workflow_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE form_schema.workflow_events FORCE ROW LEVEL SECURITY;
CREATE POLICY workflows_scope ON form_schema.workflows TO form_runtime USING
 (EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id));
CREATE POLICY versions_scope ON form_schema.versions TO form_runtime USING
 (EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id));
CREATE POLICY commands_scope ON form_schema.commands TO form_runtime USING
 (EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id));
CREATE POLICY events_scope ON form_schema.workflow_events TO form_runtime USING
 (EXISTS(SELECT 1 FROM form_schema.drafts d WHERE d.id=draft_id));
GRANT SELECT,INSERT,UPDATE ON form_schema.workflows TO form_runtime;
GRANT SELECT,INSERT ON form_schema.versions,form_schema.workflow_events TO form_runtime;
GRANT SELECT,INSERT ON form_schema.commands TO form_runtime;
GRANT UPDATE(status,lease,lease_until,attempts,next_attempt,last_error,acknowledged_at) ON form_schema.commands TO form_runtime;
-- Worker hanya dapat mengambil satu item antrean lewat fungsi terbatas.
-- Policy owner ini hanya untuk commands, tidak membuka RLS draf/versi kepada runtime.
CREATE POLICY commands_worker ON form_schema.commands TO form_owner USING(true) WITH CHECK(true);
CREATE FUNCTION form_schema.claim_command(p_entity uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,form_schema AS $$
DECLARE c form_schema.commands;
BEGIN
 SELECT * INTO c FROM form_schema.commands
 WHERE status='PENDING' AND next_attempt<=now() AND (lease_until IS NULL OR lease_until<=now())
 AND (p_entity IS NULL OR entity_id=p_entity)
 ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE form_schema.commands SET lease=gen_random_uuid(),lease_until=now()+interval '10 seconds',
 attempts=attempts+1 WHERE id=c.id RETURNING * INTO c;
 RETURN jsonb_build_object('id',c.id,'entity_id',c.entity_id,'unit_id',coalesce(c.unit_id::text,''),
 'owner_id',c.owner_id,'lease',c.lease,'envelope',c.envelope);
END $$;
REVOKE ALL ON FUNCTION form_schema.claim_command(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_schema.claim_command(uuid) TO form_runtime;
INSERT INTO form_schema.schema_migrations(version) VALUES(3);
\endif
COMMIT;
