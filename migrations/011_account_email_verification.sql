BEGIN;
ALTER TABLE public."user"
    ADD COLUMN IF NOT EXISTS email_verification_required boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS email_verified_at timestamp without time zone,
    ADD COLUMN IF NOT EXISTS email_verification_sent_at timestamp without time zone,
    ADD COLUMN IF NOT EXISTS auth_session_nonce varchar(50);
INSERT INTO public.urvoic_schema_migration(version) VALUES (11) ON CONFLICT DO NOTHING;
COMMIT;
