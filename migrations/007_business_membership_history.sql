BEGIN;

CREATE TABLE IF NOT EXISTS public.business_membership_event (
    id SERIAL PRIMARY KEY,
    business_id integer REFERENCES public."user"(id) ON DELETE SET NULL,
    society_id integer REFERENCES public.society(id) ON DELETE SET NULL,
    actor_id integer REFERENCES public."user"(id) ON DELETE SET NULL,
    business_name varchar(200) NOT NULL,
    society_name varchar(200) NOT NULL,
    event_type varchar(16) NOT NULL CHECK (event_type IN ('assigned', 'revoked', 'restored')),
    created_at timestamp without time zone NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')
);
ALTER TABLE public.business_membership_event ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.business_membership_event FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.business_membership_event_id_seq FROM PUBLIC;
DO $roles$
DECLARE target text;
BEGIN
    FOR target IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE 'REVOKE ALL ON TABLE public.business_membership_event FROM ' || quote_ident(target);
        EXECUTE 'REVOKE ALL ON SEQUENCE public.business_membership_event_id_seq FROM ' || quote_ident(target);
    END LOOP;
END
$roles$;

CREATE INDEX IF NOT EXISTS idx_business_membership_event_pair ON public.business_membership_event
    (business_id, society_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_business_membership_event_recent ON public.business_membership_event
    (created_at DESC, id DESC);
INSERT INTO public.urvoic_schema_migration (version) VALUES (7) ON CONFLICT (version) DO NOTHING;

COMMIT;
