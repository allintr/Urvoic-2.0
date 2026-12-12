BEGIN;
CREATE TABLE IF NOT EXISTS announcement_receipt (
    announcement_id INTEGER NOT NULL REFERENCES announcement(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (announcement_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_announcement_receipt_user ON announcement_receipt(user_id);
ALTER TABLE announcement_receipt ENABLE ROW LEVEL SECURITY;
INSERT INTO urvoic_schema_migration(version) VALUES (3) ON CONFLICT DO NOTHING;
COMMIT;
