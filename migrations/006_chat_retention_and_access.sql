BEGIN;

CREATE TABLE IF NOT EXISTS public.chat_group_access (
    group_id integer NOT NULL REFERENCES public.chat_group(id) ON DELETE CASCADE,
    user_id integer NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
    status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
    requested_at timestamp without time zone NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'),
    decided_at timestamp without time zone,
    PRIMARY KEY (group_id, user_id)
);
ALTER TABLE public.chat_group_access ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_urvoic_chat_message_expiry ON public.chat_message (created_at, id);
CREATE INDEX IF NOT EXISTS idx_urvoic_chat_message_recent ON public.chat_message (group_id, created_at DESC, id DESC);

CREATE OR REPLACE FUNCTION public.urvoic_purge_chat_messages(batch_size integer DEFAULT 5000)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE removed integer;
BEGIN
    IF NOT pg_try_advisory_xact_lock(1783310461) THEN
        RETURN 0;
    END IF;
    WITH expired AS (
        SELECT id
        FROM public.chat_message
        WHERE created_at <= ((now() AT TIME ZONE 'UTC') - interval '7 days')
        ORDER BY created_at, id
        LIMIT least(5000, greatest(1, batch_size))
    )
    DELETE FROM public.chat_message USING expired
    WHERE public.chat_message.id = expired.id;
    GET DIAGNOSTICS removed = ROW_COUNT;
    RETURN removed;
END
$function$;
REVOKE EXECUTE ON FUNCTION public.urvoic_purge_chat_messages(integer) FROM PUBLIC;

DO $cron$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            PERFORM cron.schedule('urvoic-chat-message-retention', '*/15 * * * *',
                                  'SELECT public.urvoic_purge_chat_messages(5000)');
        EXCEPTION WHEN insufficient_privilege OR undefined_function THEN
            RAISE NOTICE 'Urvoic chat uses its application cleanup fallback; pg_cron could not be configured';
        END;
    END IF;
END
$cron$;

INSERT INTO public.urvoic_schema_migration (version) VALUES (6) ON CONFLICT (version) DO NOTHING;
COMMIT;
