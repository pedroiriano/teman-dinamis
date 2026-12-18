#!/bin/sh
set -eu
export PGPASSWORD="$(cat /run/secrets/postgres_password)"
export ANALYTICS_DB_PASSWORD="$(cat /run/secrets/analytics_db_password)"
exec psql --no-psqlrc --host=postgres --username=teman_admin --dbname=teman_dinamis --set=ON_ERROR_STOP=1 --file=/migrations/001_foundation.sql --file=/migrations/002_organization_scope.sql
