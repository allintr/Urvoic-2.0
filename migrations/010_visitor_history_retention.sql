BEGIN;

ALTER TABLE public.visitor_log ADD COLUMN IF NOT EXISTS decision_at timestamp without time zone;

CREATE INDEX IF NOT EXISTS idx_urvoic_visitor_history_expiry ON public.visitor_log
    ((CASE
        WHEN status IN ('inside', 'exited') OR guard_check_in_time IS NOT NULL OR entry_time IS NOT NULL
            THEN COALESCE(guard_check_in_time, entry_time, guard_check_out_time, exit_time, created_at)
        WHEN status IN ('denied', 'rejected') OR permission_status IN ('denied', 'rejected')
            THEN COALESCE(decision_at, created_at)
        ELSE NULL
    END), id);

CREATE OR REPLACE FUNCTION public.urvoic_purge_visitor_history(batch_size integer DEFAULT 1000)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE removed integer;
BEGIN
    IF NOT pg_try_advisory_xact_lock(1783310462) THEN
        RETURN 0;
    END IF;

    WITH expired AS (
        SELECT id
        FROM public.visitor_log
        WHERE (CASE
            WHEN status IN ('inside', 'exited') OR guard_check_in_time IS NOT NULL OR entry_time IS NOT NULL
                THEN COALESCE(guard_check_in_time, entry_time, guard_check_out_time, exit_time, created_at)
            WHEN status IN ('denied', 'rejected') OR permission_status IN ('denied', 'rejected')
                THEN COALESCE(decision_at, created_at)
            ELSE NULL
        END) <= ((now() AT TIME ZONE 'UTC') - interval '24 hours')
        ORDER BY id
        LIMIT least(5000, greatest(1, batch_size))
        FOR UPDATE SKIP LOCKED
    ), deleted_visits AS (
        DELETE FROM public.visitor_log v USING expired e WHERE v.id = e.id RETURNING v.id
    ), deleted_notifications AS (
        DELETE FROM public.notification n USING deleted_visits v
        WHERE n.related_id = v.id AND n.notification_type IN ('visitor_permission', 'visitor_arrival')
        RETURNING n.id
    )
    SELECT count(*) INTO removed FROM deleted_visits;

    RETURN removed;
END
$function$;
REVOKE EXECUTE ON FUNCTION public.urvoic_purge_visitor_history(integer) FROM PUBLIC;

DO $cron$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            PERFORM cron.schedule('urvoic-visitor-history-retention', '*/5 * * * *',
                                  'SELECT public.urvoic_purge_visitor_history(1000)');
        EXCEPTION WHEN insufficient_privilege OR undefined_function THEN
            RAISE NOTICE 'Urvoic visitor history uses its application cleanup fallback; pg_cron could not be configured';
        END;
    END IF;
END
$cron$;

INSERT INTO public.urvoic_schema_migration(version) VALUES (10) ON CONFLICT DO NOTHING;
COMMIT;
