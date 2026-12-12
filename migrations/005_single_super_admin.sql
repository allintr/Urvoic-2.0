BEGIN;
CREATE UNIQUE INDEX uq_user_single_super_admin ON "user" ((1)) WHERE role = 'super_admin';
INSERT INTO urvoic_schema_migration(version) VALUES (5) ON CONFLICT DO NOTHING;
COMMIT;
