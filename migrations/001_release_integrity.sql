BEGIN;

-- Reject ambiguous legacy names before backfilling user memberships.
CREATE UNIQUE INDEX IF NOT EXISTS uq_society_normalized_name
    ON society (lower(trim(name)));

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS society_id INTEGER
    CONSTRAINT fk_user_society REFERENCES society(id);

UPDATE "user" AS member
SET society_id = society.id
FROM society
WHERE member.society_id IS NULL
  AND member.user_type <> 'business'
  AND member.society_name = society.name;

CREATE TABLE IF NOT EXISTS google_identity (
    subject VARCHAR(255) PRIMARY KEY,
    user_id INTEGER UNIQUE NOT NULL REFERENCES "user"(id)
);
CREATE TABLE IF NOT EXISTS profile_details (
    user_id INTEGER PRIMARY KEY REFERENCES "user"(id),
    bio VARCHAR(500) NOT NULL DEFAULT '',
    gender VARCHAR(50) NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS payment_checkout (
    payment_id INTEGER PRIMARY KEY REFERENCES payment(id),
    order_id VARCHAR(80) UNIQUE NOT NULL,
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    gateway_payment_id VARCHAR(80) UNIQUE
);
ALTER TABLE earnings ADD COLUMN IF NOT EXISTS payment_id INTEGER REFERENCES payment(id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_earnings_payment ON earnings(payment_id);

ALTER TABLE google_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_checkout ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS urvoic_schema_migration (
    version INTEGER PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE urvoic_schema_migration ENABLE ROW LEVEL SECURITY;
INSERT INTO urvoic_schema_migration(version) VALUES (1) ON CONFLICT DO NOTHING;

COMMIT;
