import os
import re


def post_worker_init(worker):
    """Set the platform password during the operator's one-time reset."""
    password_hash = os.environ.pop("URVOIC_SUPER_ADMIN_RESET_HASH", "")
    if not password_hash:
        return
    if not re.fullmatch(r"scrypt:32768:8:1\$[A-Za-z0-9]{16}\$[0-9a-f]{128}", password_hash):
        raise RuntimeError("Invalid Urvoic platform password hash")

    from app import User, app, db

    with app.app_context():
        account = User.query.filter_by(role="super_admin").with_for_update().one_or_none()
        if account is None:
            account = User(
                email="super-admin@urvoic.invalid",
                full_name="Urvoic Super Admin",
                phone="",
                user_type="super_admin",
                role="super_admin",
                is_approved=True,
            )
            db.session.add(account)
        account.password_hash = password_hash
        account.is_approved = True
        db.session.commit()
    worker.log.info("Urvoic Super Admin password set")
