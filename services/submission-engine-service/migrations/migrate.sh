#!/bin/sh
set -eu
export PGPASSWORD="$(cat /run/secrets/postgres_password)"
export SUBMISSION_DB_PASSWORD="$(cat /run/secrets/submission_db_password)"
psql --no-psqlrc --host=postgres --username=teman_admin --dbname=teman_dinamis --set=ON_ERROR_STOP=1 --file=/migrations/001_activation.sql

psql --no-psqlrc --host=postgres --username=teman_admin --dbname=teman_dinamis --set=ON_ERROR_STOP=1 --file=/migrations/002_intake.sql

psql --no-psqlrc --host=postgres --username=teman_admin --dbname=teman_dinamis --set=ON_ERROR_STOP=1 --file=/migrations/003_results.sql
exec psql --no-psqlrc --host=postgres --username=teman_admin --dbname=teman_dinamis --set=ON_ERROR_STOP=1 --file=/migrations/004_form_deletions.sql --file=/migrations/005_attachment_assets.sql --file=/migrations/006_restrict_gate_deletion.sql --file=/migrations/007_short_links.sql --file=/migrations/008_asset_reads.sql --file=/migrations/009_participant_access.sql --file=/migrations/010_response_delivery.sql --file=/migrations/011_pdp_consent.sql --file=/migrations/012_pdp_encryption_retention.sql --file=/migrations/013_pdp_outbox_events.sql --file=/migrations/014_pdp_purge_policy.sql --file=/migrations/015_pdp_purge_select_policies.sql --file=/migrations/016_quiz_attempts_and_regrade.sql --file=/migrations/017_export_jobs.sql --file=/migrations/018_certificates_and_connectors.sql --file=/migrations/019_certificate_verify_policy.sql --file=/migrations/020_indexable_forms.sql --file=/migrations/021_participant_identity.sql
