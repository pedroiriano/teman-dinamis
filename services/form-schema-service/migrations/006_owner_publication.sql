BEGIN;
SELECT pg_advisory_xact_lock(220101);
SET LOCAL ROLE form_owner;
SELECT NOT EXISTS (SELECT 1 FROM form_schema.schema_migrations WHERE version=6) AS pending \gset
\if :pending
-- Writer lama tidak mengisi penanda ini. Perintahnya tetap gagal tertutup.
ALTER TABLE form_schema.commands ADD COLUMN owner_authorized boolean NOT NULL DEFAULT false;
ALTER TABLE form_schema.workflows ALTER COLUMN review_required SET DEFAULT false;

-- Migrator bisa mencocokkan bukti aktor historis meskipun FORCE RLS aktif.
-- owner_id pada command menyatakan pemilik objek, bukan peminta tindakan.
RESET ROLE;
UPDATE form_schema.commands c SET owner_authorized=true
FROM form_schema.drafts d, form_schema.workflow_events e
WHERE c.status='PENDING' AND d.id=c.draft_id AND d.created_by=c.owner_id
  AND d.entity_id=c.entity_id AND d.unit_id IS NOT DISTINCT FROM c.unit_id
  AND e.draft_id=d.id AND e.actor_id=d.created_by
  AND e.request_id::text=c.envelope->>'correlation_id'
  AND (e.response #>> '{workflow,sequence}')=c.sequence::text
  AND c.envelope->>'status'=CASE e.action
      WHEN 'publish' THEN 'PUBLISHED' WHEN 'reopen' THEN 'PUBLISHED'
      WHEN 'close' THEN 'CLOSED' WHEN 'archive' THEN 'ARCHIVED' END;

-- ACK dari lease lama tidak dapat menyelesaikan perintah yang belum berizin
-- walaupun worker lama sudah mengambilnya sebelum pergantian versi aplikasi.
UPDATE form_schema.commands SET lease=NULL, lease_until=NULL
WHERE status='PENDING' AND NOT owner_authorized AND lease IS NOT NULL;
SET LOCAL ROLE form_owner;
CREATE OR REPLACE FUNCTION form_schema.claim_command(p_entity uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,form_schema AS $$
DECLARE c form_schema.commands;
BEGIN
 SELECT * INTO c FROM form_schema.commands
 WHERE status='PENDING' AND owner_authorized
 AND next_attempt<=now() AND (lease_until IS NULL OR lease_until<=now())
 AND (p_entity IS NULL OR entity_id=p_entity)
 ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE form_schema.commands SET lease=gen_random_uuid(),lease_until=now()+interval '10 seconds',
 attempts=attempts+1 WHERE id=c.id RETURNING * INTO c;
 RETURN jsonb_build_object('id',c.id,'entity_id',c.entity_id,'unit_id',coalesce(c.unit_id::text,''),
 'owner_id',c.owner_id,'lease',c.lease,'envelope',c.envelope);
END $$;

CREATE OR REPLACE FUNCTION form_schema.guard_editor_workflow() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,form_schema AS $$
BEGIN
    IF current_user <> 'form_runtime' OR EXISTS (
        SELECT 1 FROM form_schema.drafts d WHERE d.id = OLD.draft_id
        AND d.created_by = nullif(current_setting('td.actor_id', true), '')::uuid
    ) THEN
        RETURN NEW;
    END IF;
    -- Simpan oleh editor hanya memperbarui token konkurensi. Bentuk reset
    -- historis tetap diterima agar binary lama masih dapat menyimpan draf.
    IF to_jsonb(NEW) = to_jsonb(OLD) || jsonb_build_object('revision', OLD.revision + 1, 'updated_at', now())
        OR to_jsonb(NEW) = to_jsonb(OLD) || jsonb_build_object(
            'review_state', 'DRAFT', 'review_revision', NULL, 'approved_revision', NULL,
            'approved_by', NULL, 'approved_at', NULL, 'reason', '',
            'revision', OLD.revision + 1, 'updated_at', now()
        ) THEN
        RETURN NEW;
    END IF;
    RAISE insufficient_privilege USING MESSAGE = 'Hanya pemilik yang dapat mengubah publikasi';
END
$$;
INSERT INTO form_schema.schema_migrations(version) VALUES(6);
\endif
COMMIT;
