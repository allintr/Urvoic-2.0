BEGIN;
CREATE TABLE IF NOT EXISTS public.payment_proof (
    payment_id INTEGER PRIMARY KEY REFERENCES public.payment(id) ON DELETE CASCADE,
    photo TEXT NOT NULL,
    note VARCHAR(500) NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL CHECK (status IN ('submitted', 'approved', 'rejected')),
    submitted_at TIMESTAMP NOT NULL,
    reviewed_at TIMESTAMP,
    reviewer_id INTEGER REFERENCES public."user"(id) ON DELETE SET NULL,
    review_note VARCHAR(500) NOT NULL DEFAULT ''
);
ALTER TABLE public.payment_proof ENABLE ROW LEVEL SECURITY;
INSERT INTO public.urvoic_schema_migration(version) VALUES (8) ON CONFLICT DO NOTHING;
COMMIT;
