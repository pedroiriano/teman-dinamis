#!/bin/sh
set -eu

export PGPASSWORD="$(cat /run/secrets/postgres_password)"
export IAM_DB_PASSWORD="$(cat /run/secrets/iam_db_password)"

exec psql --no-psqlrc --host=postgres --username=teman_admin --dbname=teman_dinamis \
    --set=ON_ERROR_STOP=1 --file=/migrations/001_foundation.sql --file=/migrations/002_access.sql \
    --file=/migrations/003_form_subjects.sql --file=/migrations/004_rbac_management.sql \
    --file=/migrations/005_profile_pdp_encryption.sql --file=/migrations/006_self_account.sql \
    --file=/migrations/007_system_access.sql
