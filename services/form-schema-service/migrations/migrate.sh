#!/bin/sh
set -eu
export PGPASSWORD="$(cat /run/secrets/postgres_password)"
export FORM_DB_PASSWORD="$(cat /run/secrets/form_db_password)"
exec psql --no-psqlrc --host=postgres --username=teman_admin --dbname=teman_dinamis \
    --set=ON_ERROR_STOP=1 --file=/migrations/001_drafts.sql --file=/migrations/002_multi_fields.sql \
    --file=/migrations/003_publication.sql --file=/migrations/004_legacy_workflow.sql \
    --file=/migrations/005_draft_access.sql --file=/migrations/006_owner_publication.sql \
    --file=/migrations/007_manage_access.sql --file=/migrations/008_collection_preferences.sql \
    --file=/migrations/009_templates_organization.sql --file=/migrations/010_editor_revision_restore.sql \
    --file=/migrations/011_template_layout.sql --file=/migrations/012_private_quiz.sql \
    --file=/migrations/013_activation_lookup.sql --file=/migrations/014_delete_empty_form.sql \
    --file=/migrations/015_editor_media.sql --file=/migrations/016_question_bank.sql \
    --file=/migrations/017_organization_forms.sql --file=/migrations/018_collection_search_unicode.sql \
    --file=/migrations/019_organization_form_preview.sql --file=/migrations/020_collection_branch_summary.sql
