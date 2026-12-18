-- Fase P2.1 (ADR-0006): Enkripsi tingkat kolom AES-256-GCM, masking tersimpan,
-- dan Blind Index HMAC-SHA256 untuk NIP (employee_id) & kontak kerja (phone)
-- pada iam.account_profiles dengan kunci terpisah dari kunci MFA.

ALTER TABLE iam.account_profiles
    ADD COLUMN IF NOT EXISTS employee_id_enc text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS employee_id_masked text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS employee_id_blind text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS phone_enc text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS phone_masked text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS phone_blind text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS account_profiles_employee_blind_idx
    ON iam.account_profiles (employee_id_blind)
    WHERE employee_id_blind <> '';

CREATE INDEX IF NOT EXISTS account_profiles_phone_blind_idx
    ON iam.account_profiles (phone_blind)
    WHERE phone_blind <> '';
