"""Apply Urvoic's additive SQL revisions before a hosted worker starts."""

from pathlib import Path


def apply_release_migrations(engine):
    if engine.dialect.name != "postgresql":
        raise RuntimeError("Urvoic release migrations require PostgreSQL")

    migration_dir = Path(__file__).parent / "migrations"
    scripts = sorted(migration_dir.glob("[0-9][0-9][0-9]_*.sql"))
    if not scripts:
        raise RuntimeError("Urvoic release migration files are missing")

    with engine.begin() as connection:
        connection.exec_driver_sql("SET LOCAL lock_timeout = '5s'")
        connection.exec_driver_sql("SET LOCAL statement_timeout = '45s'")
        connection.exec_driver_sql("SELECT pg_advisory_xact_lock(1783310460)")
        baseline = connection.exec_driver_sql(
            """SELECT to_regclass('public."user"') IS NOT NULL
                  AND to_regclass('public.society') IS NOT NULL
                  AND to_regclass('public.payment') IS NOT NULL
                  AND to_regclass('public.maintenance_request') IS NOT NULL
                  AND to_regclass('public.earnings') IS NOT NULL
                  AND to_regclass('public.review') IS NOT NULL"""
        ).scalar_one()
        if not baseline:
            raise RuntimeError("The configured database is missing Urvoic's baseline schema")

        has_ledger = connection.exec_driver_sql(
            "SELECT to_regclass('public.urvoic_schema_migration') IS NOT NULL"
        ).scalar_one()
        installed = set(connection.exec_driver_sql(
            "SELECT version FROM public.urvoic_schema_migration"
        ).scalars()) if has_ledger else set()

        for path in scripts:
            version = int(path.name.split("_", 1)[0])
            if version in installed:
                continue
            script = path.read_text(encoding="utf-8").strip()
            if not script.startswith("BEGIN;") or not script.endswith("COMMIT;"):
                raise RuntimeError(f"Invalid transaction wrapper in {path.name}")
            connection.exec_driver_sql(script.removeprefix("BEGIN;").removesuffix("COMMIT;"))
            print(f"Applied Urvoic migration {version:03d}", flush=True)
