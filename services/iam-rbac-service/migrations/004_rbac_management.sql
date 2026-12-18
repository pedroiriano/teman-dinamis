BEGIN;
SELECT pg_advisory_xact_lock(120221);
SET LOCAL ROLE iam_owner;
SELECT NOT EXISTS (SELECT 1 FROM iam.schema_migrations WHERE version = 4) AS pending \gset
\if :pending

-- 1. Pola Organisasi dan Level Sub Organisasi per entitas.
CREATE TABLE iam.org_patterns (
    entity_id uuid NOT NULL REFERENCES iam.entities(id),
    id uuid NOT NULL DEFAULT uuidv7(),
    code text NOT NULL CHECK (code ~ '^[a-z0-9][a-z0-9_-]{1,47}$'),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
    description text NOT NULL DEFAULT '' CHECK (length(description) <= 400),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entity_id, id),
    UNIQUE (entity_id, code)
);

CREATE TABLE iam.org_pattern_levels (
    entity_id uuid NOT NULL,
    id uuid NOT NULL DEFAULT uuidv7(),
    pattern_id uuid NOT NULL,
    depth integer NOT NULL CHECK (depth BETWEEN 1 AND 10),
    code text NOT NULL CHECK (code ~ '^[a-z0-9][a-z0-9_-]{1,47}$'),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
    attribute_schema jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(attribute_schema) = 'array'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entity_id, id),
    UNIQUE (entity_id, pattern_id, depth),
    UNIQUE (entity_id, pattern_id, code),
    FOREIGN KEY (entity_id, pattern_id) REFERENCES iam.org_patterns(entity_id, id) ON DELETE CASCADE
);

-- 2. Perluasan aditif iam.units agar setiap struktur & sub-struktur kompatibel dengan
-- penugasan dan layanan lain (Form Schema / Submission) tanpa migrasi destruktif.
ALTER TABLE iam.units
    ADD COLUMN parent_unit_id uuid,
    ADD COLUMN pattern_id uuid,
    ADD COLUMN level_id uuid,
    ADD COLUMN code text CHECK (code IS NULL OR code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,47}$'),
    ADD COLUMN attributes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(attributes) = 'object'),
    ADD COLUMN active boolean NOT NULL DEFAULT true,
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE iam.units
    ADD CONSTRAINT units_no_self_parent CHECK (parent_unit_id IS DISTINCT FROM id),
    ADD CONSTRAINT units_parent_fk FOREIGN KEY (entity_id, parent_unit_id) REFERENCES iam.units(entity_id, id) ON DELETE RESTRICT,
    ADD CONSTRAINT units_pattern_fk FOREIGN KEY (entity_id, pattern_id) REFERENCES iam.org_patterns(entity_id, id) ON DELETE RESTRICT,
    ADD CONSTRAINT units_level_fk FOREIGN KEY (entity_id, level_id) REFERENCES iam.org_pattern_levels(entity_id, id) ON DELETE RESTRICT,
    ADD CONSTRAINT units_pattern_level_pair CHECK ((pattern_id IS NULL) = (level_id IS NULL));

CREATE UNIQUE INDEX units_entity_code_uidx
    ON iam.units (entity_id, lower(code))
    WHERE code IS NOT NULL;
CREATE INDEX units_parent_idx ON iam.units (entity_id, parent_unit_id);

-- 3. Definisi peran (sistem + kustom) per entitas beserta matriks izinnya.
CREATE TABLE iam.role_definitions (
    entity_id uuid NOT NULL REFERENCES iam.entities(id),
    code text NOT NULL CHECK (code ~ '^ROLE_[A-Z0-9_]{2,48}$'),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 100),
    description text NOT NULL DEFAULT '' CHECK (length(description) <= 400),
    scope_type text NOT NULL CHECK (scope_type IN ('ENTITY', 'UNIT', 'BOTH')),
    permissions text[] NOT NULL DEFAULT '{}',
    is_system boolean NOT NULL DEFAULT false,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entity_id, code)
);

-- Longgarkan check constraint daftar role tetap pada iam.assignments agar peran kustom dapat
-- ditugaskan sambil mempertahankan aturan lingkup peran sistem lama.
DO $$
DECLARE
    c_name text;
BEGIN
    SELECT conname INTO c_name
    FROM pg_constraint
    WHERE conrelid = 'iam.assignments'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%ROLE_RESPONDENT%'
    LIMIT 1;
    IF c_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE iam.assignments DROP CONSTRAINT %I', c_name);
    END IF;
END
$$;

ALTER TABLE iam.assignments
    ADD CONSTRAINT assignments_role_format_check CHECK (role ~ '^ROLE_[A-Z0-9_]{2,48}$');

-- 4. Profil pengguna dan keanggotaan entitas untuk isolasi direktori pengguna lintas tenant.
CREATE TABLE iam.account_profiles (
    account_id uuid PRIMARY KEY REFERENCES iam.accounts(id) ON DELETE CASCADE,
    full_name text NOT NULL DEFAULT '' CHECK (length(full_name) <= 120),
    employee_id text NOT NULL DEFAULT '' CHECK (length(employee_id) <= 40),
    job_title text NOT NULL DEFAULT '' CHECK (length(job_title) <= 120),
    phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 32),
    notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 400),
    created_by uuid REFERENCES iam.accounts(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE iam.entity_accounts (
    entity_id uuid NOT NULL REFERENCES iam.entities(id),
    account_id uuid NOT NULL REFERENCES iam.accounts(id) ON DELETE CASCADE,
    created_by uuid REFERENCES iam.accounts(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entity_id, account_id)
);

INSERT INTO iam.entity_accounts (entity_id, account_id)
SELECT DISTINCT entity_id, account_id FROM iam.assignments
ON CONFLICT DO NOTHING;

INSERT INTO iam.account_profiles (account_id)
SELECT id FROM iam.accounts
ON CONFLICT DO NOTHING;

CREATE FUNCTION iam.sync_account_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, iam AS $$
BEGIN
    INSERT INTO iam.account_profiles (account_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
    RETURN NEW;
END;
$$;
CREATE TRIGGER accounts_profile_sync AFTER INSERT ON iam.accounts
FOR EACH ROW EXECUTE FUNCTION iam.sync_account_profile();

CREATE FUNCTION iam.sync_entity_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, iam AS $$
BEGIN
    INSERT INTO iam.entity_accounts (entity_id, account_id) VALUES (NEW.entity_id, NEW.account_id) ON CONFLICT DO NOTHING;
    RETURN NEW;
END;
$$;
CREATE TRIGGER assignments_entity_account_sync AFTER INSERT ON iam.assignments
FOR EACH ROW EXECUTE FUNCTION iam.sync_entity_account();

-- 5. Log audit perubahan RBAC tanpa menyimpan kredensial/rahasia.
CREATE TABLE iam.rbac_audit_logs (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    entity_id uuid NOT NULL REFERENCES iam.entities(id),
    actor_id uuid NOT NULL REFERENCES iam.accounts(id) ON DELETE RESTRICT,
    actor_email text NOT NULL,
    action text NOT NULL CHECK (length(trim(action)) BETWEEN 2 AND 80),
    target_type text NOT NULL CHECK (length(trim(target_type)) BETWEEN 2 AND 40),
    target_id text NOT NULL DEFAULT '',
    summary text NOT NULL CHECK (length(trim(summary)) BETWEEN 2 AND 300),
    detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rbac_audit_entity_time_idx ON iam.rbac_audit_logs (entity_id, created_at DESC, id DESC);

-- 6. Fungsi pembantu SECURITY DEFINER untuk RLS bebas rekursi dan evaluasi sub-struktur.
CREATE FUNCTION iam.actor_has_entity_role(p_entity uuid, p_roles text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, iam AS $$
    SELECT EXISTS (
        SELECT 1 FROM iam.assignments a
        WHERE a.account_id = nullif(current_setting('td.actor_id', true), '')::uuid
          AND a.entity_id = p_entity
          AND a.unit_id IS NULL
          AND a.role = ANY(p_roles)
    );
$$;

CREATE FUNCTION iam.actor_has_rbac_admin(p_entity uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, iam AS $$
    SELECT EXISTS (
        SELECT 1 FROM iam.assignments a
        LEFT JOIN iam.role_definitions rd
          ON rd.entity_id = a.entity_id AND rd.code = a.role AND rd.active
        WHERE a.account_id = nullif(current_setting('td.actor_id', true), '')::uuid
          AND a.entity_id = p_entity
          AND a.unit_id IS NULL
          AND (
              a.role IN ('ROLE_SUPER_ADMIN', 'ROLE_ENTITY_OWNER')
              OR (rd.permissions IS NOT NULL AND rd.permissions && ARRAY[
                  'account:entity:manage', 'iam:structure:manage', 'iam:role:manage', 'iam:user:manage'
              ])
          )
    );
$$;

CREATE FUNCTION iam.actor_managed_unit_ids(p_entity uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, iam AS $$
    WITH RECURSIVE tree AS (
        SELECT u.id
        FROM iam.units u
        JOIN iam.assignments a ON a.entity_id = u.entity_id AND a.unit_id = u.id
        LEFT JOIN iam.role_definitions rd
          ON rd.entity_id = a.entity_id AND rd.code = a.role AND rd.active
        WHERE u.entity_id = p_entity
          AND a.account_id = nullif(current_setting('td.actor_id', true), '')::uuid
          AND (
              a.role = 'ROLE_UNIT_MANAGER'
              OR (rd.permissions IS NOT NULL AND rd.permissions && ARRAY[
                  'rbac:role:assign', 'iam:structure:manage', 'iam:user:manage'
              ])
          )
        UNION
        SELECT child.id
        FROM iam.units child
        JOIN tree t ON child.parent_unit_id = t.id
        WHERE child.entity_id = p_entity
    )
    SELECT id FROM tree;
$$;

CREATE FUNCTION iam.actor_has_any_membership(p_entity uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, iam AS $$
    SELECT EXISTS (
        SELECT 1 FROM iam.assignments a
        WHERE a.account_id = nullif(current_setting('td.actor_id', true), '')::uuid
          AND a.entity_id = p_entity
    );
$$;

REVOKE ALL ON FUNCTION iam.actor_has_entity_role(uuid, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION iam.actor_has_rbac_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION iam.actor_managed_unit_ids(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION iam.actor_has_any_membership(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION iam.actor_has_entity_role(uuid, text[]) TO iam_runtime;
GRANT EXECUTE ON FUNCTION iam.actor_has_rbac_admin(uuid) TO iam_runtime;
GRANT EXECUTE ON FUNCTION iam.actor_managed_unit_ids(uuid) TO iam_runtime;
GRANT EXECUTE ON FUNCTION iam.actor_has_any_membership(uuid) TO iam_runtime;

-- 7. Kebijakan RLS untuk seluruh tabel baru dan operasi manajemen RBAC per tenant.
ALTER TABLE iam.org_patterns ENABLE ROW LEVEL SECURITY;
ALTER TABLE iam.org_pattern_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE iam.role_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE iam.entity_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE iam.rbac_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY org_patterns_member_select ON iam.org_patterns FOR SELECT TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND iam.actor_has_any_membership(entity_id)
);
CREATE POLICY org_patterns_admin_write ON iam.org_patterns FOR ALL TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND iam.actor_has_rbac_admin(entity_id)
) WITH CHECK (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND iam.actor_has_rbac_admin(entity_id)
);

CREATE POLICY org_levels_member_select ON iam.org_pattern_levels FOR SELECT TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND iam.actor_has_any_membership(entity_id)
);
CREATE POLICY org_levels_admin_write ON iam.org_pattern_levels FOR ALL TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND iam.actor_has_rbac_admin(entity_id)
) WITH CHECK (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND iam.actor_has_rbac_admin(entity_id)
);

CREATE POLICY role_defs_member_select ON iam.role_definitions FOR SELECT TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND iam.actor_has_any_membership(entity_id)
);
CREATE POLICY role_defs_admin_write ON iam.role_definitions FOR ALL TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND iam.actor_has_rbac_admin(entity_id)
) WITH CHECK (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND iam.actor_has_rbac_admin(entity_id)
);

CREATE POLICY entity_accounts_admin ON iam.entity_accounts FOR ALL TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (iam.actor_has_rbac_admin(entity_id) OR EXISTS (SELECT 1 FROM iam.actor_managed_unit_ids(entity_id)))
) WITH CHECK (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (iam.actor_has_rbac_admin(entity_id) OR EXISTS (SELECT 1 FROM iam.actor_managed_unit_ids(entity_id)))
);

CREATE POLICY rbac_audit_admin_select ON iam.rbac_audit_logs FOR SELECT TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (iam.actor_has_rbac_admin(entity_id) OR EXISTS (SELECT 1 FROM iam.actor_managed_unit_ids(entity_id)))
);
CREATE POLICY rbac_audit_admin_insert ON iam.rbac_audit_logs FOR INSERT TO iam_runtime WITH CHECK (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND actor_id = nullif(current_setting('td.actor_id', true), '')::uuid
    AND (iam.actor_has_rbac_admin(entity_id) OR EXISTS (SELECT 1 FROM iam.actor_managed_unit_ids(entity_id)))
);

-- Perluasan kebijakan RLS pada iam.units agar manajer unit dapat melihat/mengelola sub-struktur turunannya
-- dan admin entitas dapat mengelola seluruh struktur dalam entitasnya saja.
CREATE POLICY units_manager_select ON iam.units FOR SELECT TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (
        iam.actor_has_rbac_admin(entity_id)
        OR id IN (SELECT iam.actor_managed_unit_ids(entity_id))
        OR (parent_unit_id IS NOT NULL AND parent_unit_id IN (SELECT iam.actor_managed_unit_ids(entity_id)))
    )
);
CREATE POLICY units_admin_insert ON iam.units FOR INSERT TO iam_runtime WITH CHECK (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (
        iam.actor_has_rbac_admin(entity_id)
        OR (parent_unit_id IS NOT NULL AND parent_unit_id IN (SELECT iam.actor_managed_unit_ids(entity_id)))
    )
);
CREATE POLICY units_admin_update ON iam.units FOR UPDATE TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (iam.actor_has_rbac_admin(entity_id) OR id IN (SELECT iam.actor_managed_unit_ids(entity_id)))
) WITH CHECK (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (iam.actor_has_rbac_admin(entity_id) OR id IN (SELECT iam.actor_managed_unit_ids(entity_id)))
);
CREATE POLICY units_admin_delete ON iam.units FOR DELETE TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (iam.actor_has_rbac_admin(entity_id) OR id IN (SELECT iam.actor_managed_unit_ids(entity_id)))
);

-- Kebijakan RLS untuk pengelolaan penugasan peran oleh admin entitas / manajer unit pada lingkup sahnya.
CREATE POLICY assignments_admin_select ON iam.assignments FOR SELECT TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (
        iam.actor_has_rbac_admin(entity_id)
        OR (unit_id IS NOT NULL AND unit_id IN (SELECT iam.actor_managed_unit_ids(entity_id)))
    )
);
CREATE POLICY assignments_admin_insert ON iam.assignments FOR INSERT TO iam_runtime WITH CHECK (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (
        iam.actor_has_rbac_admin(entity_id)
        OR (unit_id IS NOT NULL AND unit_id IN (SELECT iam.actor_managed_unit_ids(entity_id)))
    )
);
CREATE POLICY assignments_admin_delete ON iam.assignments FOR DELETE TO iam_runtime USING (
    entity_id = nullif(current_setting('td.entity_id', true), '')::uuid
    AND (
        iam.actor_has_rbac_admin(entity_id)
        OR (unit_id IS NOT NULL AND unit_id IN (SELECT iam.actor_managed_unit_ids(entity_id)))
    )
);

-- 8. Hak akses minimum bagi peran database iam_runtime.
GRANT SELECT, INSERT, UPDATE, DELETE ON iam.org_patterns, iam.org_pattern_levels, iam.role_definitions, iam.entity_accounts TO iam_runtime;
GRANT SELECT, INSERT ON iam.rbac_audit_logs TO iam_runtime;
GRANT SELECT, INSERT, UPDATE ON iam.account_profiles TO iam_runtime;
GRANT INSERT, UPDATE, DELETE ON iam.units TO iam_runtime;
GRANT INSERT, DELETE ON iam.assignments TO iam_runtime;
GRANT INSERT ON iam.accounts TO iam_runtime;
GRANT UPDATE (password_salt, password_hash, totp_encrypted, last_totp_step, enabled) ON iam.accounts TO iam_runtime;

INSERT INTO iam.schema_migrations (version) VALUES (4);
\endif
COMMIT;
