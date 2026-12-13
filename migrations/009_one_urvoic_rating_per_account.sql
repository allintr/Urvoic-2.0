BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS uq_activity_urvoic_rating_once
    ON public.activity_log(user_id) WHERE action = 'Urvoic Rating';
INSERT INTO public.urvoic_schema_migration(version) VALUES (9) ON CONFLICT DO NOTHING;
COMMIT;
