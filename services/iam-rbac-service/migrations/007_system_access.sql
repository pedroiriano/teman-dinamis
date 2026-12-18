BEGIN;
SELECT pg_advisory_xact_lock(120221);
SET LOCAL ROLE iam_owner;
SELECT NOT EXISTS (SELECT 1 FROM iam.schema_migrations WHERE version=7) AS pending \gset
\if :pending
CREATE TABLE iam.system_assignments (
  account_id uuid PRIMARY KEY REFERENCES iam.accounts(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role='ROLE_SUPER_ADMIN'),
  granted_by uuid REFERENCES iam.accounts(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE iam.system_assignments ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION iam.is_system_account(p_account uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,iam AS $$
  SELECT EXISTS (SELECT 1 FROM iam.system_assignments WHERE account_id=p_account)
$$;

CREATE FUNCTION iam.covers_existing_system(p_account uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,iam AS $$
  SELECT EXISTS (SELECT 1 FROM iam.entities) AND NOT EXISTS (
    SELECT 1 FROM iam.entities e WHERE NOT EXISTS (
      SELECT 1 FROM iam.assignments a WHERE a.entity_id=e.id AND a.account_id=p_account
        AND a.role='ROLE_SUPER_ADMIN' AND a.unit_id IS NULL)
  )
$$;

-- Bootstrap requires explicit Super Admin grants on every registered entity.
-- Once configured, only a System account can create another System account.
CREATE FUNCTION iam.actor_can_manage_system_access() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,iam AS $$
  SELECT EXISTS (SELECT 1 FROM iam.accounts a WHERE a.enabled
    AND a.id=nullif(current_setting('td.actor_id',true),'')::uuid
    AND (iam.is_system_account(a.id) OR (
      NOT EXISTS (SELECT 1 FROM iam.system_assignments) AND iam.covers_existing_system(a.id)
    )))
$$;

CREATE FUNCTION iam.actor_can_manage_system_target(p_account uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,iam AS $$
  SELECT NOT (iam.is_system_account(p_account) OR iam.covers_existing_system(p_account))
    OR iam.actor_can_manage_system_access()
$$;

CREATE FUNCTION iam.other_enabled_system_admin(p_account uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,iam AS $$
  SELECT EXISTS (SELECT 1 FROM iam.system_assignments s JOIN iam.accounts a ON a.id=s.account_id
    WHERE s.account_id<>p_account AND a.enabled)
$$;

CREATE FUNCTION iam.grant_initial_system_admin(p_account uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,iam AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(120227);
  IF NOT iam.actor_can_manage_system_access() OR NOT EXISTS (
    SELECT 1 FROM iam.account_profiles WHERE account_id=p_account
      AND created_by=nullif(current_setting('td.actor_id',true),'')::uuid
    ) OR EXISTS (SELECT 1 FROM iam.entity_accounts WHERE account_id=p_account) THEN
    RETURN false;
  END IF;
  INSERT INTO iam.system_assignments(account_id,role,granted_by)
    VALUES(p_account,'ROLE_SUPER_ADMIN',nullif(current_setting('td.actor_id',true),'')::uuid);
  -- Project into the existing assignment model so all consumers use the
  -- same permissions and still check object ownership separately.
  INSERT INTO iam.assignments(account_id,entity_id,role)
    SELECT p_account,id,'ROLE_SUPER_ADMIN' FROM iam.entities ON CONFLICT DO NOTHING;
  RETURN true;
END;
$$;

CREATE FUNCTION iam.lock_system_entity_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,iam AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(120227);
  RETURN NEW;
END;
$$;
CREATE TRIGGER entities_system_lock BEFORE INSERT ON iam.entities
FOR EACH ROW EXECUTE FUNCTION iam.lock_system_entity_insert();

CREATE FUNCTION iam.sync_system_entity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,iam AS $$
BEGIN
  INSERT INTO iam.assignments(account_id,entity_id,role)
    SELECT account_id,NEW.id,role FROM iam.system_assignments ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER entities_system_sync AFTER INSERT ON iam.entities
FOR EACH ROW EXECUTE FUNCTION iam.sync_system_entity();

CREATE FUNCTION iam.remove_system_entity_projection() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,iam AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(120227);
  DELETE FROM iam.assignments a USING iam.system_assignments s
    WHERE a.entity_id=OLD.id AND a.account_id=s.account_id AND a.unit_id IS NULL AND a.role=s.role;
  DELETE FROM iam.entity_accounts ea USING iam.system_assignments s
    WHERE ea.entity_id=OLD.id AND ea.account_id=s.account_id AND ea.created_by IS NULL
      AND NOT EXISTS (SELECT 1 FROM iam.assignments a WHERE a.entity_id=OLD.id AND a.account_id=s.account_id);
  RETURN OLD;
END;
$$;
CREATE TRIGGER entities_system_cleanup BEFORE DELETE ON iam.entities
FOR EACH ROW EXECUTE FUNCTION iam.remove_system_entity_projection();

REVOKE ALL ON FUNCTION iam.is_system_account(uuid),iam.covers_existing_system(uuid),
  iam.actor_can_manage_system_access(),iam.actor_can_manage_system_target(uuid),
  iam.other_enabled_system_admin(uuid),iam.grant_initial_system_admin(uuid),
  iam.lock_system_entity_insert(),iam.sync_system_entity(),iam.remove_system_entity_projection() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION iam.is_system_account(uuid),iam.actor_can_manage_system_access(),
  iam.actor_can_manage_system_target(uuid),iam.other_enabled_system_admin(uuid),
  iam.grant_initial_system_admin(uuid) TO iam_runtime;

INSERT INTO iam.schema_migrations(version) VALUES (7);
\endif
COMMIT;
