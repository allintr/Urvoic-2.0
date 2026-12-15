from flask import Flask, render_template, request, jsonify, session, redirect, url_for, send_file
from flask_sqlalchemy import SQLAlchemy
from flask_login import LoginManager, UserMixin, login_user, logout_user, login_required, current_user
from flask_cors import CORS
from flask_socketio import SocketIO, emit, join_room, leave_room
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.middleware.proxy_fix import ProxyFix
import os
import secrets
from threading import Lock
from time import monotonic
import hashlib
import hmac
import requests
from decimal import Decimal, InvalidOperation
import math
import re
import click
from datetime import timezone
from sqlalchemy import case, func, inspect, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import deferred
import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import quote, quote_plus, urlsplit
from dotenv import load_dotenv
from itsdangerous import BadData, URLSafeTimedSerializer
from media_storage import MediaStorageError, delete_photo, read_photo, store_photo
from datetime import timedelta, datetime
from io import BytesIO
from PIL import Image, UnidentifiedImageError
import json
import base64

# Load environment variables from .env file
load_dotenv()

# Check for Supabase credentials first, then fall back to DATABASE_URL
USER = os.getenv("user")
PASSWORD = os.getenv("password")
HOST = os.getenv("host")
PORT = os.getenv("DB_PORT") or os.getenv("port")
DBNAME = os.getenv("dbname")

if USER and PASSWORD and HOST and PORT and DBNAME:
    DATABASE_URL = f"postgresql+psycopg2://{USER}:{quote_plus(PASSWORD)}@{HOST}:{PORT}/{DBNAME}?sslmode=require"
    print('Supabase database configured')
elif os.getenv("DATABASE_URL"):
    DATABASE_URL = os.getenv("DATABASE_URL")
    if DATABASE_URL.startswith("postgres://"):
        DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)
    print('PostgreSQL database configured')
else:
    print('Using SQLite placeholder')
    DATABASE_URL = 'sqlite:///urvoic.db'

IS_RENDER = os.environ.get('RENDER') == 'true'
IS_PRODUCTION = IS_RENDER or os.environ.get('APP_ENV') == 'production'

if IS_PRODUCTION and DATABASE_URL.startswith('sqlite'):
    raise RuntimeError('PostgreSQL configuration is required in production')

app = Flask(__name__)

app.wsgi_app = ProxyFix(
    app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1
)

_secret_key = os.environ.get('SECRET_KEY')
if not _secret_key:
    if IS_PRODUCTION:
        raise RuntimeError('SECRET_KEY is required in production')
    print('generating ephemeral key')
    _secret_key = secrets.token_hex(32)

app.config.update(
    SECRET_KEY=_secret_key,
    # A concurrent dashboard GET must not refresh a cookie after sign-out.
    SESSION_REFRESH_EACH_REQUEST=False,
    SESSION_COOKIE_SAMESITE='Lax',
    REMEMBER_COOKIE_SAMESITE='Lax',
    SESSION_COOKIE_SECURE=IS_PRODUCTION,
    REMEMBER_COOKIE_SECURE=IS_PRODUCTION,
    REMEMBER_COOKIE_HTTPONLY=True,
    MAX_CONTENT_LENGTH=3 * 1024 * 1024,
)
app.config['SQLALCHEMY_DATABASE_URI'] = DATABASE_URL
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
if not DATABASE_URL.startswith('sqlite'):
    app.config['SQLALCHEMY_POOL_SIZE'] = 5
    app.config['SQLALCHEMY_MAX_OVERFLOW'] = 5
app.config['PERMANENT_SESSION_LIFETIME'] = timedelta(days=7)
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0

@app.after_request
def add_header(response):
    response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers.setdefault('Referrer-Policy', 'strict-origin-when-cross-origin')
    return response

_raw_origins = os.environ.get('ALLOWED_ORIGINS', 'http://localhost:5000,http://127.0.0.1:5000')
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(',') if o.strip()]

db = SQLAlchemy(app)
CORS(app, origins=ALLOWED_ORIGINS, supports_credentials=True)
socketio = SocketIO(app, async_mode='threading')
login_manager = LoginManager()
login_manager.init_app(app)
login_manager.login_view = 'index'

_UNAPPROVED_EXEMPT_PATHS = {
    '/api/login',
    '/api/signup',
    '/api/logout',
    '/api/forgot-password',
    '/api/reset-password',
    '/api/resend-verification',
    '/api/register-society',
    '/api/societies',
}


@app.before_request
def enforce_approved_account():
    if request.path.startswith('/api/') and request.method not in ('GET', 'HEAD', 'OPTIONS'):
        origin = request.headers.get('Origin')
        if origin and origin != request.host_url.rstrip('/') and origin not in ALLOWED_ORIGINS:
            return jsonify({'success': False, 'message': 'Invalid request origin'}), 403
        if request.is_json and not isinstance(request.get_json(silent=True), dict):
            return jsonify({'success': False, 'message': 'Expected a JSON object'}), 400
    if current_user.is_authenticated and current_user.society_id is not None:
        society = db.session.get(Society, current_user.society_id)
        if not society or society.name != current_user.society_name:
            logout_user()
            return jsonify({'success': False, 'message': 'Society membership needs review'}), 403
    if current_user.is_authenticated and not account_email_ready(current_user):
        logout_user()
        if request.path.startswith('/api/'):
            return jsonify({'success': False, 'message': 'Verify your email before signing in', 'verification_required': True}), 403
        if request.path.startswith('/dashboard/'):
            return redirect('/?verify=1')
    if current_user.is_authenticated and not current_user.is_approved:
        if request.path.startswith('/api/') and request.path not in _UNAPPROVED_EXEMPT_PATHS:
            return jsonify({'success': False, 'message': 'Account pending admin approval'}), 403


@login_manager.unauthorized_handler
def handle_unauthorized():
    if request.path.startswith('/api/'):
        return jsonify({'success': False, 'message': 'Please log in again'}), 401
    return redirect(url_for('index'))


@app.errorhandler(KeyError)
def handle_missing_field(error):
    if request.path.startswith('/api/'):
        return jsonify({'success': False, 'message': f'Missing required field: {error.args[0]}'}), 400
    return 'Server error', 500


def find_society(name):
    if not isinstance(name, str) or not name.strip():
        return None
    return Society.query.filter(func.lower(func.trim(Society.name)) == name.strip().lower()).first()


def api_timestamp(value):
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


SOCIETY_IST = timezone(timedelta(hours=5, minutes=30), 'IST')


def society_today():
    return datetime.now(SOCIETY_IST).date().isoformat()


def shift_time_utc(value):
    if not isinstance(value, str) or not re.fullmatch(
        r'\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})?', value
    ):
        raise ValueError('invalid shift time')
    stamp = datetime.fromisoformat(value)
    if stamp.tzinfo is None:
        # The shift form uses datetime-local and explicitly asks for IST.
        stamp = stamp.replace(tzinfo=SOCIETY_IST)
    return stamp.astimezone(timezone.utc).replace(tzinfo=None)


VISITOR_HISTORY_HOURS = 24
VISITOR_NOTICE_TYPES = ('visitor_permission', 'visitor_arrival')
_visitor_cleanup_lock = Lock()
_visitor_cleanup_next = 0.0


def visitor_history_cutoff():
    return datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=VISITOR_HISTORY_HOURS)


def visitor_history_timestamp():
    return case(
        (db.or_(VisitorLog.status.in_(('inside', 'exited')), VisitorLog.guard_check_in_time.is_not(None),
                VisitorLog.entry_time.is_not(None)),
         func.coalesce(VisitorLog.guard_check_in_time, VisitorLog.entry_time, VisitorLog.guard_check_out_time,
                       VisitorLog.exit_time, VisitorLog.created_at)),
        (db.or_(VisitorLog.status.in_(('denied', 'rejected')), VisitorLog.permission_status.in_(('denied', 'rejected'))),
         func.coalesce(VisitorLog.decision_at, VisitorLog.created_at))
    )


def retained_visitors():
    stamp = visitor_history_timestamp()
    return VisitorLog.query.filter(db.or_(stamp.is_(None), stamp > visitor_history_cutoff()))


def visitor_history_expired(visitor):
    if visitor.status in ('inside', 'exited') or visitor.guard_check_in_time or visitor.entry_time:
        stamp = (visitor.guard_check_in_time or visitor.entry_time or visitor.guard_check_out_time
                 or visitor.exit_time or visitor.created_at)
    elif (visitor.status in ('denied', 'rejected') or visitor.permission_status in ('denied', 'rejected')):
        stamp = visitor.decision_at or visitor.created_at
    else:
        stamp = None
    return bool(stamp and stamp <= visitor_history_cutoff())


def purge_expired_visitor_history(batch_size=1000):
    batch = max(1, min(5000, int(batch_size)))
    if db.engine.dialect.name == 'postgresql':
        count = db.session.execute(text('SELECT public.urvoic_purge_visitor_history(:batch)'), {'batch': batch}).scalar_one()
    else:
        ids = [row[0] for row in db.session.query(VisitorLog.id).filter(
            visitor_history_timestamp() <= visitor_history_cutoff()
        ).order_by(VisitorLog.id).limit(batch).all()]
        if not ids:
            return 0
        Notification.query.filter(Notification.notification_type.in_(VISITOR_NOTICE_TYPES),
                                  Notification.related_id.in_(ids)).delete(synchronize_session=False)
        count = VisitorLog.query.filter(VisitorLog.id.in_(ids)).delete(synchronize_session=False)
    db.session.commit()
    return count


@app.before_request
def schedule_visitor_history_sweep():
    global _visitor_cleanup_next
    if app.testing or not request.path.startswith(('/dashboard/', '/api/visitor', '/api/notifications')):
        return
    if not current_user.is_authenticated or not current_user.is_approved:
        return
    with _visitor_cleanup_lock:
        now = monotonic()
        if now < _visitor_cleanup_next:
            return
        first_sweep = _visitor_cleanup_next == 0.0
        _visitor_cleanup_next = now + 300

    def sweep():
        with app.app_context():
            try:
                removed = 0
                # Clear the existing backlog in bounded batches; later sweeps handle any overflow.
                for _ in range(10):
                    count = purge_expired_visitor_history(1000)
                    removed += count
                    if count < 1000:
                        break
                if first_sweep or removed:
                    print(f'Urvoic visitor retention sweep: {removed} expired visits removed', flush=True)
            except SQLAlchemyError:
                db.session.rollback()
                app.logger.exception('Urvoic visitor history retention sweep failed')
    socketio.start_background_task(sweep)


def can_view_visitor(visitor):
    if (not visitor or not visitor.society_name or visitor.society_name != current_user.society_name
            or visitor_history_expired(visitor)):
        return False
    return (current_user.role == 'admin' or is_guard_user(current_user)
            or (is_household_user(current_user)
                and (visitor.flat_number or '').strip().upper() == (current_user.flat_number or '').strip().upper()
                and (visitor.guard_id is None or visitor.is_pre_approved or visitor.resident_id == current_user.id)))


def can_enter_visitor(visitor):
    if visitor.entry_time and visitor.guard_check_in_time:
        return False
    if visitor.status in ('inside', 'exited', 'denied', 'rejected'):
        return False
    if visitor.permission_status not in ('allowed', 'approved', 'pre-approved'):
        return False
    return not visitor.expected_date or visitor.expected_date == society_today()


def check_in_visitor(visitor_id):
    if not is_guard_user(current_user):
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    visitor = db.session.get(VisitorLog, visitor_id, with_for_update=True)
    if not can_view_visitor(visitor):
        return jsonify({'success': False, 'message': 'Visitor not found'}), 404
    if not can_enter_visitor(visitor):
        return jsonify({'success': False, 'message': 'Visitor does not have an active entry approval'}), 409
    now = datetime.utcnow()
    updated = VisitorLog.query.filter_by(id=visitor.id, status=visitor.status,
        permission_status=visitor.permission_status, guard_check_in_time=None).update({
            'entry_time': now, 'guard_check_in_time': now, 'status': 'inside',
            'guard_id': current_user.id, 'guard_name': current_user.full_name,
        }, synchronize_session='fetch')
    if not updated:
        db.session.rollback()
        return jsonify({'success': False, 'message': 'Visitor entry has already changed'}), 409
    if visitor.resident_id:
        db.session.add(Notification(
            user_id=visitor.resident_id, title='Visitor Arrived',
            message=f'{visitor.visitor_name} has been checked in at the gate.',
            notification_type='visitor_arrival', society_name=visitor.society_name, related_id=visitor.id,
        ))
    db.session.commit()
    log_activity('Visitor Entry', f'Checked in visitor for flat {visitor.flat_number}', current_user)
    socketio.emit('visitor_update', {'visitor_id': visitor_id, 'status': 'inside'},
                  room=f'society_{visitor.society_name}')
    if visitor.resident_id:
        socketio.emit('visitor_arrived', {'visitor_id': visitor_id, 'visitor_name': visitor.visitor_name,
            'message': 'Your visitor has been checked in.'}, room=f'user_{visitor.resident_id}')
    return jsonify({'success': True, 'message': 'Visitor checked in'})


def check_out_visitor(visitor_id):
    if not is_guard_user(current_user):
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    visitor = db.session.get(VisitorLog, visitor_id, with_for_update=True)
    if not can_view_visitor(visitor):
        return jsonify({'success': False, 'message': 'Visitor not found'}), 404
    now = datetime.utcnow()
    updated = VisitorLog.query.filter_by(id=visitor.id, status='inside').update({
        'exit_time': now, 'guard_check_out_time': now, 'status': 'exited',
    }, synchronize_session='fetch')
    if not updated:
        db.session.rollback()
        return jsonify({'success': False, 'message': 'Visitor is not checked in'}), 409
    db.session.commit()
    socketio.emit('visitor_update', {'visitor_id': visitor_id, 'status': 'exited'},
                  room=f'society_{visitor.society_name}')
    return jsonify({'success': True, 'message': 'Visitor checked out'})


def is_household_user(user):
    return user.user_type == 'resident' and user.role in ('resident', 'admin')


def can_view_request(item):
    if not item:
        return False
    if item.created_by_id == current_user.id or item.assigned_business_id == current_user.id:
        return True
    return bool(item.society_name and item.society_name == current_user.society_name
                and (current_user.role == 'admin' or (item.is_public and is_household_user(current_user))))


def parse_amount(value):
    try:
        amount = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return amount if math.isfinite(amount) and 0 < amount <= 21474836.47 else None


def is_guard_user(user):
    return bool(user and (user.role == 'guard' or user.user_type == 'guard'))


def business_serves_society(business, society_name):
    return bool(business and business.user_type == 'business' and business.is_approved
        and society_name and BusinessSociety.query.filter_by(
            business_id=business.id, society_name=society_name
        ).first())


def valid_account_email(email):
    return isinstance(email, str) and len(email) <= 120 and bool(re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email))


def public_account_url(path):
    base = os.environ.get('URVOIC_PUBLIC_BASE_URL', 'https://urvoic-2-0.onrender.com').strip().rstrip('/')
    url = urlsplit(base)
    if (url.scheme != 'https' or not url.hostname or url.username or url.password
            or url.path or url.query or url.fragment):
        raise ValueError('URVOIC_PUBLIC_BASE_URL must be an HTTPS origin')
    return base + path


def auth_mail_settings():
    api_key = os.environ.get('RESEND_API_KEY', '').strip()
    sender = os.environ.get('URVOIC_EMAIL_FROM', '').strip()
    if api_key and sender:
        return 'resend', (api_key, sender)
    host, user, password = (os.environ.get(key) for key in ('SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD'))
    if not all((host, user, password)):
        return None
    try:
        port = int(os.environ.get('SMTP_PORT', '587'))
    except ValueError:
        return None
    if IS_RENDER and port in (25, 465, 587) and os.environ.get('URVOIC_ALLOW_STANDARD_SMTP', '').lower() != 'true':
        return None
    return 'smtp', (host, port, user, password, sender or os.environ.get('SMTP_FROM') or user)


def send_account_email(to_email, subject, body):
    settings = auth_mail_settings()
    if not settings:
        return 'not_configured'
    provider, options = settings
    try:
        if provider == 'resend':
            api_key, sender = options
            response = requests.post('https://api.resend.com/emails',
                headers={'Authorization': f'Bearer {api_key}'},
                json={'from': sender, 'to': [to_email], 'subject': subject, 'text': body}, timeout=8)
            response.raise_for_status()
            if not response.json().get('id'):
                raise ValueError('No provider receipt')
        else:
            host, port, user, password, sender = options
            message = EmailMessage()
            message['Subject'] = subject
            message['From'] = sender
            message['To'] = to_email
            message.set_content(body)
            context = ssl.create_default_context()
            connection = smtplib.SMTP_SSL(host, port, timeout=8, context=context) if port == 465 else smtplib.SMTP(host, port, timeout=8)
            with connection as server:
                if port != 465:
                    server.starttls(context=context)
                server.login(user, password)
                refused = server.send_message(message)
                if isinstance(refused, dict) and refused:
                    raise ValueError('Recipient not accepted')
    except (requests.RequestException, OSError, ValueError, AttributeError):
        app.logger.warning('Urvoic account email provider did not accept the message')
        return 'failed'
    return 'sent'


def send_password_reset_email(to_email, token):
    link = public_account_url('/?reset=1#recovery=' + quote(token, safe=''))
    return send_account_email(to_email, 'Reset your Urvoic password',
        f'Open this link within one hour to reset your Urvoic password:\n\n{link}\n\n'
        f'You can also paste this reset code on Urvoic: {token}\n\n'
        'If you did not ask to reset your password, ignore this message.') == 'sent'


def signup_email_verification_enabled():
    return os.environ.get('SIGNUP_EMAIL_VERIFICATION_ENABLED', '').lower() == 'true'


def account_email_ready(user):
    return not user.email_verification_required or user.email_verified_at is not None


def eligible_verified_email():
    return db.or_(User.email_verification_required.is_(False), User.email_verified_at.is_not(None))


def verification_serializer():
    return URLSafeTimedSerializer(app.secret_key, salt='urvoic-signup-email-v1')


def email_verification_binding(user):
    # Do not put the address or password hash directly into the public token.
    return hashlib.sha256(f'{user.email.lower()}\0{user.password_hash}'.encode()).hexdigest()


def send_signup_verification(user):
    token = verification_serializer().dumps({'uid': user.id, 'bind': email_verification_binding(user)})
    try:
        link = public_account_url('/verify-email#verification=' + quote(token, safe=''))
    except ValueError:
        app.logger.warning('Urvoic verification email origin is misconfigured')
        return 'not_configured'
    return send_account_email(user.email, 'Verify your Urvoic email',
        f'Open this link within 24 hours and confirm your email address:\n\n{link}\n\n'
        'If your account requires Admin approval, that is separate from email verification. '
        'If you did not sign up for Urvoic, ignore this message.')


def signup_verification_message(user, needs_approval):
    status = send_signup_verification(user)
    if status == 'sent':
        message = 'Check your inbox for the Urvoic verification link.'
    else:
        message = 'Your account was saved, but the verification email could not be sent. Try resending it shortly.'
    return jsonify({'success': True, 'requires_approval': needs_approval, 'verification_required': True,
                    'verification_email_status': status, 'message': message})


def prepare_photo(value, max_size=(1280, 1280)):
    if not value:
        return None
    if not isinstance(value, str) or not value.startswith('data:image/') or ';base64,' not in value:
        raise ValueError('Choose a valid PNG, JPEG or WebP image')
    try:
        raw = base64.b64decode(value.split(',', 1)[1], validate=True)
        if len(raw) > 2 * 1024 * 1024:
            raise ValueError('Choose an image under 2 MB')
        with Image.open(BytesIO(raw)) as image:
            if image.format not in ('JPEG', 'PNG', 'WEBP') or image.width * image.height > 12_000_000:
                raise ValueError('Unsupported image')
            clean = image.convert('RGB')
            clean.thumbnail(max_size)
            output = BytesIO()
            clean.save(output, format='JPEG', quality=85)
            return 'data:image/jpeg;base64,' + base64.b64encode(output.getvalue()).decode('ascii')
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError('Choose a valid PNG, JPEG or WebP image') from exc


@app.errorhandler(MediaStorageError)
def media_storage_error(error):
    app.logger.warning('%s', error)
    return jsonify({'success': False, 'message': 'Photo storage is temporarily unavailable'}), 503


def image_response(value):
    if value and value.startswith('data:image/jpeg;base64,'):
        photo_bytes = base64.b64decode(value.split(',', 1)[1])
    else:
        photo_bytes = read_photo(value) if value else None
    if photo_bytes is None:
        response = jsonify({'success': False, 'message': 'Image not found'})
        response.status_code = 404
        return response
    response = send_file(BytesIO(photo_bytes), mimetype='image/jpeg')
    response.cache_control.private = True
    response.cache_control.no_store = True
    return response


def remove_stored_photo(reference):
    try:
        delete_photo(reference)
    except MediaStorageError as error:
        app.logger.warning('%s after removing the Urvoic photo reference', error)


def profile_photo_url(photo):
    if photo and photo.startswith('r2:'):
        return url_for('get_profile_photo')
    return photo


@app.context_processor
def inject_current_user_id():
    if current_user.is_authenticated:
        return {'current_user_id': current_user.id}
    return {'current_user_id': None}


class User(UserMixin, db.Model):
    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(200), nullable=False)
    full_name = db.Column(db.String(100), nullable=False)
    phone = db.Column(db.String(20), nullable=False)
    user_type = db.Column(db.String(20), nullable=False)
    role = db.Column(db.String(20))
    is_main_admin = db.Column(db.Boolean, default=False)
    is_approved = db.Column(db.Boolean, default=False)
    email_verification_required = db.Column(db.Boolean, nullable=False, default=False, server_default=db.false())
    email_verified_at = db.Column(db.DateTime)
    email_verification_sent_at = db.Column(db.DateTime)
    auth_session_nonce = db.Column(db.String(50))
    society_name = db.Column(db.String(200))
    society_id = db.Column(db.Integer, db.ForeignKey('society.id', use_alter=True, name='fk_user_society'))
    flat_number = db.Column(db.String(50))
    business_name = db.Column(db.String(200))
    business_category = db.Column(db.String(100))
    business_description = db.Column(db.Text)
    business_address = db.Column(db.String(500))
    profile_photo = db.Column(db.Text)
    in_out_status = db.Column(db.String(10), default='out')
    __table_args__ = (
        db.Index('uq_user_single_super_admin', text('(1)'), unique=True,
                 postgresql_where=(role == 'super_admin'), sqlite_where=(role == 'super_admin')),
    )

    def get_id(self):
        return f'{self.id}:{self.auth_session_nonce}' if self.auth_session_nonce else str(self.id)

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password):
        return check_password_hash(self.password_hash, password)


class GoogleIdentity(db.Model):
    subject = db.Column(db.String(255), primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), unique=True, nullable=False)


class ProfileDetails(db.Model):
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), primary_key=True)
    bio = db.Column(db.String(500), nullable=False, default='')
    gender = db.Column(db.String(50), nullable=False, default='')
    service_hours = db.Column(db.String(120), nullable=False, default='')


class Society(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    __table_args__ = (db.Index('uq_society_normalized_name', func.lower(func.trim(name)), unique=True),)
    address = db.Column(db.String(500), nullable=False)
    city_state_pincode = db.Column(db.String(200), nullable=False)
    total_blocks = db.Column(db.Integer)
    total_flats = db.Column(db.Integer)
    admin_id = db.Column(db.Integer, db.ForeignKey('user.id'))


class MaintenanceRequest(db.Model):
    photo = db.Column(db.Text)
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, nullable=False)
    request_type = db.Column(db.String(20), nullable=False)
    status = db.Column(db.String(20), default='pending')
    current_status = db.Column(db.String(20), default='Open')
    is_public = db.Column(db.Boolean, default=False)
    upvotes = db.Column(db.Integer, default=0)
    comments_count = db.Column(db.Integer, default=0)
    society_name = db.Column(db.String(200))
    flat_number = db.Column(db.String(50))
    created_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    assigned_business_id = db.Column(db.Integer, db.ForeignKey('user.id'))
    scheduled_date = db.Column(db.String(50))
    scheduled_time = db.Column(db.String(50))
    engaged = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class Review(db.Model):
    photo = db.Column(db.Text)
    id = db.Column(db.Integer, primary_key=True)
    rating = db.Column(db.Integer, nullable=False)
    review_text = db.Column(db.Text, nullable=False)
    business_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    created_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    society_name = db.Column(db.String(200))
    business_comment = db.Column(db.Text)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class ChatGroup(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), nullable=False)
    group_type = db.Column(db.String(50), default='custom')
    society_name = db.Column(db.String(200))
    created_by_id = db.Column(db.Integer, db.ForeignKey('user.id'))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class ChatMessage(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    message = db.Column(db.Text, nullable=False)
    group_id = db.Column(db.Integer, db.ForeignKey('chat_group.id'), nullable=False)
    sender_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    sender_name = db.Column(db.String(100))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class ChatGroupAccess(db.Model):
    group_id = db.Column(db.Integer, db.ForeignKey('chat_group.id', ondelete='CASCADE'), primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id', ondelete='CASCADE'), primary_key=True)
    status = db.Column(db.String(16), nullable=False, default='pending')
    requested_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    decided_at = db.Column(db.DateTime)


class ActivityLog(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    action = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'))
    user_name = db.Column(db.String(100))
    user_type = db.Column(db.String(20))
    society_name = db.Column(db.String(200))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    __table_args__ = (db.Index('uq_activity_urvoic_rating_once', 'user_id', unique=True,
                               postgresql_where=text("action = 'Urvoic Rating'"),
                               sqlite_where=text("action = 'Urvoic Rating'")),)


class Announcement(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    content = db.Column(db.Text, nullable=False)
    society_name = db.Column(db.String(200), nullable=False)
    created_by_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class AnnouncementReceipt(db.Model):
    announcement_id = db.Column(db.Integer, db.ForeignKey('announcement.id', ondelete='CASCADE'), primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id', ondelete='CASCADE'), primary_key=True)
    seen_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)


class GuardShift(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    guard_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    guard_name = db.Column(db.String(100))
    society_name = db.Column(db.String(200))
    action = db.Column(db.String(10), nullable=False)
    timestamp = db.Column(db.DateTime, default=datetime.utcnow)


class BusinessSociety(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    business_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    society_name = db.Column(db.String(200), nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class BusinessMembershipEvent(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    business_id = db.Column(db.Integer, db.ForeignKey('user.id', ondelete='SET NULL'))
    society_id = db.Column(db.Integer, db.ForeignKey('society.id', ondelete='SET NULL'))
    actor_id = db.Column(db.Integer, db.ForeignKey('user.id', ondelete='SET NULL'))
    business_name = db.Column(db.String(200), nullable=False)
    society_name = db.Column(db.String(200), nullable=False)
    event_type = db.Column(db.String(16), nullable=False)
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)

    __table_args__ = (db.CheckConstraint("event_type IN ('assigned', 'revoked', 'restored')"),)


class VisitorLog(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    visitor_name = db.Column(db.String(100), nullable=False)
    visitor_phone = db.Column(db.String(20), nullable=False)
    visitor_id_type = db.Column(db.String(50))
    visitor_id_number = db.Column(db.String(50))
    purpose = db.Column(db.String(200))
    flat_number = db.Column(db.String(50), nullable=False)
    society_name = db.Column(db.String(200), nullable=False)
    guard_id = db.Column(db.Integer, db.ForeignKey('user.id'))
    guard_name = db.Column(db.String(100))
    resident_id = db.Column(db.Integer, db.ForeignKey('user.id'))
    status = db.Column(db.String(20), default='pending')
    permission_status = db.Column(db.String(20), default='pending')
    qr_code_link = db.Column(db.Text)
    is_pre_approved = db.Column(db.Boolean, default=False)
    entry_time = db.Column(db.DateTime)
    exit_time = db.Column(db.DateTime)
    decision_at = db.Column(db.DateTime)
    guard_check_in_time = db.Column(db.DateTime)
    guard_check_out_time = db.Column(db.DateTime)
    is_pre_approved_service = db.Column(db.Boolean, default=False)
    service_provider_name = db.Column(db.String(200))
    expected_date = db.Column(db.String(50))
    expected_time = db.Column(db.String(50))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class FamilyMember(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    resident_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    name = db.Column(db.String(100), nullable=False)
    relationship = db.Column(db.String(50), nullable=False)
    age = db.Column(db.Integer)
    phone = db.Column(db.String(20))
    society_name = db.Column(db.String(200))
    flat_number = db.Column(db.String(50))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class Vehicle(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    resident_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    vehicle_type = db.Column(db.String(50), nullable=False)
    vehicle_number = db.Column(db.String(50), nullable=False)
    vehicle_model = db.Column(db.String(100))
    vehicle_color = db.Column(db.String(50))
    society_name = db.Column(db.String(200))
    flat_number = db.Column(db.String(50))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class ShiftReport(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    guard_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    guard_name = db.Column(db.String(100))
    society_name = db.Column(db.String(200))
    shift_date = db.Column(db.String(50))
    shift_start_time = db.Column(db.DateTime)
    shift_end_time = db.Column(db.DateTime)
    total_visitors = db.Column(db.Integer, default=0)
    total_service_providers = db.Column(db.Integer, default=0)
    incidents = db.Column(db.Text)
    notes = db.Column(db.Text)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class BillAttachment(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    photo = db.Column(db.Text, nullable=False)


class Payment(db.Model):
    attachment_id = db.Column(db.Integer, db.ForeignKey('bill_attachment.id'))

    id = db.Column(db.Integer, primary_key=True)
    payer_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    payer_name = db.Column(db.String(100))
    payee_id = db.Column(db.Integer, db.ForeignKey('user.id'))
    payee_name = db.Column(db.String(100))
    amount = db.Column(db.Float, nullable=False)
    payment_type = db.Column(db.String(50), nullable=False)
    payment_method = db.Column(db.String(50))
    description = db.Column(db.Text)
    society_name = db.Column(db.String(200))
    status = db.Column(db.String(20), default='pending')
    due_date = db.Column(db.String(50))
    paid_date = db.Column(db.DateTime)
    maintenance_request_id = db.Column(db.Integer, db.ForeignKey('maintenance_request.id'))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class PaymentProof(db.Model):
    payment_id = db.Column(db.Integer, db.ForeignKey('payment.id', ondelete='CASCADE'), primary_key=True)
    photo = deferred(db.Column(db.Text, nullable=False))
    note = db.Column(db.String(500), nullable=False, default='')
    status = db.Column(db.String(16), nullable=False)
    submitted_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    reviewed_at = db.Column(db.DateTime)
    reviewer_id = db.Column(db.Integer, db.ForeignKey('user.id', ondelete='SET NULL'))
    review_note = db.Column(db.String(500), nullable=False, default='')
    __table_args__ = (db.CheckConstraint("status IN ('submitted', 'approved', 'rejected')"),)


class PaymentCheckout(db.Model):
    payment_id = db.Column(db.Integer, db.ForeignKey('payment.id'), primary_key=True)
    order_id = db.Column(db.String(80), unique=True, nullable=False)
    amount_paise = db.Column(db.Integer, nullable=False)
    gateway_payment_id = db.Column(db.String(80), unique=True)


@login_manager.user_loader
def load_user(user_id):
    uid, _, nonce = str(user_id).partition(':')
    if not uid.isdecimal() or len(uid) > 10:
        return None
    user = db.session.get(User, int(uid))
    if not user or not secrets.compare_digest(user.auth_session_nonce or '', nonce):
        return None
    return user


class PasswordResetToken(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    token = db.Column(db.String(100), unique=True, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    used = db.Column(db.Boolean, default=False)


class ApprovalRequest(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    requester_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    requester_name = db.Column(db.String(100), nullable=False)
    requester_email = db.Column(db.String(120), nullable=False)
    user_type = db.Column(db.String(20), nullable=False)
    society_name = db.Column(db.String(200), nullable=False)
    status = db.Column(db.String(20), default='pending')
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    handled_by_id = db.Column(db.Integer, db.ForeignKey('user.id'))
    handled_by_name = db.Column(db.String(100))
    handled_at = db.Column(db.DateTime)


class Notification(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    message = db.Column(db.Text, nullable=False)
    notification_type = db.Column(db.String(50), nullable=False)
    is_read = db.Column(db.Boolean, default=False)
    related_id = db.Column(db.Integer)
    society_name = db.Column(db.String(200))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class MaintenanceComment(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    maintenance_request_id = db.Column(db.Integer, db.ForeignKey('maintenance_request.id'), nullable=False)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    user_name = db.Column(db.String(100))
    comment_text = db.Column(db.Text, nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class BusinessBooking(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    maintenance_request_id = db.Column(db.Integer, db.ForeignKey('maintenance_request.id'), nullable=False)
    provider_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    scheduled_date = db.Column(db.String(50))
    scheduled_time = db.Column(db.String(50))
    status = db.Column(db.String(20), default='New')
    society_name = db.Column(db.String(200))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class Earnings(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    provider_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    booking_id = db.Column(db.Integer, db.ForeignKey('business_booking.id'))
    payment_id = db.Column(db.Integer, db.ForeignKey('payment.id'), unique=True)
    amount = db.Column(db.Float)
    status = db.Column(db.String(20), default='Pending Confirmation')
    transaction_date = db.Column(db.DateTime, default=datetime.utcnow)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)


class MaintenanceUpvote(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('user.id'), nullable=False)
    request_id = db.Column(db.Integer, db.ForeignKey('maintenance_request.id'), nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    __table_args__ = (db.UniqueConstraint('user_id', 'request_id', name='unique_user_request_upvote'),)


class Gate(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    society_name = db.Column(db.String(200), nullable=False)
    gate_name = db.Column(db.String(100), nullable=False)
    status = db.Column(db.String(20), default='closed')
    updated_at = db.Column(db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    updated_by_id = db.Column(db.Integer, db.ForeignKey('user.id'))
    updated_by_name = db.Column(db.String(100))


if IS_RENDER:
    from release_migrations import apply_release_migrations

    with app.app_context():
        apply_release_migrations(db.engine)
elif DATABASE_URL.startswith('sqlite'):
    with app.app_context():
        db.create_all()
        with db.engine.begin() as connection:
            inspector = inspect(connection)
            if 'photo' not in {column['name'] for column in inspector.get_columns('review')}:
                connection.execute(text('ALTER TABLE review ADD COLUMN photo TEXT'))
            if 'photo' not in {column['name'] for column in inspector.get_columns('maintenance_request')}:
                connection.execute(text('ALTER TABLE maintenance_request ADD COLUMN photo TEXT'))
            if 'service_hours' not in {column['name'] for column in inspector.get_columns('profile_details')}:
                connection.execute(text("ALTER TABLE profile_details ADD COLUMN service_hours VARCHAR(120) NOT NULL DEFAULT ''"))
            user_columns = {column['name'] for column in inspector.get_columns('user')}
            earning_columns = {column['name'] for column in inspector.get_columns('earnings')}
            if 'attachment_id' not in {column['name'] for column in inspector.get_columns('payment')}:
                connection.execute(text('ALTER TABLE payment ADD COLUMN attachment_id INTEGER REFERENCES bill_attachment(id)'))
            if 'society_id' not in user_columns:
                connection.execute(text('ALTER TABLE "user" ADD COLUMN society_id INTEGER REFERENCES society(id)'))
            if 'payment_id' not in earning_columns:
                connection.execute(text('ALTER TABLE earnings ADD COLUMN payment_id INTEGER REFERENCES payment(id)'))
            connection.execute(text('CREATE UNIQUE INDEX IF NOT EXISTS uq_society_normalized_name ON society (lower(trim(name)))'))
            connection.execute(text('CREATE UNIQUE INDEX IF NOT EXISTS uq_earnings_payment ON earnings (payment_id)'))

if __name__ == '__main__':
    import sys
    sys.modules.setdefault('app', sys.modules[__name__])

from google_auth import google_auth
app.register_blueprint(google_auth)


def dashboard_path(user):
    if not user.is_approved or not account_email_ready(user):
        return None
    if user.role == 'super_admin':
        return url_for('super_admin_dashboard')
    if user.user_type == 'business':
        return url_for('business_dashboard')
    if user.role in ('admin', 'guard', 'resident'):
        return url_for(f'{user.role}_dashboard')
    return None


@app.route('/')
def index():
    resume_url = dashboard_path(current_user) if current_user.is_authenticated else None
    return render_template('index.html', resume_url=resume_url,
                           email_verification_enabled=signup_email_verification_enabled(),
                           password_recovery_enabled=os.environ.get('PASSWORD_RECOVERY_UI_ENABLED', '').lower() == 'true')


PUBLIC_INFO_PAGES = {
    'about': ('About us', 'Explore', 'See how Urvoic brings residents, society admins, gate staff and local businesses together.'),
    'contact': ('Contact', 'Support', 'Get in touch about your account, a technical issue or setting up your society.'),
    'help': ('Help Centre', 'Support', 'Find answers about joining your society, visitor approvals, maintenance and bills.'),
    'privacy': ('Privacy Policy', 'Legal', 'What information Urvoic handles, who can see it and how to ask about your data.'),
    'terms': ('Terms & Conditions', 'Legal', 'The terms that apply when you use an Urvoic account or workspace.'),
    'guidelines': ('Community Guidelines', 'Community', 'How to use Urvoic respectfully and handle society information responsibly.'),
}


@app.get('/<any(about,contact,help,privacy,terms,guidelines):info_key>')
def public_info(info_key):
    return render_template(
        'info_page.html',
        info_key=info_key,
        info_pages=PUBLIC_INFO_PAGES,
        password_recovery_enabled=os.environ.get('PASSWORD_RECOVERY_UI_ENABLED', '').lower() == 'true',
        email_verification_enabled=signup_email_verification_enabled(),
    )


@app.route('/api/signup', methods=['POST'])
def signup():
    data = request.get_json(silent=True) or {}
    if not all(isinstance(data.get(field, ''), str) for field in ('email', 'full_name', 'phone', 'user_type', 'role', 'flat_number')):
        return jsonify({'success': False, 'message': 'Invalid signup fields'}), 400
    email = data.get('email', '').strip().lower()
    password = data.get('password') or ''
    full_name = (data.get('full_name') or '').strip()
    phone = (data.get('phone') or '').strip()
    requested_user_type = (data.get('user_type') or '').strip()
    requested_role = (data.get('role') or 'resident').strip()

    if not valid_account_email(email) or not isinstance(password, str) or not 8 <= len(password) <= 128 or not 1 <= len(full_name) <= 100 or len(phone) > 20 or requested_user_type not in ('resident', 'guard', 'business'):
        return jsonify({'success': False, 'message': 'Invalid or missing signup fields'}), 400

    verify = signup_email_verification_enabled()
    if verify and not auth_mail_settings():
        return jsonify({'success': False, 'message': 'Signup verification email is temporarily unavailable. Try again later.'}), 503

    if User.query.filter(func.lower(User.email) == email).first():
        return jsonify({'success': False, 'message': 'Email already registered'}), 400

    if requested_user_type == 'business':
        user_type = 'business'
        role = 'business'
        is_approved = True
    elif requested_user_type == 'guard' or requested_role == 'guard':
        user_type = 'resident'
        role = 'guard'
        is_approved = False
    else:
        user_type = 'resident'
        role = 'resident'
        is_approved = False
    
    # --- FIX: Clean & Uppercase Flat Number ---
    clean_flat = data.get('flat_number', '').strip().upper() if data.get('flat_number') else None
    society = find_society(data.get('society_name'))
    if user_type != 'business' and (not society or (role == 'resident' and not clean_flat)):
        return jsonify({'success': False, 'message': 'Select a registered society and provide your flat if applicable'}), 400
    if society and user_type != 'business':
        owner = db.session.get(User, society.admin_id) if society.admin_id else None
        if owner and not account_email_ready(owner):
            return jsonify({'success': False, 'message': 'This society is not ready to accept signups yet'}), 409
    if clean_flat and len(clean_flat) > 50:
        return jsonify({'success': False, 'message': 'Flat number is too long'}), 400
    clean_society = society.name if user_type != 'business' else None

    user = User(email=email,
                full_name=full_name,
                phone=phone,
                user_type=user_type,
                role=role,
                is_main_admin=False,
                society_name=clean_society,
                society_id=society.id if user_type != 'business' else None,
                flat_number=clean_flat,         # Using cleaned version
                business_name=data.get('business_name'),
                business_category=data.get('business_category'),
                business_description=data.get('business_description'),
                business_address=data.get('business_address'),
                is_approved=is_approved, email_verification_required=verify,
                email_verification_sent_at=datetime.utcnow() if verify else None)
    user.set_password(password)

    db.session.add(user)
    try:
        db.session.flush()
    except IntegrityError:
        db.session.rollback()
        return jsonify({'success': False, 'message': 'Email already registered'}), 409

    if user_type == 'business':
        db.session.add(ApprovalRequest(requester_id=user.id, requester_name=user.full_name,
            requester_email=user.email, user_type='business', society_name=''))

    if not is_approved:
        approval_request = ApprovalRequest(
            requester_id=user.id,
            requester_name=user.full_name,
            requester_email=user.email,
            user_type=role,
            society_name=clean_society or ''
        )
        db.session.add(approval_request)
        if verify:
            db.session.commit()
            return signup_verification_message(user, needs_approval=True)
        admin_ids = queue_society_application_notifications(approval_request, society.id)
        db.session.commit()
        for admin_id in admin_ids:
            emit_notification(admin_id, {'type': 'society_application'})
        return jsonify({'success': True, 'requires_approval': True,
                        'message': 'Request submitted. Your society admin will review it. You can sign in again after approval.'})

    db.session.commit()
    if verify:
        return signup_verification_message(user, needs_approval=False)
    session.permanent = True
    login_user(user, remember=True)
    return jsonify({'success': True, 'message': 'Business registered. Your society placement is pending review.', 'user': {'id': user.id, 'name': user.full_name, 'user_type': user.user_type, 'role': user.role}})


# Keep the existing phone as the source of truth so old accounts and profile
# edits work immediately. Only remove common formatting, not arbitrary text.
_PHONE_LOGIN_SEPARATORS = ' -().\t\r\n'


def phone_login_variants(identifier):
    compact = identifier.translate({ord(char): None for char in _PHONE_LOGIN_SEPARATORS})
    explicit_country = compact.startswith(('+', '00'))
    if compact.startswith('+'):
        digits = compact[1:]
    elif compact.startswith('00'):
        digits = compact[2:]
    elif re.fullmatch(r'0[1-9][0-9]{9}', compact):
        digits = compact[1:]
    else:
        digits = compact
    if not re.fullmatch(r'[1-9][0-9]{6,14}', digits):
        return ()
    if len(digits) == 10 and not explicit_country:
        national = digits
    elif re.fullmatch(r'91[1-9][0-9]{9}', digits):
        national = digits[2:]
    else:
        national = None
    if national:
        return (national, '0' + national, '91' + national, '+91' + national, '0091' + national)
    if not explicit_country and len(digits) < 11:
        return ()
    # Unprefixed 10-digit numbers are interpreted as Indian national numbers.
    variants = ['+' + digits, '00' + digits]
    if len(digits) > 10:
        variants.append(digits)
    return tuple(variants)


def phone_login_user(identifier):
    variants = phone_login_variants(identifier)
    if not variants:
        return None
    phone = User.phone
    for char in _PHONE_LOGIN_SEPARATORS:
        phone = func.replace(phone, char, '')
    matches = User.query.filter(phone.in_(variants), User.role != 'super_admin').limit(2).all()
    # Shared numbers are not unique account identifiers. Never pick an account
    # by order, role, or approval state; its existing email still works.
    return matches[0] if len(matches) == 1 else None


@app.route('/api/login', methods=['POST'])
def login():
    data = request.get_json(silent=True) or {}
    supplied, password = data.get('identifier', data.get('email')), data.get('password')
    if not isinstance(supplied, str) or not isinstance(password, str) or not supplied.strip() or not password:
        return jsonify({'success': False, 'message': 'Enter your email or phone number and password'}), 400
    identifier = supplied.strip().lower()
    if len(identifier) > 120:
        return jsonify({'success': False, 'message': 'Invalid credentials'}), 401
    if identifier == 'admin':
        user = User.query.filter_by(role='super_admin').one_or_none()
    elif '@' in identifier:
        user = User.query.filter(func.lower(User.email) == identifier).first()
        if user and user.role == 'super_admin':
            user = None
    else:
        user = phone_login_user(identifier)

    if not user or not user.check_password(password):
        return jsonify({
            'success': False,
            'message': 'Invalid credentials'
        }), 401

    if not account_email_ready(user):
        return jsonify({'success': False, 'verification_required': True,
                        'message': 'Verify your email before signing in. You can request a new link below.'}), 403

    if not user.is_approved:
        return jsonify({
            'success': False,
            'message': 'Your account is pending society admin approval. You can sign in again after approval.',
            'is_approved': False
        }), 403

    session.permanent = True
    login_user(user, remember=True)

    return jsonify({
        'success': True,
        'message': 'Login successful!',
        'redirect_url': dashboard_path(user),
        'user': {
            'id': user.id,
            'name': user.full_name,
            'email': user.email,
            'user_type': user.user_type,
            'role': user.role,
            'is_approved': user.is_approved
        }
    })


@app.route('/api/logout', methods=['POST'])
@login_required
def logout():
    logout_user()
    return jsonify({'success': True, 'message': 'Logged out successfully'})


@app.route('/api/contact', methods=['POST'])
def submit_contact():
    data = request.get_json(silent=True) or {}
    name, email, detail = (data.get(field) for field in ('name', 'email', 'message'))
    if not all(isinstance(value, str) and value.strip() for value in (name, email, detail)):
        return jsonify({'success': False, 'message': 'Complete all contact fields'}), 400
    if len(name) > 100 or len(email) > 120 or len(detail) > 3000 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
        return jsonify({'success': False, 'message': 'Enter a valid name, email and message'}), 400
    host, user, password, recipient = (os.environ.get(key) for key in (
        'SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'CONTACT_EMAIL'))
    if not all((host, user, password, recipient)):
        return jsonify({'success': False, 'message': 'Contact form unavailable. Use the email shown below.'}), 503
    msg = EmailMessage()
    msg['Subject'] = 'Urvoic website enquiry'
    msg['From'] = os.environ.get('SMTP_FROM') or user
    msg['To'] = recipient
    msg['Reply-To'] = email
    msg.set_content(f'From {name}\n\n{detail}')
    try:
        with smtplib.SMTP(host, int(os.environ.get('SMTP_PORT', 587)), timeout=10) as server:
            server.starttls()
            server.login(user, password)
            server.send_message(msg)
    except (OSError, ValueError):
        return jsonify({'success': False, 'message': 'Could not send the message. Use the email shown below.'}), 502
    return jsonify({'success': True, 'message': 'Message sent'})


@app.route('/verify-email', methods=['GET', 'POST'])
def verify_signup_email():
    def page(state, token=None, needs_approval=False, status_code=200):
        response = app.make_response((render_template('verify_email.html', token=token, state=state,
                                                     approval_required=needs_approval), status_code))
        response.headers['Referrer-Policy'] = 'no-referrer'
        return response

    if request.method == 'GET':
        return page('confirm', token=request.args.get('token'))
    token = request.form.get('token', '')
    if not token or len(token) > 1024:
        return page('invalid', status_code=400)
    try:
        payload = verification_serializer().loads(token, max_age=86400)
        uid, binding = payload['uid'], payload['bind']
        if type(uid) is not int or not isinstance(binding, str):
            raise ValueError
    except (BadData, ValueError, TypeError, KeyError):
        return page('invalid', status_code=400)
    user = db.session.get(User, uid, with_for_update=True)
    if not user or not user.email_verification_required or not secrets.compare_digest(email_verification_binding(user), binding):
        return page('invalid', status_code=400)
    if user.email_verified_at:
        return page('already', needs_approval=not user.is_approved)
    user.email_verified_at = datetime.utcnow()
    admin_ids = []
    if not user.is_approved and user.role in ('resident', 'guard') and user.society_id:
        approval = ApprovalRequest.query.filter_by(requester_id=user.id, society_name=user.society_name,
                                                  status='pending', user_type=user.role).first()
        if approval:
            admin_ids = queue_society_application_notifications(approval, user.society_id)
    db.session.commit()
    for admin_id in admin_ids:
        emit_notification(admin_id, {'type': 'society_application'})
    return page('verified', needs_approval=not user.is_approved)


@app.route('/api/resend-verification', methods=['POST'])
def resend_verification():
    data = request.get_json(silent=True) or {}
    submitted = data.get('email')
    email = submitted.strip().lower() if isinstance(submitted, str) else ''
    if not valid_account_email(email):
        return jsonify({'success': False, 'message': 'Enter a valid email address'}), 400
    if not auth_mail_settings():
        return jsonify({'success': False, 'message': 'Verification email is temporarily unavailable. Try again later.'}), 503
    user = User.query.filter(func.lower(User.email) == email).with_for_update().first()
    now = datetime.utcnow()
    if user and not account_email_ready(user) and (not user.email_verification_sent_at
            or user.email_verification_sent_at <= now - timedelta(minutes=1)):
        user.email_verification_sent_at = now
        db.session.commit()
        send_signup_verification(user)
    return jsonify({'success': True, 'message': 'If this account needs verification, a new link will be sent shortly.'})


@app.route('/api/forgot-password', methods=['POST'])
def forgot_password():
    data = request.get_json(silent=True) or {}
    submitted = data.get('email')
    email = submitted.strip().lower() if isinstance(submitted, str) else ''
    if not valid_account_email(email):
        return jsonify({'success': False, 'message': 'Enter a valid email address'}), 400
    if not auth_mail_settings():
        return jsonify({'success': False, 'message': 'Password reset email is temporarily unavailable. Try again later.'}), 503
    reply = {'success': True, 'message': 'If an account exists with this email, a reset link and code will be emailed.'}
    user = User.query.filter(func.lower(User.email) == email).with_for_update().first()
    if not user or user.role == 'super_admin':
        return jsonify(reply)
    user_id = user.id
    last = PasswordResetToken.query.filter_by(user_id=user_id).order_by(PasswordResetToken.created_at.desc()).first()
    now = datetime.utcnow()
    if last and last.created_at > now - timedelta(minutes=1):
        return jsonify(reply)

    token = secrets.token_urlsafe(32)
    reset = PasswordResetToken(user_id=user_id, token=hashlib.sha256(token.encode()).hexdigest())
    db.session.add(reset)
    db.session.flush()
    reset_id = reset.id
    db.session.commit()
    try:
        accepted = send_password_reset_email(email, token)
    except (OSError, ValueError):
        app.logger.warning('Urvoic password reset email could not be submitted')
        accepted = False
    if accepted:
        PasswordResetToken.query.filter(PasswordResetToken.user_id == user_id, PasswordResetToken.id < reset_id,
                                        PasswordResetToken.used.is_(False)).update({'used': True})
    else:
        PasswordResetToken.query.filter_by(id=reset_id).update({'used': True})
    db.session.commit()
    return jsonify(reply)


@app.route('/api/reset-password', methods=['POST'])
def reset_password():
    data = request.get_json(silent=True) or {}
    token, password = data.get('token'), data.get('new_password')
    if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}', token) or not isinstance(password, str) or not 8 <= len(password) <= 128:
        return jsonify({'success': False, 'message': 'Enter a valid reset code and a password of 8 to 128 characters'}), 400
    digest = hashlib.sha256(token.encode()).hexdigest()
    user_id = db.session.query(PasswordResetToken.user_id).filter_by(token=digest, used=False).scalar()
    user = db.session.get(User, user_id, with_for_update=True) if user_id is not None else None
    record = PasswordResetToken.query.filter_by(token=digest, used=False).with_for_update().first()
    if not user or user.role == 'super_admin' or not record or record.created_at <= datetime.utcnow() - timedelta(hours=1):
        return jsonify({'success': False, 'message': 'This reset link has expired or has already been used'}), 400

    user.set_password(password)
    user.auth_session_nonce = secrets.token_urlsafe(18)
    PasswordResetToken.query.filter_by(user_id=user.id, used=False).update({'used': True})
    db.session.commit()
    if current_user.is_authenticated and current_user.id == user.id:
        logout_user()
    return jsonify({'success': True, 'message': 'Password reset successfully. Sign in with your new password.'})


@app.route('/api/register-society', methods=['POST'])
def register_society():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'success': False, 'message': 'Invalid society registration details'}), 400
    required = {
        'society_name': ('Society / Apartment Name', 200), 'address': ('Street Address', 500),
        'city_state_pincode': ('City, State and PIN Code', 200), 'admin_flat_number': ('Flat / House Number', 50),
        'admin_name': ('Admin Name', 100), 'admin_email': ('Admin Email', 120),
        'admin_phone': ('Admin Phone Number', 20), 'password': ('Password', None),
    }
    for key, (label, limit) in required.items():
        value = data.get(key)
        if not isinstance(value, str) or not value.strip():
            return jsonify({'success': False, 'message': f'Enter {label}.', 'field': key}), 400
        if key != 'password':
            data[key] = value.strip()
        if limit is not None and len(data[key]) > limit:
            return jsonify({'success': False, 'message': f'{label} must be at most {limit} characters.', 'field': key}), 400
    for key, label in (('total_blocks', 'blocks'), ('total_flats', 'flats')):
        value = data.get(key, 0)
        if type(value) is not int or not 0 <= value <= 2147483647:
            return jsonify({'success': False, 'message': f'Enter a valid number of {label}.', 'field': key}), 400
        data[key] = value
    email = data['admin_email'].lower()
    if not valid_account_email(email) or not 8 <= len(data['password']) <= 128:
        return jsonify({'success': False, 'message': 'Use a valid email and a password of at least 8 characters'}), 400
    verify = signup_email_verification_enabled()
    if verify and not auth_mail_settings():
        return jsonify({'success': False, 'message': 'Signup verification email is temporarily unavailable. Try again later.'}), 503
    if find_society(data['society_name']):
        return jsonify({'success': False, 'message': 'Society is already registered'}), 409
    if User.query.filter(func.lower(User.email) == email).first():
        return jsonify({
            'success': False,
            'message': 'Email already registered'
        }), 400

    admin = User(email=email,
                 full_name=data['admin_name'],
                 phone=data['admin_phone'],
                 user_type='resident',
                 role='admin',
                 is_main_admin=True,
                 is_approved=True,
                 email_verification_required=verify,
                 email_verification_sent_at=datetime.utcnow() if verify else None,
                 society_name=data['society_name'],
                 flat_number=data['admin_flat_number'].upper())
    admin.set_password(data['password'])

    db.session.add(admin)
    try:
        db.session.flush()
    except IntegrityError:
        db.session.rollback()
        return jsonify({'success': False, 'message': 'Email already registered'}), 409

    society = Society(name=data['society_name'],
                      address=data['address'],
                      city_state_pincode=data['city_state_pincode'],
                      total_blocks=data['total_blocks'],
                      total_flats=data['total_flats'],
                      admin_id=admin.id)

    db.session.add(society)
    try:
        db.session.flush()
        admin.society_id = society.id
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({'success': False, 'message': 'Society is already registered'}), 409

    if verify:
        return signup_verification_message(admin, needs_approval=False)
    session.permanent = True
    login_user(admin, remember=True)

    return jsonify({
        'success': True,
        'message': 'Society registered successfully!',
        'user': {
            'id': admin.id,
            'name': admin.full_name,
            'email': admin.email,
            'user_type': admin.user_type,
            'role': admin.role,
            'is_approved': True,
            'is_main_admin': True,
            'society_name': admin.society_name
        }
    })


@app.route('/api/current-user')
@login_required
def current_user_info():
    details = db.session.get(ProfileDetails, current_user.id)
    return jsonify({
        'success': True,
        'user': {
            'id': current_user.id,
            'full_name': current_user.full_name,
            'bio': details.bio if details else '',
            'gender': details.gender if details else '',
            'service_hours': details.service_hours if details else '',
            'email': current_user.email,
            'phone': current_user.phone,
            'user_type': current_user.user_type,
            'role': current_user.role,
            'is_main_admin': current_user.is_main_admin,
            'is_approved': current_user.is_approved,
            'society_name': current_user.society_name,
            'flat_number': current_user.flat_number,
            'profile_photo': profile_photo_url(current_user.profile_photo),
            'business_name': current_user.business_name,
            'business_category': current_user.business_category,
            'business_description': current_user.business_description,
            'business_address': current_user.business_address
        }
    })


@app.route('/api/admin/promote-user', methods=['POST'])
@login_required
def promote_user():
    return promote_resident_account(require_main_admin=True)



@app.route('/api/admin/demote-user', methods=['POST'])
@login_required
def demote_user():
    return demote_admin_account(require_main_admin=True)


@app.route('/api/admin/transfer-main-admin', methods=['POST'])
@login_required
def transfer_main_admin():
    if current_user.role != 'admin' or not current_user.is_main_admin:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403

    data = request.get_json()
    new_admin = User.query.get(data['user_id'])

    if not new_admin or new_admin.society_name != current_user.society_name:
        return jsonify({
            'success': False,
            'message': 'User not found'
        }), 404

    current_user.is_main_admin = False
    new_admin.role = 'admin'
    new_admin.is_main_admin = True

    society = Society.query.filter_by(admin_id=current_user.id).first()
    if society:
        society.admin_id = new_admin.id

    db.session.commit()

    return jsonify({
        'success': True,
        'message': 'Main admin role transferred successfully'
    })


@app.route('/api/maintenance-requests', methods=['POST'])
@login_required
def create_maintenance_request():
    if not is_household_user(current_user) or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Only society residents can open a request'}), 403
    data = request.get_json(silent=True) or {}
    resident = current_user.role == 'resident'
    if resident and (data.get('request_type') != 'public' or data.get('is_public', True) is not True):
        return jsonify({'success': False, 'message': 'Private requests are no longer available. Submit a Society Maintenance request.'}), 400
    try:
        photo = prepare_photo(data.get('photo'))
    except ValueError as error:
        return jsonify({'success': False, 'message': str(error)}), 400

    request_obj = MaintenanceRequest(
        title=data['title'],
        photo=photo,
        description=data['description'],
        request_type='public' if resident else data['request_type'],
        society_name=current_user.society_name,
        flat_number=current_user.flat_number,
        created_by_id=current_user.id,
        status='pending',
        current_status='Open',
        is_public=True if resident else data.get('is_public', False)
    )

    request_obj.photo = store_photo(request_obj.photo)
    db.session.add(request_obj)
    db.session.commit()
    log_activity('Maintenance request submitted', request_obj.title, current_user)

    return jsonify({
        'success': True,
        'message': 'Maintenance request created successfully',
        'request_id': request_obj.id
    })


@app.route('/api/maintenance-requests', methods=['GET'])
@login_required
def get_maintenance_requests():
    request_type = request.args.get('type')
    status = request.args.get('status')

    query = MaintenanceRequest.query

    if is_household_user(current_user):
        if current_user.role == 'admin':
            query = query.filter_by(society_name=current_user.society_name)
        else:
            query = query.filter(
                (MaintenanceRequest.created_by_id == current_user.id) |
                ((MaintenanceRequest.is_public == True) & 
                 (MaintenanceRequest.society_name == current_user.society_name))
            )
    elif current_user.user_type == 'business':
        query = query.filter_by(assigned_business_id=current_user.id)

    else:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403

    if request.args.get('mine') == '1':
        query = query.filter_by(created_by_id=current_user.id)
    if request_type:
        query = query.filter_by(request_type=request_type)
    if status:
        query = query.filter_by(status=status)

    requests = query.order_by(MaintenanceRequest.created_at.desc()).all()

    result_list = []
    for req in requests:
        assigned_business_name = None
        if req.assigned_business_id:
            business = User.query.get(req.assigned_business_id)
            if business:
                assigned_business_name = business.business_name
        
        result_list.append({
            'id': req.id,
            'photo_url': url_for('maintenance_photo', request_id=req.id) if req.photo else None,
            'title': req.title,
            'description': req.description,
            'request_type': req.request_type,
            'status': req.status,
            'society_name': req.society_name,
            'flat_number': req.flat_number,
            'created_by_id': req.created_by_id,
            'assigned_business_id': req.assigned_business_id,
            'assigned_business_name': assigned_business_name,
            'scheduled_date': req.scheduled_date,
            'scheduled_time': req.scheduled_time,
            'engaged': req.engaged,
            'created_at': api_timestamp(req.created_at) if req.created_at else None
        })

    return jsonify({
        'success': True,
        'requests': result_list
    })


@app.route('/api/maintenance-requests/<int:request_id>/engage', methods=['POST'])
@login_required
def engage_request(request_id):
    maintenance_request = MaintenanceRequest.query.get(request_id)

    if not maintenance_request:
        return jsonify({
            'success': False,
            'message': 'Request not found'
        }), 404

    if current_user.user_type != 'resident':
        return jsonify({
            'success': False,
            'message': 'Only residents can engage requests'
        }), 403

    if maintenance_request.society_name != current_user.society_name:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403

    if maintenance_request.request_type != 'public':
        return jsonify({
            'success': False,
            'message': 'Can only engage public requests'
        }), 400

    maintenance_request.engaged = True
    db.session.commit()

    return jsonify({
        'success': True,
        'message': 'Request engaged successfully'
    })


@app.route('/api/maintenance-requests/<int:request_id>/assign', methods=['POST'])
@login_required
def assign_to_business(request_id):
    data = request.get_json()
    maintenance_request = MaintenanceRequest.query.get(request_id)

    if not maintenance_request:
        return jsonify({
            'success': False,
            'message': 'Request not found'
        }), 404

    if maintenance_request.request_type == 'public':
        if current_user.role != 'admin' or maintenance_request.society_name != current_user.society_name:
            return jsonify({
                'success': False,
                'message': 'Only admins can assign public requests'
            }), 403
    else:
        if maintenance_request.created_by_id != current_user.id:
            return jsonify({
                'success': False,
                'message': 'Only the creator can assign private requests'
            }), 403

    business = User.query.get(data['business_id'])
    if not business_serves_society(business, maintenance_request.society_name):
        return jsonify({
            'success': False,
            'message': 'Invalid business'
        }), 400

    maintenance_request.assigned_business_id = business.id
    maintenance_request.status = 'pending'
    db.session.commit()

    return jsonify({
        'success': True,
        'message': 'Request assigned to business successfully'
    })


@app.route('/api/maintenance-requests/<int:request_id>/approve', methods=['POST'])
@login_required
def approve_request(request_id):
    data = request.get_json()
    maintenance_request = MaintenanceRequest.query.get(request_id)

    if not maintenance_request:
        return jsonify({
            'success': False,
            'message': 'Request not found'
        }), 404

    if maintenance_request.assigned_business_id != current_user.id:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403

    if maintenance_request.status != 'pending':
        return jsonify({'success': False, 'message': 'Booking is no longer pending'}), 409
    maintenance_request.status = 'in_progress'
    maintenance_request.current_status = 'In Progress'
    maintenance_request.scheduled_date = data.get('scheduled_date')
    maintenance_request.scheduled_time = data.get('scheduled_time')
    db.session.commit()

    return jsonify({
        'success': True,
        'message': 'Request approved and scheduled successfully'
    })


@app.route('/api/maintenance-requests/<int:request_id>/deny', methods=['POST'])
@login_required
def deny_request(request_id):
    maintenance_request = MaintenanceRequest.query.get(request_id)

    if not maintenance_request:
        return jsonify({
            'success': False,
            'message': 'Request not found'
        }), 404

    if maintenance_request.assigned_business_id != current_user.id:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403

    maintenance_request.assigned_business_id = None
    maintenance_request.status = 'pending'
    db.session.commit()

    return jsonify({
        'success': True,
        'message': 'Request denied'
    })


@app.route('/api/maintenance-requests/<int:request_id>/complete', methods=['POST'])
@login_required
def complete_request(request_id):
    maintenance_request = MaintenanceRequest.query.get(request_id)

    if not maintenance_request:
        return jsonify({
            'success': False,
            'message': 'Request not found'
        }), 404

    if maintenance_request.assigned_business_id != current_user.id:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403

    if maintenance_request.status not in ('in_progress', 'approved', 'completed'):
        return jsonify({'success': False, 'message': 'Only an accepted booking can be completed'}), 409
    maintenance_request.status = 'completed'
    maintenance_request.current_status = 'Completed'
    db.session.commit()

    return jsonify({
        'success': True,
        'message': 'Request marked as completed'
    })


@app.route('/api/maintenance-requests/<int:request_id>/status', methods=['POST'])
@login_required
def update_request_status(request_id):
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    maintenance_request = MaintenanceRequest.query.get(request_id)
    if not maintenance_request or maintenance_request.society_name != current_user.society_name:
        return jsonify({'success': False, 'message': 'Request not found'}), 404
    
    data = request.get_json()
    new_status = data.get('status', maintenance_request.status)
    maintenance_request.status = new_status
    maintenance_request.current_status = new_status
    db.session.commit()
    
    log_activity('Request Status Updated', f"Changed status of '{maintenance_request.title}' to {maintenance_request.status}", current_user)
    
    room = (f'society_{current_user.society_name}' if maintenance_request.is_public
            else f'user_{maintenance_request.created_by_id}')
    socketio.emit('request_status_update', {
        'request_id': maintenance_request.id,
        'title': maintenance_request.title,
        'status': maintenance_request.status,
        'current_status': maintenance_request.current_status
    }, room=room)
    
    return jsonify({'success': True, 'message': 'Status updated successfully'})


@app.route('/api/maintenance-requests/<int:request_id>', methods=['DELETE'])
@login_required
def delete_maintenance_request(request_id):
    maintenance_request = MaintenanceRequest.query.get(request_id)
    if not maintenance_request or maintenance_request.society_name != current_user.society_name:
        return jsonify({'success': False, 'message': 'Request not found'}), 404
    
    if current_user.role != 'admin' and maintenance_request.created_by_id != current_user.id:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    photo = maintenance_request.photo
    db.session.delete(maintenance_request)
    db.session.commit()
    remove_stored_photo(photo)
    
    log_activity('Request Deleted', f"Deleted maintenance request '{maintenance_request.title}'", current_user)
    
    return jsonify({'success': True, 'message': 'Request deleted successfully'})


@app.route('/api/users', methods=['GET'])
@login_required
def get_users():
    if current_user.role != 'admin':
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403

    user_type = request.args.get('type')
    query = User.query.filter_by(society_name=current_user.society_name)

    if user_type:
        query = query.filter_by(user_type=user_type)

    users = query.all()

    return jsonify({
        'success': True,
        'users': [{
            'id': user.id,
            'full_name': user.full_name,
            'email': user.email,
            'phone': user.phone,
            'user_type': user.user_type,
            'role': user.role,
            'is_main_admin': user.is_main_admin,
            'flat_number': user.flat_number,
            'business_name': user.business_name,
            'business_category': user.business_category
        } for user in users]
    })


@app.route('/api/businesses', methods=['GET'])
@login_required
def get_businesses():
    business_societies = BusinessSociety.query.filter_by(
        society_name=current_user.society_name
    ).all()
    
    business_ids = [bs.business_id for bs in business_societies]
    
    businesses = User.query.filter(
        User.id.in_(business_ids),
        User.user_type == 'business'
    ).all()
    
    business_list = []
    for business in businesses:
        avg_rating = db.session.query(db.func.avg(Review.rating)).filter_by(business_id=business.id).scalar()
        review_count = Review.query.filter_by(business_id=business.id).count()
        
        business_list.append({
            'id': business.id,
            'business_name': business.business_name,
            'business_category': business.business_category,
            'business_description': business.business_description,
            'business_address': business.business_address,
            'phone': business.phone,
            'email': business.email,
            'average_rating': round(avg_rating, 1) if avg_rating else 0,
            'review_count': review_count
        })

    return jsonify({
        'success': True,
        'businesses': business_list
    })


@app.route('/api/maintenance-requests/<int:request_id>/photo')
@login_required
def maintenance_photo(request_id):
    item = db.session.get(MaintenanceRequest, request_id)
    return image_response(item.photo if can_view_request(item) else None)


@app.route('/api/reviews/targets')
@login_required
def review_targets():
    if not is_household_user(current_user) or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    guards = User.query.filter_by(role='guard', is_approved=True, society_name=current_user.society_name).all()
    providers = User.query.join(BusinessSociety, BusinessSociety.business_id == User.id).filter(
        BusinessSociety.society_name == current_user.society_name,
        User.user_type == 'business', User.is_approved.is_(True),
    ).all()
    return jsonify({'success': True, 'targets': [
        {'id': item.id, 'name': item.business_name or item.full_name,
         'category': 'guard' if item.role == 'guard' else 'business'} for item in guards + providers
    ]})


@app.route('/api/reviews/<int:review_id>/photo')
@login_required
def review_photo(review_id):
    item = db.session.get(Review, review_id)
    allowed = item and ((is_household_user(current_user) and current_user.society_name
                         and item.society_name == current_user.society_name)
                        or item.business_id == current_user.id)
    return image_response(item.photo if allowed else None)


@app.route('/api/reviews', methods=['POST'])
@login_required
def create_review():
    data = request.get_json() or {}
    
    if not is_household_user(current_user) or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    target_id = data.get('target_id', data.get('business_id'))
    target = db.session.get(User, target_id) if isinstance(target_id, int) else None
    same_society_guard = (target and is_guard_user(target) and target.is_approved
                          and target.society_name == current_user.society_name)
    if not same_society_guard and not business_serves_society(target, current_user.society_name):
        return jsonify({'success': False, 'message': 'Review recipient not found'}), 404
    try:
        photo = prepare_photo(data.get('photo'))
    except ValueError as error:
        return jsonify({'success': False, 'message': str(error)}), 400

    try:
        rating = int(data.get('rating', 0))
    except (TypeError, ValueError):
        rating = 0
    review_text = (data.get('review_text') or '').strip()
    if rating < 1 or rating > 5 or not review_text:
        return jsonify({
            'success': False,
            'message': 'Rating (1-5) and review text are required'
        }), 400

    review = Review(
        rating=rating,
        review_text=review_text,
        business_id=target.id,
        photo=photo,
        created_by_id=current_user.id,
        society_name=current_user.society_name
    )
    
    review.photo = store_photo(review.photo)
    db.session.add(review)
    db.session.commit()
    
    log_activity('Created Review', f"{current_user.full_name} submitted a review", current_user)
    
    return jsonify({
        'success': True,
        'message': 'Review submitted successfully',
        'review_id': review.id
    })


@app.route('/api/reviews', methods=['GET'])
@login_required
def get_reviews():
    business_id = request.args.get('business_id')
    
    query = Review.query
    if business_id:
        business = User.query.get(business_id)
        if not business or (
            business.id != current_user.id
            and not business_serves_society(business, current_user.society_name)
        ):
            return jsonify({
                'success': False,
                'message': 'Unauthorized'
            }), 403
        query = query.filter_by(business_id=business_id)
    elif current_user.user_type == 'business':
        query = query.filter_by(business_id=current_user.id)
    elif is_household_user(current_user) and current_user.society_name:
        query = query.filter_by(society_name=current_user.society_name)
    else:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    reviews = query.order_by(Review.created_at.desc()).all()
    
    review_list = []
    for review in reviews:
        reviewer = User.query.get(review.created_by_id)
        target = db.session.get(User, review.business_id)
        review_list.append({
            'photo_url': url_for('review_photo', review_id=review.id) if review.photo else None,
            'target_name': (target.business_name or target.full_name) if target else 'Former member',
            'id': review.id,
            'rating': review.rating,
            'review_text': review.review_text,
            'business_id': review.business_id,
            'created_by_id': review.created_by_id,
            'reviewer_name': reviewer.full_name if reviewer else 'Resident',
            'business_comment': review.business_comment,
            'created_at': api_timestamp(review.created_at) if review.created_at else None
        })

    return jsonify({
        'success': True,
        'reviews': review_list
    })


@app.route('/api/reviews/<int:review_id>/comment', methods=['POST'])
@login_required
def comment_on_review(review_id):
    review = Review.query.get(review_id)
    
    if not review:
        return jsonify({
            'success': False,
            'message': 'Review not found'
        }), 404
    
    if review.business_id != current_user.id:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    data = request.get_json()
    review.business_comment = data['comment']
    db.session.commit()
    
    return jsonify({
        'success': True,
        'message': 'Comment added successfully'
    })


@app.route('/api/activity-logs', methods=['GET'])
@login_required
def get_activity_logs():
    limit = min(100, max(1, request.args.get('limit', 20, type=int)))
    context = request.args.get('context')
    query = ActivityLog.query.filter_by(user_id=current_user.id)
    
    if context:
        query = query.filter(ActivityLog.action.ilike(f'{context}%'))
    
    logs = query.order_by(ActivityLog.created_at.desc()).limit(limit).all()
    
    activities = [{
        'id': log.id,
        'action': log.action,
        'description': (log.action if log.created_at and log.created_at <= visitor_history_cutoff()
                        and log.action in ('Visitor Entry', 'Permission Request', 'Visitor Permission') else log.description),
        'user_name': log.user_name,
        'user_type': log.user_type,
        'created_at': api_timestamp(log.created_at) if log.created_at else None
    } for log in logs]
    
    return jsonify({
        'success': True,
        'logs': activities,
        'activities': activities
    })


@app.route('/api/announcements', methods=['POST'])
@login_required
def create_announcement():
    if current_user.role != 'admin' or not current_user.society_name:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    data = request.get_json(silent=True) or {}
    title, content = data.get('title'), data.get('content')
    if not isinstance(title, str) or not title.strip() or len(title.strip()) > 200 or not isinstance(content, str) or not content.strip() or len(content.strip()) > 10000:
        return jsonify({'success': False, 'message': 'Enter an announcement title and message'}), 400
    
    announcement = Announcement(
        title=title.strip(),
        content=content.strip(),
        society_name=current_user.society_name,
        created_by_id=current_user.id
    )
    
    db.session.add(announcement)
    db.session.commit()
    
    log_activity('Published Announcement', f"{current_user.full_name} published '{data['title']}'", current_user)
    
    socketio.emit('new_announcement', {
        'id': announcement.id,
        'title': announcement.title,
        'content': announcement.content,
        'created_at': api_timestamp(announcement.created_at) if announcement.created_at else None
    }, room=f"society_{current_user.society_name}")
    
    return jsonify({
        'success': True,
        'message': 'Announcement published successfully',
        'announcement_id': announcement.id
    })


def announcement_feed_access():
    return bool(current_user.society_name and current_user.role in ('resident', 'guard', 'admin'))


def society_announcements():
    return Announcement.query.filter_by(society_name=current_user.society_name)


def unread_announcements():
    return society_announcements().filter(~db.session.query(AnnouncementReceipt).filter(
        AnnouncementReceipt.announcement_id == Announcement.id,
        AnnouncementReceipt.user_id == current_user.id,
    ).exists())


def announcements_unread_count():
    return unread_announcements().count() if current_user.role != 'admin' else 0


@app.route('/api/announcements', methods=['GET'])
@login_required
def get_announcements():
    if not announcement_feed_access():
        return jsonify({'success': False, 'message': 'Join a society to read announcements'}), 403
    announcements = society_announcements().order_by(Announcement.created_at.desc(), Announcement.id.desc()).all()
    seen = {receipt.announcement_id for receipt in AnnouncementReceipt.query.filter_by(user_id=current_user.id)}
    return jsonify({'success': True, 'announcements': [{
        'id': ann.id, 'title': ann.title, 'content': ann.content,
        'unread': current_user.role != 'admin' and ann.id not in seen,
        'created_at': api_timestamp(ann.created_at),
    } for ann in announcements]})


@app.route('/api/announcements/unread')
@login_required
def get_unread_announcements():
    if not announcement_feed_access():
        return jsonify({'success': False, 'message': 'Join a society to read announcements'}), 403
    return jsonify({'success': True, 'unread_count': announcements_unread_count()})


@app.route('/api/announcements/<int:announcement_id>/seen', methods=['POST'])
@login_required
def mark_announcement_seen(announcement_id):
    if not announcement_feed_access() or current_user.role == 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    item = society_announcements().filter_by(id=announcement_id).first()
    if item is None:
        return jsonify({'success': False, 'message': 'Announcement not found'}), 404
    from sqlalchemy.dialects.postgresql import insert as pg_insert
    from sqlalchemy.dialects.sqlite import insert as sqlite_insert

    insert = pg_insert if db.engine.dialect.name == 'postgresql' else sqlite_insert
    statement = insert(AnnouncementReceipt).values(announcement_id=item.id, user_id=current_user.id)
    db.session.execute(statement.on_conflict_do_nothing())
    db.session.commit()
    return jsonify({'success': True, 'unread_count': announcements_unread_count()})


@app.route('/api/guard/shift', methods=['POST'])
@login_required
def record_shift():
    if current_user.role != 'guard':
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    data = request.get_json()
    
    shift = GuardShift(
        guard_id=current_user.id,
        guard_name=current_user.full_name,
        society_name=current_user.society_name,
        action=data['action']
    )
    
    db.session.add(shift)
    db.session.commit()
    
    log_activity(f'Guard {data["action"].upper()}', f"{current_user.full_name} marked {data['action']}", current_user)
    
    return jsonify({
        'success': True,
        'message': f'Shift {data["action"]} recorded successfully'
    })


@app.route('/api/guard/shift-history', methods=['GET'])
@login_required
def get_shift_history():
    guard_id = request.args.get('guard_id')
    
    query = GuardShift.query
    
    if current_user.role == 'guard':
        query = query.filter_by(guard_id=current_user.id)
    elif current_user.role == 'admin':
        query = query.filter_by(society_name=current_user.society_name)
        if guard_id:
            query = query.filter_by(guard_id=guard_id)
    else:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    shifts = query.order_by(GuardShift.timestamp.desc()).all()
    
    return jsonify({
        'success': True,
        'shifts': [{
            'id': shift.id,
            'guard_name': shift.guard_name,
            'action': shift.action,
            'timestamp': api_timestamp(shift.timestamp) if shift.timestamp else None
        } for shift in shifts]
    })


@app.route('/api/residents', methods=['GET'])
@login_required
def get_residents():
    if current_user.role not in ['admin', 'guard']:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    residents = User.query.filter_by(
        society_name=current_user.society_name,
        user_type='resident'
    ).all()
    
    return jsonify({
        'success': True,
        'residents': [{
            'id': res.id,
            'full_name': res.full_name,
            'email': res.email,
            'phone': res.phone,
            'flat_number': res.flat_number,
            'role': res.role
        } for res in residents]
    })


@app.route('/api/guard/residents', methods=['GET'])
@login_required
def get_residents_for_guard():
    if current_user.role not in ('admin', 'guard') or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    residents = User.query.filter_by(society_name=current_user.society_name, user_type='resident',
                                    is_approved=True).filter(User.role.in_(['resident', 'admin'])).order_by(
        User.flat_number, User.full_name
    ).all()
    return jsonify({'success': True, 'residents': [
        {'id': user.id, 'full_name': user.full_name, 'flat_number': user.flat_number, 'phone': user.phone, 'role': user.role}
        for user in residents
    ]})


@app.route('/api/guard/resident/<int:resident_id>/status', methods=['POST'])
@login_required
def update_resident_in_out_status(resident_id):
    return jsonify({'success': False, 'message': 'Resident attendance tracking has been retired'}), 410


@app.route('/api/guards', methods=['GET'])
@login_required
def get_guards():
    if current_user.role != 'admin':
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    guards = User.query.filter_by(
        society_name=current_user.society_name,
        role='guard'
    ).all()
    
    return jsonify({
        'success': True,
        'guards': [{
            'id': guard.id,
            'full_name': guard.full_name,
            'email': guard.email,
            'phone': guard.phone
        } for guard in guards]
    })


def log_activity(action, description, user):
    activity = ActivityLog(
        action=action,
        description=description,
        user_id=user.id,
        user_name=user.full_name,
        user_type=user.user_type,
        society_name=user.society_name
    )
    db.session.add(activity)
    db.session.commit()


def queue_society_application_notifications(approval, society_id):
    """Keep the notification and application in the same transaction."""
    db.session.flush()
    admins = User.query.filter_by(role='admin', is_approved=True,
                                  society_name=approval.society_name).filter(
        db.or_(User.society_id == society_id, User.society_id.is_(None)), eligible_verified_email()
    ).all()
    role = 'security guard' if approval.user_type == 'guard' else 'resident'
    for admin in admins:
        db.session.add(Notification(
            user_id=admin.id, title='New society access request',
            message=f'{approval.requester_name} requested {role} access. Review the request in Members.',
            notification_type='society_application', society_name=approval.society_name,
            related_id=approval.id,
        ))
    return [admin.id for admin in admins]


def send_society_approval_email(recipient, society_name):
    if os.environ.get('APPROVAL_EMAIL_ENABLED', '').lower() != 'true':
        return 'disabled'
    return send_account_email(recipient, 'Your Urvoic account was approved',
        f'Your request to join {society_name} was approved. Open Urvoic and sign in to your account.')


def create_notification(user_id, title, message, notification_type, society_name=None, related_id=None):
    notification = Notification(
        user_id=user_id,
        title=title,
        message=message,
        notification_type=notification_type,
        society_name=society_name,
        related_id=related_id
    )
    db.session.add(notification)
    db.session.commit()
    return notification


ROLE_NOTICE_TYPES = {'admin': 'admin_promotion', 'resident': 'admin_demotion'}


def unread_role_change(user):
    notice_type = ROLE_NOTICE_TYPES.get(user.role)
    if not notice_type or not user.is_approved:
        return None
    return Notification.query.filter_by(
        user_id=user.id, society_name=user.society_name, notification_type=notice_type, is_read=False
    ).order_by(Notification.id.desc()).first()


def record_role_change(user, role, title, message):
    user.role = role
    Notification.query.filter(
        Notification.user_id == user.id, Notification.is_read.is_(False),
        Notification.notification_type.in_(tuple(ROLE_NOTICE_TYPES.values()))
    ).update({'is_read': True})
    db.session.add(Notification(
        user_id=user.id, society_name=user.society_name, notification_type=ROLE_NOTICE_TYPES[role],
        title=title, message=message
    ))


@app.route('/api/notifications', methods=['GET'])
@login_required
def get_notifications():
    active_ids = retained_visitors().with_entities(VisitorLog.id).statement
    visible = Notification.query.filter_by(user_id=current_user.id).filter(db.or_(
        Notification.notification_type.notin_(VISITOR_NOTICE_TYPES), Notification.related_id.in_(active_ids)
    ))
    if current_user.role != 'admin' or not current_user.society_name:
        visible = visible.filter(Notification.notification_type != 'shift_report')
    else:
        visible = visible.filter(db.or_(Notification.notification_type != 'shift_report',
                                       Notification.society_name == current_user.society_name))
    notifications = visible.order_by(Notification.created_at.desc()).limit(50).all()
    shift_ids = [n.related_id for n in notifications if n.notification_type == 'shift_report' and n.related_id]
    shift_reports = {}
    if shift_ids:
        shift_reports = {r.id: r for r in ShiftReport.query.filter(
            ShiftReport.society_name == current_user.society_name, ShiftReport.id.in_(shift_ids)).all()}

    def notice_payload(n):
        report = shift_reports.get(n.related_id) if n.notification_type == 'shift_report' else None
        return {
            'id': n.id,
            'title': n.title,
            'message': shift_notification_message(report) if report else n.message,
            'type': n.notification_type,
            'is_read': n.is_read,
            'created_at': api_timestamp(n.created_at),
            **({'report_id': report.id} if report else {})
        }

    role_notice = unread_role_change(current_user)
    notice = {'id': role_notice.id, 'title': role_notice.title, 'message': role_notice.message} if role_notice else None
    return jsonify({
        'success': True,
        'role': current_user.role,
        'role_change': notice,
        'admin_promotion': notice if current_user.role == 'admin' else None,
        'notifications': [notice_payload(n) for n in notifications],
        'unread_count': visible.filter_by(is_read=False).count()
    })


@app.route('/api/notifications/<int:notification_id>/read', methods=['POST'])
@login_required
def mark_notification_read(notification_id):
    notification = Notification.query.get(notification_id)
    if notification and notification.user_id == current_user.id:
        notification.is_read = True
        db.session.commit()
    return jsonify({'success': True})


@app.route('/api/notifications/read-all', methods=['POST'])
@login_required
def mark_all_notifications_read():
    Notification.query.filter_by(user_id=current_user.id, is_read=False).update({'is_read': True})
    db.session.commit()
    return jsonify({'success': True})


def is_selected_visitor_host(visitor, user):
    flat = (user.flat_number or '').strip().upper()
    return (is_household_user(user) and user.is_approved and bool(flat)
            and visitor.resident_id == user.id and visitor.society_name == user.society_name
            and (visitor.flat_number or '').strip().upper() == flat)


def visitor_hosts(society_name, flat_number):
    return User.query.filter(
        User.society_name == society_name, User.user_type == 'resident', User.role.in_(('resident', 'admin')),
        User.is_approved.is_(True), func.upper(func.trim(User.flat_number)) == flat_number
    )


def queue_visitor_permission(visitor, host):
    notice = Notification.query.filter_by(
        user_id=host.id, notification_type='visitor_permission', related_id=visitor.id
    ).first()
    if not notice:
        db.session.add(Notification(
            user_id=host.id, title='Visitor permission request',
            message=f'{visitor.visitor_name} is at the gate for Flat {visitor.flat_number}.',
            notification_type='visitor_permission', society_name=visitor.society_name, related_id=visitor.id
        ))


def notify_visitor_host(visitor):
    socketio.emit('new_visitor_pending', {
        'visitor_id': visitor.id, 'visitor_name': visitor.visitor_name,
        'purpose': visitor.purpose, 'flat_number': visitor.flat_number, 'guard_name': visitor.guard_name
    }, room=f'user_{visitor.resident_id}')


@app.route('/api/visitor-log', methods=['POST'])
@login_required
def create_visitor_log():
    if not is_guard_user(current_user):
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    data = request.get_json(silent=True) or {}
    name, phone, flat = (data.get(key) for key in ('visitor_name', 'visitor_phone', 'flat_number'))
    if not all(isinstance(value, str) and value.strip() for value in (name, phone, flat)):
        return jsonify({'success': False, 'message': 'Enter the visitor name, phone number and flat'}), 400
    flat = flat.strip().upper()
    host_id = data.get('resident_id')
    candidates = visitor_hosts(current_user.society_name, flat)
    if host_id is not None:
        if type(host_id) is not int or host_id <= 0:
            return jsonify({'success': False, 'message': 'Select a valid host'}), 400
        host = candidates.filter(User.id == host_id).first()
    else:
        matches = candidates.limit(2).all()
        if len(matches) > 1:
            return jsonify({'success': False, 'message': 'Select which host should approve this visitor'}), 409
        host = matches[0] if matches else None
    if not host:
        return jsonify({'success': False, 'message': 'No matching approved host for this flat'}), 404

    visitor = VisitorLog(
        visitor_name=name.strip(), visitor_phone=phone.strip(),
        visitor_id_type=data.get('visitor_id_type'), visitor_id_number=data.get('visitor_id_number'),
        purpose=data.get('purpose'), flat_number=flat, society_name=current_user.society_name,
        guard_id=current_user.id, guard_name=current_user.full_name, resident_id=host.id,
        is_pre_approved_service=data.get('is_pre_approved_service', False),
        service_provider_name=data.get('service_provider_name'),
        status='permission_requested', permission_status='pending', entry_time=None
    )
    db.session.add(visitor)
    db.session.flush()
    queue_visitor_permission(visitor, host)
    log_activity('Visitor Entry', f'Guard logged a visitor for flat {flat}', current_user)
    notify_visitor_host(visitor)
    return jsonify({'success': True, 'message': 'Permission request sent to the selected host', 'visitor_id': visitor.id})


@app.route('/api/visitor-log/<int:visitor_id>/ask-permission', methods=['POST'])
@login_required
def ask_visitor_permission(visitor_id):
    if not is_guard_user(current_user):
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403

    visitor = db.session.get(VisitorLog, visitor_id, with_for_update=True)
    if not can_view_visitor(visitor):
        return jsonify({'success': False, 'message': 'Visitor not found'}), 404
    if visitor.is_pre_approved or visitor.status not in ('created', 'pending', 'permission_requested'):
        return jsonify({'success': False, 'message': 'Visitor already has an entry decision'}), 409

    candidates = visitor_hosts(visitor.society_name, visitor.flat_number.strip().upper())
    if visitor.resident_id is not None:
        host = candidates.filter(User.id == visitor.resident_id).first()
    else:
        matches = candidates.limit(2).all()
        host = matches[0] if len(matches) == 1 else None
    if not host:
        return jsonify({'success': False, 'message': 'No eligible host is assigned. Register the visitor with the correct host.'}), 409
    visitor.resident_id = host.id
    visitor.permission_status = 'pending'
    visitor.status = 'permission_requested'
    queue_visitor_permission(visitor, host)
    log_activity('Permission Request', 'Guard asked the selected host to approve a visitor', current_user)
    notify_visitor_host(visitor)
    return jsonify({'success': True, 'message': 'Permission request sent to the selected host'})


@app.route('/api/visitor-log', methods=['GET'])
@login_required
def get_visitor_logs():
    query = retained_visitors()
    
    if current_user.role == 'admin' or is_guard_user(current_user):
        query = query.filter_by(society_name=current_user.society_name)
    elif is_household_user(current_user):
        query = query.filter(
            VisitorLog.society_name == current_user.society_name,
            func.upper(func.trim(VisitorLog.flat_number)) == (current_user.flat_number or '').strip().upper(),
            db.or_(VisitorLog.guard_id.is_(None), VisitorLog.is_pre_approved.is_(True),
                   VisitorLog.resident_id == current_user.id)
        )
    else:
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    status_filter = request.args.get('status')
    permission_filter = request.args.get('permission_status')
    
    if status_filter:
        query = query.filter_by(status=status_filter)
    if permission_filter:
        query = query.filter_by(permission_status=permission_filter)
    
    visitors = query.order_by(VisitorLog.created_at.desc()).all()
    
    return jsonify({
        'success': True,
        'visitors': [{
            'id': v.id,
            'visitor_name': v.visitor_name,
            'visitor_phone': v.visitor_phone,
            'visitor_id_type': v.visitor_id_type,
            'visitor_id_number': v.visitor_id_number,
            'purpose': v.purpose,
            'flat_number': v.flat_number,
            'society_name': v.society_name,
            'guard_name': v.guard_name,
            'status': v.status,
            'permission_status': v.permission_status,
            'decision_at': api_timestamp(v.decision_at),
            'entry_time': api_timestamp(v.entry_time) if v.entry_time else None,
            'exit_time': api_timestamp(v.exit_time) if v.exit_time else None,
            'is_pre_approved_service': v.is_pre_approved_service,
            'service_provider_name': v.service_provider_name,
            'expected_date': v.expected_date,
            'expected_time': v.expected_time,
            'is_pre_approved': v.is_pre_approved,
            'created_at': api_timestamp(v.created_at) if v.created_at else None
        } for v in visitors]
    })


@app.route('/api/visitor-log/<int:visitor_id>/permission', methods=['POST'])
@login_required
def respond_visitor_permission(visitor_id):
    data = request.get_json(silent=True) or {}
    return decide_visitor_permission(visitor_id, data.get('action'))


def decide_visitor_permission(visitor_id, action):
    if not is_household_user(current_user):
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    visitor = db.session.get(VisitorLog, visitor_id, with_for_update=True)
    if not can_view_visitor(visitor) or not is_selected_visitor_host(visitor, current_user):
        return jsonify({'success': False, 'message': 'Visitor not found'}), 404

    if visitor.is_pre_approved or visitor.permission_status != 'pending':
        return jsonify({'success': False, 'message': 'This arrival has already been reviewed'}), 409
    if action == 'allow':
        visitor.permission_status = 'allowed'
        visitor.status = 'allowed'
        message = 'Visitor allowed'
    elif action == 'deny':
        visitor.permission_status = 'denied'
        visitor.status = 'denied'
        message = 'Visitor denied'
    else:
        return jsonify({
            'success': False,
            'message': 'Invalid action'
        }), 400
    
    visitor.decision_at = datetime.utcnow()
    Notification.query.filter_by(user_id=current_user.id, notification_type='visitor_permission',
                                 related_id=visitor.id, is_read=False).update({'is_read': True})
    db.session.commit()
    
    log_activity('Visitor Permission', "Selected host approved a visitor" if action == 'allow' else "Selected host declined a visitor", current_user)
    
    if visitor.guard_id:
        socketio.emit('visitor_permission_update', {
            'visitor_id': visitor.id, 'visitor_name': visitor.visitor_name,
            'permission_status': visitor.permission_status, 'flat_number': visitor.flat_number, 'action': action
        }, room=f'user_{visitor.guard_id}')
    
    return jsonify({
        'success': True,
        'message': message
    })


@app.route('/api/visitor-log/<int:visitor_id>/exit', methods=['POST'])
@login_required
def visitor_exit(visitor_id):
    return jsonify({'success': False, 'message': 'Visitor exit recording has been retired'}), 410


@app.route('/api/family-members', methods=['POST'])
@login_required
def add_family_member():
    if current_user.user_type != 'resident':
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    data = request.get_json()
    
    family_member = FamilyMember(
        resident_id=current_user.id,
        name=data['name'],
        relationship=data['relationship'],
        age=data.get('age'),
        phone=data.get('phone'),
        society_name=current_user.society_name,
        flat_number=current_user.flat_number
    )
    
    db.session.add(family_member)
    db.session.commit()
    
    return jsonify({
        'success': True,
        'message': 'Family member added successfully',
        'member_id': family_member.id
    })


@app.route('/api/family-members', methods=['GET'])
@login_required
def get_family_members():
    if current_user.role == 'guard':
        flat_number = request.args.get('flat_number')
        if not flat_number: return jsonify({'success': False, 'message': 'Flat number required'}), 400
        # Guard usually sends uppercase via JS, but safe to check ilike
        members = FamilyMember.query.filter(FamilyMember.society_name==current_user.society_name, FamilyMember.flat_number.ilike(flat_number.strip())).all()
    elif current_user.user_type == 'resident':
        members = FamilyMember.query.filter_by(resident_id=current_user.id).all()
    elif current_user.role == 'admin':
        flat_number = request.args.get('flat_number')
        if flat_number:
            # --- FIX: Case-insensitive search for Admin ---
            members = FamilyMember.query.filter(
                FamilyMember.society_name == current_user.society_name,
                FamilyMember.flat_number.ilike(flat_number.strip())
            ).all()
        else:
            members = FamilyMember.query.filter_by(society_name=current_user.society_name).all()
    else:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    return jsonify({'success': True, 'family_members': [{'id': m.id, 'name': m.name, 'relationship': m.relationship, 'age': m.age, 'phone': m.phone, 'flat_number': m.flat_number} for m in members]})


@app.route('/api/family-members/<int:member_id>', methods=['DELETE'])
@login_required
def delete_family_member(member_id):
    member = FamilyMember.query.get(member_id)
    
    if not member or member.resident_id != current_user.id:
        return jsonify({
            'success': False,
            'message': 'Family member not found'
        }), 404
    
    db.session.delete(member)
    db.session.commit()
    
    return jsonify({
        'success': True,
        'message': 'Family member deleted successfully'
    })


@app.route('/api/vehicles', methods=['POST'])
@login_required
def add_vehicle():
    if current_user.user_type != 'resident':
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    data = request.get_json()
    
    vehicle = Vehicle(
        resident_id=current_user.id,
        vehicle_type=data['vehicle_type'],
        vehicle_number=data['vehicle_number'],
        vehicle_model=data.get('vehicle_model'),
        vehicle_color=data.get('vehicle_color'),
        society_name=current_user.society_name,
        flat_number=current_user.flat_number
    )
    
    db.session.add(vehicle)
    db.session.commit()
    
    return jsonify({
        'success': True,
        'message': 'Vehicle added successfully',
        'vehicle_id': vehicle.id
    })


@app.route('/api/vehicles', methods=['GET'])
@login_required
def get_vehicles():
    if current_user.role == 'guard':
        flat_number = request.args.get('flat_number')
        if not flat_number: return jsonify({'success': False, 'message': 'Flat number required'}), 400
        vehicles = Vehicle.query.filter(Vehicle.society_name==current_user.society_name, Vehicle.flat_number.ilike(flat_number.strip())).all()
    elif current_user.user_type == 'resident':
        vehicles = Vehicle.query.filter_by(resident_id=current_user.id).all()
    elif current_user.role == 'admin':
        flat_number = request.args.get('flat_number')
        if flat_number:
            # --- FIX: Case-insensitive search for Admin ---
            vehicles = Vehicle.query.filter(
                Vehicle.society_name == current_user.society_name,
                Vehicle.flat_number.ilike(flat_number.strip())
            ).all()
        else:
            vehicles = Vehicle.query.filter_by(society_name=current_user.society_name).all()
    else:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    return jsonify({'success': True, 'vehicles': [{'id': v.id, 'vehicle_type': v.vehicle_type, 'vehicle_number': v.vehicle_number, 'vehicle_model': v.vehicle_model, 'vehicle_color': v.vehicle_color, 'flat_number': v.flat_number} for v in vehicles]})


@app.route('/api/vehicles/<int:vehicle_id>', methods=['DELETE'])
@login_required
def delete_vehicle(vehicle_id):
    vehicle = Vehicle.query.get(vehicle_id)
    
    if not vehicle or vehicle.resident_id != current_user.id:
        return jsonify({
            'success': False,
            'message': 'Vehicle not found'
        }), 404
    
    db.session.delete(vehicle)
    db.session.commit()
    
    return jsonify({
        'success': True,
        'message': 'Vehicle deleted successfully'
    })


def shift_ist_label(value):
    if value is None:
        return 'Not recorded'
    value = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value
    return value.astimezone(SOCIETY_IST).strftime('%d %b, %I:%M %p').lstrip('0')


def shift_notification_message(report):
    return (f"{report.guard_name or 'Guard'} · Shift {report.shift_date}\n"
            f"Start: {shift_ist_label(report.shift_start_time)} · End: {shift_ist_label(report.shift_end_time)} (IST)\n"
            f"Visitors: {report.total_visitors or 0} · "
            f"{'Gate events noted' if (report.incidents or '').strip() else 'No gate events reported'}")


def shift_report_payload(report):
    start, end = report.shift_start_time, report.shift_end_time
    elapsed_minutes = int((end - start).total_seconds() // 60) if start and end and end > start else None
    return {
        'id': report.id, 'guard_name': report.guard_name, 'shift_date': report.shift_date,
        'shift_start_time': api_timestamp(start), 'shift_end_time': api_timestamp(end),
        'duration_minutes': elapsed_minutes,
        'total_visitors': report.total_visitors, 'total_service_providers': report.total_service_providers,
        'incidents': report.incidents, 'notes': report.notes, 'created_at': api_timestamp(report.created_at)
    }


def visible_shift_reports():
    if current_user.role not in ('guard', 'admin') or not current_user.society_name:
        return None
    query = ShiftReport.query.filter_by(society_name=current_user.society_name)
    return query.filter_by(guard_id=current_user.id) if current_user.role == 'guard' else query


@app.route('/api/shift-reports', methods=['POST'])
@login_required
def create_shift_report():
    if current_user.role != 'guard':
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    if not current_user.society_name:
        return jsonify({'success': False, 'message': 'Join a society before submitting a report'}), 403
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({'success': False, 'message': 'Enter valid shift report details'}), 400
    incidents, notes = data.get('incidents') or '', data.get('notes') or ''
    if any(not isinstance(value, str) or len(value) > 2000 for value in (incidents, notes)):
        return jsonify({'success': False, 'message': 'Report notes must be 2,000 characters or less'}), 400
    service_count = data.get('total_service_providers', 0)
    if type(service_count) is not int or not 0 <= service_count <= 100000:
        return jsonify({'success': False, 'message': 'Enter a valid service provider count'}), 400

    shift_date = data.get('shift_date') or society_today()
    try:
        local_midnight = datetime.strptime(shift_date, '%Y-%m-%d')
        if local_midnight.date().isoformat() != shift_date:
            raise ValueError
        start_utc = local_midnight.replace(tzinfo=SOCIETY_IST).astimezone(timezone.utc).replace(tzinfo=None)
        end_utc = start_utc + timedelta(days=1)
    except (TypeError, ValueError, OverflowError):
        return jsonify({'success': False, 'message': 'Enter a valid shift date'}), 400

    try:
        raw_start, raw_end = data.get('shift_start_time'), data.get('shift_end_time')
        shift_start = shift_time_utc(raw_start) if raw_start not in (None, '') else None
        shift_end = (shift_time_utc(raw_end) if raw_end not in (None, '')
                     else datetime.now(timezone.utc).replace(tzinfo=None))
    except (ValueError, OverflowError):
        return jsonify({'success': False, 'message': 'Enter valid shift start and end times'}), 400
    if shift_start is not None and shift_end <= shift_start:
        return jsonify({'success': False, 'message': 'Choose an end time after the start time'}), 400

    visits = VisitorLog.query.filter_by(guard_id=current_user.id, society_name=current_user.society_name)
    if shift_start is not None:
        # Snapshot actual check-ins during the submitted shift, including overnight shifts.
        checked_in = func.coalesce(VisitorLog.guard_check_in_time, VisitorLog.entry_time)
        visits = visits.filter(checked_in >= shift_start, checked_in < shift_end)
    else:
        # Older callers supplied only a report date and used the local day's visitor records.
        visits = visits.filter(VisitorLog.created_at >= start_utc, VisitorLog.created_at < end_utc)
    visitors_count = visits.count()

    report = ShiftReport(
        guard_id=current_user.id,
        guard_name=current_user.full_name,
        society_name=current_user.society_name,
        shift_date=shift_date,
        shift_start_time=shift_start,
        shift_end_time=shift_end,
        total_visitors=visitors_count,
        total_service_providers=service_count,
        incidents=incidents.strip(),
        notes=notes.strip()
    )
    
    db.session.add(report)
    db.session.commit()
    
    log_activity('Shift Report', f"Guard submitted shift report for {shift_date}", current_user)
    
    admins = User.query.filter_by(
        society_name=current_user.society_name,
        role='admin',
        is_approved=True
    ).all()
    
    report_id = report.id
    notice_message = shift_notification_message(report)
    for admin in admins:
        db.session.add(Notification(
            user_id=admin.id, title='New Shift Report Submitted', message=notice_message,
            notification_type='shift_report', society_name=current_user.society_name, related_id=report_id,
        ))
    admin_ids = [admin.id for admin in admins]
    db.session.commit()
    for admin_id in admin_ids:
        emit_notification(admin_id, {'type': 'shift_report'})

    return jsonify({
        'success': True,
        'message': 'Shift report submitted successfully',
        'report_id': report.id
    })


@app.route('/api/shift-reports', methods=['GET'])
@login_required
def get_shift_reports():
    query = visible_shift_reports()
    if query is None:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    query = query.order_by(ShiftReport.created_at.desc(), ShiftReport.id.desc())
    if request.args.get('limit'):
        query = query.limit(max(1, min(request.args.get('limit', default=30, type=int), 50)))
    return jsonify({'success': True, 'reports': [shift_report_payload(r) for r in query.all()]})


@app.route('/api/shift-reports/<int:report_id>', methods=['GET'])
@login_required
def get_shift_report(report_id):
    query = visible_shift_reports()
    if query is None:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    report = query.filter_by(id=report_id).first()
    if report is None:
        return jsonify({'success': False, 'message': 'Shift report not found'}), 404
    return jsonify({'success': True, 'report': shift_report_payload(report)})


@app.route('/api/business/societies', methods=['POST'])
@login_required
def add_business_society():
    if current_user.user_type != 'business':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    pending = ApprovalRequest.query.filter_by(requester_id=current_user.id,
        user_type='business', status='pending').first()
    if not pending:
        db.session.add(ApprovalRequest(requester_id=current_user.id, requester_name=current_user.full_name,
            requester_email=current_user.email, user_type='business', society_name=''))
        db.session.commit()
    return jsonify({'success': True, 'message': 'Society placement request submitted for review', 'pending': True})


@app.route('/api/business/societies', methods=['GET'])
@login_required
def get_business_societies():
    if current_user.user_type != 'business':
        return jsonify({
            'success': False,
            'message': 'Unauthorized'
        }), 403
    
    societies = BusinessSociety.query.filter_by(business_id=current_user.id).all()
    
    return jsonify({
        'success': True,
        'societies': [{
            'id': s.id,
            'society_name': s.society_name,
            'created_at': api_timestamp(s.created_at) if s.created_at else None
        } for s in societies]
    })


@app.route('/api/business/societies/<int:society_id>', methods=['DELETE'])
@login_required
def delete_business_society(society_id):
    return jsonify({'success': False, 'message': 'Contact Urvoic support to remove a society placement'}), 403


@app.route('/api/payments', methods=['POST'])
@login_required
def create_payment():
    if current_user.role != 'admin' or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Only society admins can issue bills'}), 403
    data = request.get_json(silent=True) or {}
    amount = parse_amount(data.get('amount'))
    payer_id = data.get('payer_id')
    payer = db.session.get(User, payer_id) if isinstance(payer_id, int) else None
    if amount is None:
        return jsonify({'success': False, 'message': 'Enter a positive amount'}), 400
    if not payer or payer.role != 'resident' or not payer.is_approved or payer.society_name != current_user.society_name:
        return jsonify({'success': False, 'message': 'Resident not found'}), 404
    payment = Payment(payer_id=payer.id, payer_name=payer.full_name, payee_id=current_user.id,
        payee_name=current_user.full_name, amount=amount, payment_type='society_bill',
        description=data.get('description'), society_name=payer.society_name, status='pending',
        due_date=data.get('due_date'))
    db.session.add(payment)
    db.session.commit()
    log_activity('Bill issued', f'Bill #{payment.id} issued to {payer.full_name}', current_user)
    return jsonify({'success': True, 'message': 'Bill created', 'payment_id': payment.id})


SOCIETY_PAYMENT_TYPES = ('society_bill', 'maintenance')


def can_read_payment_proof(payment):
    return bool(payment and payment.payment_type in SOCIETY_PAYMENT_TYPES and payment.society_name
                and current_user.is_approved and payment.society_name == current_user.society_name
                and (current_user.role == 'admin'
                     or (current_user.role == 'resident' and payment.payer_id == current_user.id)))


def payment_proof_metadata(proof):
    if not proof:
        return None
    return {
        'status': proof.status, 'note': proof.note, 'review_note': proof.review_note,
        'submitted_at': api_timestamp(proof.submitted_at), 'reviewed_at': api_timestamp(proof.reviewed_at),
        'photo_url': url_for('payment_proof_photo', payment_id=proof.payment_id)
    }


@app.route('/api/payments', methods=['GET'])
@login_required
def get_payments():
    payment_type = request.args.get('type')
    status = request.args.get('status')
    
    query = Payment.query.filter(Payment.payment_type.in_(['society_bill', 'maintenance']))
    
    if current_user.role == 'admin':
        query = query.filter_by(society_name=current_user.society_name)
    elif current_user.role == 'resident':
        query = query.filter_by(payer_id=current_user.id, society_name=current_user.society_name)
    else:
        return jsonify({'success': False, 'message': 'Payments are available to residents and society admins'}), 403
    
    if payment_type:
        query = query.filter_by(payment_type=payment_type)
    if status:
        query = query.filter_by(status=status)
    
    payments = query.order_by(Payment.created_at.desc()).all()
    
    ids = [p.id for p in payments]
    proofs = {proof.payment_id: proof for proof in PaymentProof.query.filter(PaymentProof.payment_id.in_(ids)).all()} if ids else {}
    checkouts = ({row[0] for row in db.session.query(PaymentCheckout.payment_id)
                  .filter(PaymentCheckout.payment_id.in_(ids)).all()} if ids and current_user.role == 'resident' else set())
    payment_list = []
    for p in payments:
        proof = proofs.get(p.id)
        awaiting_review = proof is not None and proof.status == 'submitted'
        payer = User.query.get(p.payer_id) if p.payer_id else None
        payment_list.append({
            'id': p.id,
            'payer_name': p.payer_name,
            'payee_name': p.payee_name,
            'amount': p.amount,
            'payment_type': p.payment_type,
            'photo_url': url_for('payment_photo', payment_id=p.id) if p.attachment_id else None,
            'online_available': (p.payer_id == current_user.id and p.status == 'pending'
                                 and not awaiting_review and society_checkout_enabled(p)),
            'proof': payment_proof_metadata(proof),
            'can_submit_proof': (current_user.role == 'resident' and can_read_payment_proof(p)
                                 and p.status == 'pending' and not awaiting_review and p.id not in checkouts),
            'payment_method': p.payment_method,
            'description': p.description,
            'status': p.status,
            'due_date': p.due_date,
            'flat_number': payer.flat_number if payer else 'N/A',
            'paid_date': api_timestamp(p.paid_date) if p.paid_date else None,
            'created_at': api_timestamp(p.created_at) if p.created_at else None
        })
    
    return jsonify({
        'success': True,
        'payments': payment_list
    })


def razorpay_credentials():
    key = os.environ.get('RAZORPAY_KEY_ID')
    secret = os.environ.get('RAZORPAY_KEY_SECRET')
    return (key, secret) if key and secret else None


PLATFORM_BILL_TYPES = {'society_admin': 'platform_fee', 'business': 'business_platform_fee'}
PAYER_PAYMENT_TYPES = {
    'resident': frozenset(('society_bill', 'maintenance')),
    'admin': frozenset((PLATFORM_BILL_TYPES['society_admin'],)),
    'business': frozenset((PLATFORM_BILL_TYPES['business'],)),
}


def current_user_can_pay(payment):
    return bool(payment and payment.payer_id == current_user.id
                and payment.payment_type in PAYER_PAYMENT_TYPES.get(current_user.role, ()))


def society_checkout_enabled(payment):
    allowed = {name.strip() for name in os.environ.get('RAZORPAY_SOCIETIES', '').split(',') if name.strip()}
    if not payment.amount or payment.amount < 1:
        return False
    if payment.payment_type in PLATFORM_BILL_TYPES.values():
        return bool(razorpay_credentials() and os.environ.get('RAZORPAY_PLATFORM_ENABLED', '').lower() == 'true')
    return bool(razorpay_credentials() and payment.payment_type in ('society_bill', 'maintenance')
                and payment.society_name in allowed)


def razorpay_request(method, path, credentials, **options):
    response = requests.request(method, f'https://api.razorpay.com/v1/{path}',
                                auth=credentials, timeout=10, **options)
    response.raise_for_status()
    return response.json()


def settle_gateway_payment(checkout, gateway_payment):
    payment = db.session.get(Payment, checkout.payment_id, with_for_update=True)
    db.session.refresh(checkout)
    if (gateway_payment.get('order_id') != checkout.order_id
            or gateway_payment.get('amount') != checkout.amount_paise
            or gateway_payment.get('currency') != 'INR'
            or gateway_payment.get('status') != 'captured'
            or gateway_payment.get('amount_refunded', 0) != 0
            or not gateway_payment.get('id')):
        return jsonify({'success': False, 'message': 'Payment capture could not be verified'}), 409
    if payment.status == 'paid':
        if checkout.gateway_payment_id == gateway_payment['id']:
            return jsonify({'success': True, 'message': 'Payment already confirmed'})
        return jsonify({'success': False, 'message': 'Payment requires reconciliation'}), 409
    checkout.gateway_payment_id = gateway_payment['id']
    payment.status = 'paid'
    payment.paid_date = datetime.utcnow()
    payment.payment_method = 'razorpay'
    db.session.commit()
    return jsonify({'success': True, 'message': 'Payment confirmed'})


@app.route('/api/payments/<int:payment_id>/verify', methods=['POST'])
@login_required
def verify_payment(payment_id):
    if current_user.role not in PAYER_PAYMENT_TYPES:
        return jsonify({'success': False, 'message': 'Only eligible bill recipients may pay'}), 403
    credentials = razorpay_credentials()
    if not credentials:
        return jsonify({'success': False, 'message': 'Online payments are unavailable'}), 503
    payment = db.session.get(Payment, payment_id)
    checkout = db.session.get(PaymentCheckout, payment_id)
    if not current_user_can_pay(payment) or not checkout:
        return jsonify({'success': False, 'message': 'Payment not found'}), 404
    data = request.get_json(silent=True) or {}
    gateway_id = data.get('razorpay_payment_id')
    signature = data.get('razorpay_signature')
    if not isinstance(gateway_id, str) or not re.fullmatch(r'pay_[A-Za-z0-9]+', gateway_id) or not isinstance(signature, str):
        return jsonify({'success': False, 'message': 'Payment verification details are invalid'}), 400
    expected = hmac.new(credentials[1].encode(), f'{checkout.order_id}|{gateway_id}'.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected.encode('ascii'), signature.encode()):
        return jsonify({'success': False, 'message': 'Payment verification failed'}), 400
    try:
        gateway_payment = razorpay_request('GET', f'payments/{gateway_id}', credentials)
    except (requests.RequestException, ValueError):
        return jsonify({'success': False, 'message': 'Payment verification temporarily unavailable'}), 502
    return settle_gateway_payment(checkout, gateway_payment)


@app.route('/api/payments/razorpay/webhook', methods=['POST'])
def razorpay_webhook():
    secret = os.environ.get('RAZORPAY_WEBHOOK_SECRET')
    if not secret:
        return jsonify({'success': False}), 503
    expected = hmac.new(secret.encode(), request.get_data(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected.encode('ascii'), request.headers.get('X-Razorpay-Signature', '').encode()):
        return jsonify({'success': False}), 401
    event = request.get_json(silent=True) or {}
    if event.get('event') != 'payment.captured':
        return jsonify({'success': True})
    entity = event.get('payload', {}).get('payment', {}).get('entity', {})
    checkout = PaymentCheckout.query.filter_by(order_id=entity.get('order_id')).first()
    return settle_gateway_payment(checkout, entity) if checkout else (jsonify({'success': False}), 404)


@app.route('/api/payments/<int:payment_id>/proof', methods=['POST'])
@login_required
def submit_payment_proof(payment_id):
    if current_user.role != 'resident':
        return jsonify({'success': False, 'message': 'Only the resident billed can submit proof'}), 403
    payment = db.session.get(Payment, payment_id, with_for_update=True)
    if not can_read_payment_proof(payment):
        return jsonify({'success': False, 'message': 'Bill not found'}), 404
    proof = db.session.get(PaymentProof, payment.id)
    if (payment.status != 'pending' or db.session.get(PaymentCheckout, payment.id)
            or (proof and proof.status != 'rejected')):
        return jsonify({'success': False, 'message': 'This bill cannot accept new proof right now'}), 409
    data = request.get_json(silent=True) or {}
    note = data.get('note', '')
    if not isinstance(note, str) or len(note.strip()) > 500:
        return jsonify({'success': False, 'message': 'Keep the payment note within 500 characters'}), 400
    try:
        photo = prepare_photo(data.get('photo'))
        if not photo:
            raise ValueError('Attach a payment screenshot or photo')
    except ValueError as error:
        return jsonify({'success': False, 'message': str(error)}), 400
    stored = store_photo(photo)
    previous = proof.photo if proof else None
    if not proof:
        proof = PaymentProof(payment_id=payment.id)
        db.session.add(proof)
    proof.photo = stored
    proof.note = note.strip()
    proof.status = 'submitted'
    proof.submitted_at = datetime.utcnow()
    proof.reviewed_at = None
    proof.reviewer_id = None
    proof.review_note = ''
    admins = User.query.filter_by(society_name=payment.society_name, role='admin', is_approved=True).all()
    for admin in admins:
        db.session.add(Notification(
            user_id=admin.id, society_name=payment.society_name, related_id=payment.id,
            notification_type='payment_proof_received', title='Payment proof received',
            message=f'Bill #{payment.id}: payment proof is waiting for review.'
        ))
    try:
        log_activity('Payment Proof Submitted', f'Resident submitted proof for bill {payment.id}', current_user)
    except SQLAlchemyError:
        db.session.rollback()
        remove_stored_photo(stored)
        raise
    if previous and previous != stored:
        remove_stored_photo(previous)
    for admin in admins:
        emit_notification(admin.id, {'type': 'payment_proof_received'})
    return jsonify({'success': True, 'message': 'Payment proof sent for Admin review'}), 201


@app.route('/api/payments/<int:payment_id>/proof/review', methods=['POST'])
@login_required
def review_payment_proof(payment_id):
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Only a society admin can review proof'}), 403
    payment = db.session.get(Payment, payment_id, with_for_update=True)
    proof = db.session.get(PaymentProof, payment.id) if can_read_payment_proof(payment) else None
    if not proof:
        return jsonify({'success': False, 'message': 'Payment proof not found'}), 404
    if payment.payer_id == current_user.id:
        return jsonify({'success': False, 'message': 'Another society admin must review your proof'}), 403
    if payment.status != 'pending' or proof.status != 'submitted' or db.session.get(PaymentCheckout, payment.id):
        return jsonify({'success': False, 'message': 'This proof is no longer awaiting review'}), 409
    data = request.get_json(silent=True) or {}
    action, note = data.get('action'), data.get('note', '')
    if action not in ('approve', 'reject') or not isinstance(note, str) or len(note.strip()) > 500:
        return jsonify({'success': False, 'message': 'Choose approve or reject and keep the note within 500 characters'}), 400

    proof.status = 'approved' if action == 'approve' else 'rejected'
    proof.review_note = note.strip()
    proof.reviewed_at = datetime.utcnow()
    proof.reviewer_id = current_user.id
    if action == 'approve':
        payment.status = 'paid'
        payment.payment_method = 'offline_proof'
        payment.paid_date = proof.reviewed_at
        title, message = 'Payment proof approved', f'Bill #{payment.id} has been marked paid.'
    else:
        title, message = 'Payment proof needs correction', f'Bill #{payment.id} is still due. Open Payments & Bills to see the review.'
    Notification.query.filter_by(society_name=payment.society_name, related_id=payment.id,
                                 notification_type='payment_proof_received', is_read=False).update({'is_read': True})
    db.session.add(Notification(user_id=payment.payer_id, society_name=payment.society_name, related_id=payment.id,
                                notification_type='payment_proof_reviewed', title=title, message=message))
    payer_id = payment.payer_id
    log_activity('Payment Proof Reviewed', f'{proof.status.capitalize()} proof for bill {payment.id}', current_user)
    emit_notification(payer_id, {'type': 'payment_proof_reviewed'})
    return jsonify({'success': True, 'message': title})


@app.route('/api/payments/<int:payment_id>/proof/photo')
@login_required
def payment_proof_photo(payment_id):
    payment = db.session.get(Payment, payment_id)
    proof = db.session.get(PaymentProof, payment_id) if can_read_payment_proof(payment) else None
    return image_response(proof.photo if proof else None)


@app.route('/api/payments/<int:payment_id>/pay', methods=['POST'])
@login_required
def pay_payment(payment_id):
    if current_user.role not in PAYER_PAYMENT_TYPES:
        return jsonify({'success': False, 'message': 'Only eligible bill recipients may pay'}), 403
    payment = db.session.get(Payment, payment_id, with_for_update=True)
    if not current_user_can_pay(payment):
        return jsonify({'success': False, 'message': 'Payment not found'}), 404
    if payment.status != 'pending':
        return jsonify({'success': False, 'message': 'Bill is not pending'}), 409
    if payment.payment_type in SOCIETY_PAYMENT_TYPES:
        proof = db.session.get(PaymentProof, payment.id)
        if proof and proof.status == 'submitted':
            return jsonify({'success': False, 'message': 'Payment proof is awaiting Admin review'}), 409
    credentials = razorpay_credentials()
    if not credentials or not society_checkout_enabled(payment):
        return jsonify({'success': False, 'message': 'Online payment is unavailable for this bill. Contact Urvoic for platform bills or your society for society bills.'}), 409
    try:
        amount = Decimal(str(payment.amount)) * 100
        if not amount.is_finite() or amount != amount.to_integral_value() or not 100 <= amount <= 2147483647:
            raise ValueError('Invalid checkout amount')
        paise = int(amount)
    except (InvalidOperation, ValueError):
        return jsonify({'success': False, 'message': 'Invalid bill amount'}), 400
    checkout = db.session.get(PaymentCheckout, payment_id)
    if not checkout:
        try:
            order = razorpay_request('POST', 'orders', credentials, json={
                'amount': paise, 'currency': 'INR', 'receipt': f'urvoic-{payment.id}',
            })
            checkout = PaymentCheckout(payment_id=payment.id, order_id=order['id'], amount_paise=paise)
            db.session.add(checkout)
            db.session.commit()
        except (requests.RequestException, KeyError, ValueError):
            db.session.rollback()
            return jsonify({'success': False, 'message': 'Could not open checkout. Try again shortly.'}), 502
    return jsonify({'success': True, 'key': credentials[0], 'order_id': checkout.order_id,
                    'amount': checkout.amount_paise, 'currency': 'INR'})


@app.route('/api/payments/mark-paid', methods=['POST'])
@login_required
def admin_mark_payment_paid():
    return mark_payment_paid()


def bill_form_values(data):
    title = data.get('title')
    description = data.get('description', '')
    due_date = data.get('due_date')
    raw_amount = data.get('amount')
    amount = None if isinstance(raw_amount, bool) else parse_amount(raw_amount)
    if not isinstance(title, str) or not title.strip() or len(title.strip()) > 150:
        raise ValueError('Enter a bill title of up to 150 characters')
    if not isinstance(description, str) or len(description) > 2000:
        raise ValueError('Enter a bill description of up to 2,000 characters')
    if amount is None or Decimal(str(amount)) * 100 != (Decimal(str(amount)) * 100).to_integral_value():
        raise ValueError('Enter a positive amount with up to two decimal places')
    try:
        if datetime.strptime(due_date, '%Y-%m-%d').date().isoformat() != due_date:
            raise ValueError
    except (ValueError, TypeError):
        raise ValueError('Enter a valid due date') from None
    return title.strip(), description.strip(), amount, due_date


def enqueue_bill(payer, title, description, amount, due_date, payment_type, attachment=None):
    # A platform bill to a business is not connected to its society placements.
    society_name = None if payment_type == PLATFORM_BILL_TYPES['business'] else payer.society_name
    payment = Payment(payer_id=payer.id, payer_name=payer.full_name, payee_id=current_user.id,
        payee_name=current_user.full_name, amount=amount, payment_type=payment_type,
        description=title + (' - ' + description if description else ''), society_name=society_name,
        status='pending', due_date=due_date, attachment_id=attachment.id if attachment else None)
    db.session.add(payment)
    db.session.flush()
    business_bill = payment_type == PLATFORM_BILL_TYPES['business']
    db.session.add(Notification(user_id=payer.id, title='New business platform bill' if business_bill else 'New bill',
        message=f'{title}: INR {amount:,.2f} due on {due_date}',
        notification_type='business_platform_bill' if business_bill else 'payment',
        society_name=society_name, related_id=payment.id))
    return payment


@app.route('/api/payments/<int:payment_id>/photo')
@login_required
def payment_photo(payment_id):
    payment = db.session.get(Payment, payment_id)
    if not payment or not payment.attachment_id:
        return image_response(None)
    if payment.payment_type in PLATFORM_BILL_TYPES.values():
        allowed = (current_user.id == payment.payee_id and current_user.role == 'super_admin') or current_user_can_pay(payment)
    elif payment.payment_type in ('society_bill', 'maintenance'):
        allowed = (current_user.role == 'admin' and payment.society_name == current_user.society_name) or (
            current_user.role == 'resident' and payment.payer_id == current_user.id
            and payment.society_name == current_user.society_name)
    else:
        allowed = False
    attachment = db.session.get(BillAttachment, payment.attachment_id) if allowed else None
    if not attachment:
        return image_response(None)
    response = image_response(attachment.photo)
    response.cache_control.private = True
    response.cache_control.no_store = True
    return response


@app.route('/api/admin/bill-recipients')
@login_required
def bill_recipients():
    if current_user.role != 'admin' or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    users = User.query.filter_by(role='resident', user_type='resident', society_name=current_user.society_name,
        is_approved=True).filter(User.flat_number != '').order_by(User.flat_number, User.full_name).all()
    return jsonify({'success': True, 'residents': [{'id': user.id, 'name': user.full_name, 'flat': user.flat_number}
                                                  for user in users]})


@app.route('/api/platform-bills', methods=['GET', 'POST'])
@login_required
def platform_bills():
    role = current_user.role
    if role not in ('super_admin', 'admin', 'business'):
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    if request.method == 'POST':
        if role != 'super_admin':
            return jsonify({'success': False, 'message': 'Unauthorized'}), 403
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({'success': False, 'message': 'Enter valid bill details'}), 400
        recipient_type = data.get('recipient_type', 'society_admin')
        if not isinstance(recipient_type, str) or recipient_type not in PLATFORM_BILL_TYPES:
            return jsonify({'success': False, 'message': 'Select a valid recipient type'}), 400
        recipient_id = data.get('recipient_id')
        recipient = db.session.get(User, recipient_id) if type(recipient_id) is int else None
        if recipient_type == 'business':
            if not recipient or recipient.role != 'business' or recipient.user_type != 'business' or not recipient.is_approved:
                return jsonify({'success': False, 'message': 'Select an active business account'}), 404
        elif not recipient or recipient.role != 'admin' or not recipient.is_approved or not recipient.society_name:
            return jsonify({'success': False, 'message': 'Select an active society admin'}), 404
        try:
            title, description, amount, due_date = bill_form_values(data)
        except ValueError as error:
            return jsonify({'success': False, 'message': str(error)}), 400
        payment = enqueue_bill(recipient, title, description, amount, due_date, PLATFORM_BILL_TYPES[recipient_type])
        db.session.commit()
        return jsonify({'success': True, 'message': 'Platform bill sent', 'payment_id': payment.id}), 201

    query = Payment.query.filter(Payment.payment_type.in_(tuple(PLATFORM_BILL_TYPES.values())))
    if role != 'super_admin':
        query = query.filter_by(payer_id=current_user.id).filter(Payment.payment_type.in_(PAYER_PAYMENT_TYPES[role]))
    bills = query.order_by(Payment.created_at.desc(), Payment.id.desc()).all()
    business_payers = {}
    if role == 'super_admin':
        payer_ids = {item.payer_id for item in bills if item.payment_type == PLATFORM_BILL_TYPES['business']}
        if payer_ids:
            business_payers = dict(db.session.query(User.id, User.business_name).filter(User.id.in_(payer_ids)).all())
    return jsonify({'success': True, 'bills': [{
        'id': item.id, 'description': item.description, 'amount': item.amount, 'status': item.status,
        'society': item.society_name, 'payer_name': item.payer_name, 'payee_name': item.payee_name,
        'recipient_type': 'business' if item.payment_type == PLATFORM_BILL_TYPES['business'] else 'society_admin',
        'business_name': business_payers.get(item.payer_id),
        'due_date': item.due_date, 'paid_date': api_timestamp(item.paid_date),
        'method': item.payment_method,
        'online_available': current_user_can_pay(item) and item.status == 'pending' and society_checkout_enabled(item),
    } for item in bills]})


@app.route('/api/super-admin/business-bill-recipients')
@login_required
def business_bill_recipients():
    if current_user.role != 'super_admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    businesses = User.query.filter_by(role='business', user_type='business', is_approved=True).order_by(
        User.business_name, User.full_name, User.id).all()
    return jsonify({'success': True, 'businesses': [
        {'id': user.id, 'name': user.business_name or user.full_name, 'owner': user.full_name, 'email': user.email}
        for user in businesses
    ]})


@app.route('/api/platform-bills/<int:payment_id>/record-payment', methods=['POST'])
@login_required
def record_platform_payment(payment_id):
    if current_user.role != 'super_admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    item = db.session.get(Payment, payment_id, with_for_update=True)
    if not item or item.payment_type not in PLATFORM_BILL_TYPES.values():
        return jsonify({'success': False, 'message': 'Platform bill not found'}), 404
    method = (request.get_json(silent=True) or {}).get('method')
    if method not in ('bank_transfer', 'cash', 'upi'):
        return jsonify({'success': False, 'message': 'Choose the method used to receive payment'}), 400
    if item.status == 'paid':
        return jsonify({'success': True, 'message': 'Payment already recorded'})
    if item.status != 'pending' or db.session.get(PaymentCheckout, payment_id):
        return jsonify({'success': False, 'message': 'This bill requires payment reconciliation'}), 409
    item.status, item.paid_date, item.payment_method = 'paid', datetime.utcnow(), method
    db.session.commit()
    return jsonify({'success': True, 'message': 'Payment receipt recorded'})


@app.route('/api/admin/create-bill', methods=['POST'])
@login_required
def admin_create_bill():
    if current_user.role != 'admin' or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    data = request.get_json(silent=True) or {}
    try:
        title, description, amount, due_date = bill_form_values(data)
        photo = prepare_photo(data.get('photo'))
    except ValueError as error:
        return jsonify({'success': False, 'message': str(error)}), 400
    residents = User.query.filter_by(role='resident', user_type='resident', society_name=current_user.society_name,
        is_approved=True).filter(User.flat_number != '')
    recipient_id = data.get('recipient_id')
    if recipient_id is not None:
        if type(recipient_id) is not int:
            return jsonify({'success': False, 'message': 'Select a valid host'}), 400
        residents = residents.filter_by(id=recipient_id)
    recipients = residents.all()
    if not recipients:
        return jsonify({'success': False, 'message': 'No eligible residents found'}), 404
    attachment = BillAttachment(photo=store_photo(photo)) if photo else None
    if attachment:
        db.session.add(attachment)
        db.session.flush()
    for resident in recipients:
        enqueue_bill(resident, title, description, amount, due_date, 'society_bill', attachment)
    db.session.commit()
    log_activity('Bill Created', f'Created {title} for {len(recipients)} resident(s)', current_user)
    return jsonify({'success': True, 'message': 'Bill sent', 'bills_created': len(recipients)})


@app.cli.command('create-super-admin')
@click.argument('email')
@click.option('--name', default='Urvoic Super Admin', show_default=True)
@click.option('--reset-password', is_flag=True, help='Set a new password for the existing account.')
def create_super_admin(email, name, reset_password):
    """Provision the platform administrator or reset its password from the server shell."""
    email = email.strip().lower()
    if '@' not in email or len(email) > 120 or not name.strip() or len(name) > 100:
        raise click.ClickException('Enter a valid email and name.')
    account = User.query.filter_by(role='super_admin').one_or_none()
    if reset_password:
        if not account or account.email.lower() != email:
            raise click.ClickException('Enter the registered email for the existing account.')
    else:
        if account:
            raise click.ClickException('The platform administrator account already exists.')
        if User.query.filter(func.lower(User.email) == email).first():
            raise click.ClickException('This email already belongs to an account.')
        account = User(email=email, full_name=name.strip(), phone='', user_type='super_admin',
                       role='super_admin', is_approved=True)
        db.session.add(account)

    password = click.prompt('Password', hide_input=True, confirmation_prompt=True)
    if len(password) < 15:
        raise click.ClickException('Use a unique password of at least 15 characters.')
    account.set_password(password)
    db.session.commit()
    click.echo('Password updated.' if reset_password else 'Super Admin created.')


@app.route('/dashboard/super-admin')
@login_required
def super_admin_dashboard():
    if current_user.role != 'super_admin':
        return redirect(url_for('index'))
    return render_template('super_admin_dashboard.html')


def record_business_membership_event(account, society, society_name, event_type):
    db.session.add(BusinessMembershipEvent(
        business_id=account.id, society_id=society.id if society else None,
        actor_id=current_user.id, business_name=account.business_name or account.full_name,
        society_name=society_name, event_type=event_type,
    ))


def place_business_in_society(account, society):
    # Every placement/revocation locks the provider first to serialize writes for this pair.
    membership = BusinessSociety.query.filter_by(business_id=account.id, society_name=society.name).first()
    if membership:
        return membership, False
    last_event = BusinessMembershipEvent.query.filter_by(
        business_id=account.id, society_id=society.id
    ).order_by(BusinessMembershipEvent.created_at.desc(), BusinessMembershipEvent.id.desc()).first()
    event = 'restored' if last_event and last_event.event_type == 'revoked' else 'assigned'
    membership = BusinessSociety(business_id=account.id, society_name=society.name)
    db.session.add(membership)
    record_business_membership_event(account, society, society.name, event)
    return membership, True


@app.route('/api/super-admin/overview')
@login_required
def super_admin_overview():
    if current_user.role != 'super_admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    societies = Society.query.order_by(Society.name).all()
    accounts = User.query.filter(User.role != 'super_admin').order_by(User.id.desc()).limit(200).all()
    society_admins = User.query.filter_by(role='admin').filter(User.society_name.is_not(None)).order_by(
        User.society_name, User.full_name).all()
    pending = ApprovalRequest.query.join(User, User.id == ApprovalRequest.requester_id).filter(
        ApprovalRequest.user_type == 'business', ApprovalRequest.status == 'pending', eligible_verified_email()
    ).order_by(ApprovalRequest.created_at.desc()).all()
    memberships = BusinessSociety.query.join(User, User.id == BusinessSociety.business_id).add_entity(User).order_by(
        BusinessSociety.society_name, User.business_name
    ).all()
    eligible = User.query.filter_by(role='business', user_type='business', is_approved=True).filter(eligible_verified_email()).order_by(
        User.business_name, User.full_name, User.id
    ).all()
    active_ids = {provider.id for provider in eligible}
    society_names = {society.id: society.name for society in societies}
    active_pairs = {(membership.business_id, membership.society_name) for membership, _ in memberships}
    events = BusinessMembershipEvent.query.order_by(
        BusinessMembershipEvent.created_at.desc(), BusinessMembershipEvent.id.desc()
    ).limit(100).all()
    latest_pairs = set()
    history = []
    for item in events:
        pair = (item.business_id, item.society_id)
        current_society = society_names.get(item.society_id)
        restorable = bool(item.event_type == 'revoked' and pair not in latest_pairs
                          and item.business_id in active_ids and current_society
                          and (item.business_id, current_society) not in active_pairs)
        latest_pairs.add(pair)
        history.append({'id': item.id, 'business_id': item.business_id, 'society_id': item.society_id,
                        'business': item.business_name, 'society': item.society_name,
                        'event': item.event_type, 'created_at': api_timestamp(item.created_at),
                        'can_restore': restorable, 'current_society': current_society})
    return jsonify({'success': True,
        'societies': [{'id': item.id, 'name': item.name, 'admin_id': item.admin_id} for item in societies],
        'society_admins': [{'id': item.id, 'name': item.full_name, 'email': item.email, 'phone': item.phone,
                            'society': item.society_name, 'approved': bool(item.is_approved),
                            'primary': bool(item.is_main_admin)} for item in society_admins],
        'accounts': [{'id': item.id, 'name': item.business_name or item.full_name, 'email': item.email,
                      'role': item.role, 'approved': item.is_approved,
                      'society': item.society_name} for item in accounts],
        'requests': [{'id': item.id, 'name': item.requester_name, 'email': item.requester_email,
                      'society': item.society_name} for item in pending],
        'memberships': [{'id': item.id, 'business_id': owner.id,
                         'business': owner.business_name or owner.full_name,
                         'society': item.society_name, 'provider_active': bool(owner.is_approved)}
                        for item, owner in memberships],
        'active_businesses': [{'id': item.id, 'name': item.business_name or item.full_name,
                               'email': item.email} for item in eligible],
        'membership_history': history,
    })


@app.route('/api/super-admin/business-requests/<int:request_id>', methods=['POST'])
@login_required
def super_admin_review_business(request_id):
    if current_user.role != 'super_admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    data = request.get_json(silent=True) or {}
    action = data.get('action')
    if action not in ('approve', 'reject'):
        return jsonify({'success': False, 'message': 'Choose approve or reject'}), 400
    approval = db.session.get(ApprovalRequest, request_id, with_for_update=True)
    if not approval or approval.user_type != 'business' or approval.status != 'pending':
        return jsonify({'success': False, 'message': 'Pending business request not found'}), 404
    account = db.session.get(User, approval.requester_id, with_for_update=True)
    if action == 'approve':
        if account and not account_email_ready(account):
            return jsonify({'success': False, 'message': 'Provider must verify their email first'}), 409
        ids = data.get('society_ids')
        if not isinstance(ids, list) or not ids or any(type(item) is not int for item in ids):
            return jsonify({'success': False, 'message': 'Select at least one society'}), 400
        societies = Society.query.filter(Society.id.in_(set(ids))).all()
        if len(societies) != len(set(ids)):
            return jsonify({'success': False, 'message': 'One or more societies were not found'}), 404
        if not account or account.role != 'business' or account.user_type != 'business' or not account.is_approved:
            return jsonify({'success': False, 'message': 'Activate the provider before approving placement'}), 409
        for society in societies:
            place_business_in_society(account, society)
    approval.status = 'approved' if action == 'approve' else 'rejected'
    db.session.commit()
    log_activity('Business membership reviewed', f'{approval.requester_name} – {approval.society_name}: {approval.status}', current_user)
    return jsonify({'success': True, 'message': 'Business request ' + approval.status})


@app.route('/api/super-admin/business-memberships', methods=['POST'])
@login_required
def super_admin_assign_business():
    if current_user.role != 'super_admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    data = request.get_json(silent=True) or {}
    business_id, society_id = data.get('business_id'), data.get('society_id')
    if type(business_id) is not int or type(society_id) is not int:
        return jsonify({'success': False, 'message': 'Select a business and a society'}), 400
    account = db.session.get(User, business_id, with_for_update=True)
    if not account or account.role != 'business' or account.user_type != 'business':
        return jsonify({'success': False, 'message': 'Business provider not found'}), 404
    if not account.is_approved:
        return jsonify({'success': False, 'message': 'Enable this provider in Account access before assigning it'}), 409
    if not account_email_ready(account):
        return jsonify({'success': False, 'message': 'Provider must verify their email before placement'}), 409
    society = db.session.get(Society, society_id)
    if not society:
        return jsonify({'success': False, 'message': 'Society not found'}), 404
    membership, changed = place_business_in_society(account, society)
    db.session.commit()
    return jsonify({'success': True, 'membership_id': membership.id,
                    'message': 'Membership assigned' if changed else 'This business is already assigned to that society'}), (201 if changed else 200)


@app.route('/api/super-admin/business-memberships/<int:membership_id>', methods=['DELETE'])
@login_required
def super_admin_remove_business(membership_id):
    if current_user.role != 'super_admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    membership = db.session.get(BusinessSociety, membership_id)
    if not membership:
        return jsonify({'success': False, 'message': 'Membership not found'}), 404
    account = db.session.get(User, membership.business_id, with_for_update=True)
    membership = db.session.get(BusinessSociety, membership_id, populate_existing=True)
    if not account or not membership:
        return jsonify({'success': False, 'message': 'Membership not found'}), 404
    society_name = membership.society_name
    society = Society.query.filter_by(name=society_name).first()
    record_business_membership_event(account, society, society_name, 'revoked')
    # Tolerate legacy duplicate entries without leaving behind provider access.
    BusinessSociety.query.filter_by(business_id=account.id, society_name=society_name).delete()
    db.session.commit()
    log_activity('Business membership removed', f'Provider access removed for {society_name}', current_user)
    return jsonify({'success': True, 'message': 'Membership revoked. You can assign it again from Memberships.'})


@app.route('/api/super-admin/accounts/<int:user_id>', methods=['PUT'])
@login_required
def super_admin_account(user_id):
    if current_user.role != 'super_admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    account = db.session.get(User, user_id, with_for_update=True)
    active = (request.get_json(silent=True) or {}).get('active')
    if not isinstance(active, bool):
        return jsonify({'success': False, 'message': 'Choose an account status'}), 400
    if not account or account.role == 'super_admin':
        return jsonify({'success': False, 'message': 'Account not found'}), 404
    if active and not account_email_ready(account):
        return jsonify({'success': False, 'message': 'Account must verify its email before activation'}), 409
    account.is_approved = active
    if active and account.role in ('resident', 'guard'):
        ApprovalRequest.query.filter_by(requester_id=account.id, status='pending').update({'status': 'approved'})
    db.session.commit()
    log_activity('Account access changed', f'Account {account.id} {"enabled" if active else "suspended"}', current_user)
    return jsonify({'success': True, 'message': 'Account enabled' if active else 'Account suspended'})


@app.route('/dashboard/resident')
@login_required
def resident_dashboard():
    if not current_user.is_approved:
        return redirect(url_for('index'))
    if current_user.user_type != 'resident' or current_user.role not in [
            'resident', 'admin'
    ]:
        return redirect('/')
    if current_user.role == 'admin' and unread_role_change(current_user):
        return redirect(url_for('admin_dashboard'))
    return render_template('resident_dashboard.html', user=current_user)


@app.route('/dashboard/admin')
@login_required
def admin_dashboard():
    if not current_user.is_approved:
        return redirect(url_for('index'))
    if current_user.role == 'resident' and current_user.user_type == 'resident':
        return redirect(url_for('resident_dashboard'))
    if current_user.role != 'admin':
        return redirect('/')
    return render_template('admin_dashboard.html', user=current_user)


@app.route('/dashboard/guard')
@login_required
def guard_dashboard():
    if not current_user.is_approved:
        return redirect(url_for('index'))
    if current_user.role != 'guard':
        return redirect('/')
    return render_template('guard_dashboard.html', user=current_user)


@app.route('/dashboard/business')
@login_required
def business_dashboard():
    if not current_user.is_approved:
        return redirect(url_for('index'))
    if current_user.user_type != 'business':
        return redirect('/')
    return render_template('business_dashboard.html', user=current_user)


@app.route('/api/societies', methods=['GET'])
def search_societies():
    search_term = request.args.get('search', '').lower()
    societies = Society.query.outerjoin(User, User.id == Society.admin_id).filter(
        Society.name.ilike(f'%{search_term}%'), db.or_(User.id.is_(None), eligible_verified_email())
    ).order_by(Society.name).limit(50).all()
    
    return jsonify({
        'success': True,
        'societies': [{
            'id': s.id,
            'name': s.name,
            'address': s.address
        } for s in societies]
    })


def review_account(user_id, action, role=None):
    if current_user.role != 'admin' or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    user = db.session.get(User, user_id, with_for_update=True) if user_id else None
    if (not user or user.is_approved or user.society_name != current_user.society_name
            or user.role not in ('resident', 'guard') or (role and user.role != role)):
        return jsonify({'success': False, 'message': 'Pending member not found'}), 404
    requests = ApprovalRequest.query.filter_by(requester_id=user.id,
        society_name=current_user.society_name, status='pending')
    if action == 'approve':
        if not account_email_ready(user):
            return jsonify({'success': False, 'message': 'Applicant must verify their email first'}), 409
        user.is_approved = True
        requests.update({'status': 'approved', 'handled_by_id': current_user.id,
                         'handled_by_name': current_user.full_name, 'handled_at': datetime.utcnow()})
        recipient, society_name = user.email, user.society_name
        db.session.add(Notification(
            user_id=user.id, title='Society access approved',
            message=f'Your request to join {society_name} was approved. You now have access to your dashboard.',
            notification_type='society_application_approved', society_name=society_name,
        ))
        db.session.commit()
        emit_notification(user.id, {'type': 'society_application_approved'})
        email_status = send_society_approval_email(recipient, society_name)
        message = ('Request approved. An approval email was submitted.' if email_status == 'sent' else
                   'Request approved. Ask the applicant to sign in; their approval will appear in Urvoic.')
        return jsonify({'success': True, 'message': message, 'email_status': email_status})
    requests.delete()
    PasswordResetToken.query.filter_by(user_id=user.id).delete()
    GoogleIdentity.query.filter_by(user_id=user.id).delete()
    db.session.delete(user)
    db.session.commit()
    return jsonify({'success': True, 'message': 'Request rejected'})


def review_join_request(action):
    if current_user.role != 'admin' or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    request_id = (request.get_json(silent=True) or {}).get('request_id')
    approval = db.session.get(ApprovalRequest, request_id) if request_id else None
    if not approval or approval.user_type == 'business' or approval.society_name != current_user.society_name or approval.status != 'pending':
        return jsonify({'success': False, 'message': 'Pending request not found'}), 404
    return review_account(approval.requester_id, action)


@app.route('/api/admin/residents/pending', methods=['GET'])
@login_required
def get_pending_residents():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    pending = User.query.filter(
        User.user_type == 'resident',
        User.society_name == current_user.society_name,
        User.is_approved == False,
        User.role != 'guard', eligible_verified_email()
    ).all()
    
    return jsonify({
        'success': True,
        'pending_residents': [{
            'id': u.id,
            'full_name': u.full_name,
            'email': u.email,
            'phone': u.phone,
            'flat_number': u.flat_number,
            'created_at': u.id
        } for u in pending]
    })


@app.route('/api/admin/residents/approve', methods=['POST'])
@login_required
def approve_resident():
    return review_account((request.get_json(silent=True) or {}).get('user_id'), 'approve', 'resident')


@app.route('/api/admin/residents/reject', methods=['POST'])
@login_required
def reject_resident():
    return review_account((request.get_json(silent=True) or {}).get('user_id'), 'reject', 'resident')


@app.route('/api/admin/residents/all', methods=['GET'])
@login_required
def get_all_residents():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    residents = User.query.filter(
        User.user_type == 'resident',
        User.society_name == current_user.society_name,
        User.is_approved == True,
        User.role != 'guard'
    ).all()
    
    return jsonify({
        'success': True,
        'residents': [{
            'id': u.id,
            'full_name': u.full_name,
            'email': u.email,
            'phone': u.phone,
            'flat_number': u.flat_number,
            'role': u.role,
            'user_type': u.user_type,
            'is_main_admin': u.is_main_admin,
            'is_approved': u.is_approved
        } for u in residents]
    })


@app.route('/api/admin/guards/pending', methods=['GET'])
@login_required
def get_pending_guards():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    pending = User.query.filter(
        User.role == 'guard',
        User.society_name == current_user.society_name,
        User.is_approved.is_(False), eligible_verified_email()
    ).all()
    
    return jsonify({
        'success': True,
        'pending_guards': [{
            'id': u.id,
            'full_name': u.full_name,
            'email': u.email,
            'phone': u.phone
        } for u in pending]
    })


@app.route('/api/admin/guards/approve', methods=['POST'])
@login_required
def approve_guard():
    return review_account((request.get_json(silent=True) or {}).get('user_id'), 'approve', 'guard')


@app.route('/api/admin/guards/reject', methods=['POST'])
@login_required
def reject_guard():
    return review_account((request.get_json(silent=True) or {}).get('user_id'), 'reject', 'guard')


@app.route('/api/admin/guards/all', methods=['GET'])
@login_required
def get_all_guards():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    guards = User.query.filter(
        User.role == 'guard',
        User.society_name == current_user.society_name,
        User.is_approved == True
    ).all()
    
    return jsonify({
        'success': True,
        'guards': [{
            'id': u.id,
            'full_name': u.full_name,
            'email': u.email,
            'phone': u.phone,
            'user_type': u.user_type,
            'is_approved': u.is_approved
        } for u in guards]
    })


@app.route('/api/admin/approval-requests', methods=['GET'])
@login_required
def get_approval_requests():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    requests = ApprovalRequest.query.join(User, User.id == ApprovalRequest.requester_id).filter(
        ApprovalRequest.society_name == current_user.society_name,
        ApprovalRequest.status == 'pending', ApprovalRequest.user_type != 'business', eligible_verified_email()
    ).all()
    
    return jsonify({
        'success': True,
        'requests': [{
            'id': req.id,
            'requester_id': req.requester_id,
            'requester_name': req.requester_name,
            'requester_email': req.requester_email,
            'user_type': req.user_type,
            'created_at': api_timestamp(req.created_at)
        } for req in requests]
    })


@app.route('/api/admin/approve-join-request', methods=['POST'])
@login_required
def approve_join_request():
    return review_join_request('approve')


@app.route('/api/admin/reject-join-request', methods=['POST'])
@login_required
def reject_join_request():
    return review_join_request('reject')


@app.route('/api/admin/promote-resident', methods=['POST'])
@login_required
def promote_resident():
    return promote_resident_account()


def promote_resident_account(require_main_admin=False):
    if (current_user.role != 'admin' or not current_user.is_approved or not current_user.society_name
            or (require_main_admin and not current_user.is_main_admin)):
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403

    data = request.get_json(silent=True)
    user_id = data.get('user_id') if isinstance(data, dict) else None
    if type(user_id) is not int or user_id <= 0:
        return jsonify({'success': False, 'message': 'Invalid resident ID'}), 400
    user = User.query.filter_by(
        id=user_id, society_name=current_user.society_name, user_type='resident', is_approved=True
    ).with_for_update().first()
    if not user or user.role not in ('resident', 'admin'):
        return jsonify({'success': False, 'message': 'Resident not found'}), 404
    if user.role == 'admin':
        return jsonify({'success': True, 'message': 'This member is already an Admin'})

    user.is_main_admin = False
    record_role_change(user, 'admin', 'You’ve been promoted to Admin',
                       'You now have Admin access for your society.')
    target_id = user.id
    log_activity('Admin Promoted', f'Promoted {user.full_name} to Admin', current_user)
    socketio.emit('admin_promotion', room=f'user_{target_id}')

    return jsonify({'success': True, 'message': 'Resident promoted to Admin'})


@app.route('/api/admin/demote-admin', methods=['POST'])
@login_required
def demote_admin():
    return demote_admin_account()


def demote_admin_account(require_main_admin=False):
    if (current_user.role != 'admin' or not current_user.is_approved or not current_user.society_name
            or (require_main_admin and not current_user.is_main_admin)):
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403

    data = request.get_json(silent=True)
    user_id = data.get('user_id') if isinstance(data, dict) else None
    if type(user_id) is not int or user_id <= 0:
        return jsonify({'success': False, 'message': 'Invalid admin ID'}), 400
    user = User.query.filter_by(
        id=user_id, society_name=current_user.society_name, user_type='resident', is_approved=True
    ).with_for_update().first()
    if not user or user.role not in ('admin', 'resident'):
        return jsonify({'success': False, 'message': 'Admin not found'}), 404
    if user.id == current_user.id:
        return jsonify({'success': False, 'message': 'Cannot demote yourself'}), 400
    if user.is_main_admin:
        return jsonify({'success': False, 'message': 'The primary society admin cannot be demoted'}), 400
    if user.role == 'resident':
        return jsonify({'success': True, 'message': 'This member is already a Resident'})

    record_role_change(user, 'resident', 'Your role has changed to Resident',
                       'Your Admin access has ended. You still have Resident access to your society.')
    target_id = user.id
    log_activity('Admin Demoted', f'Demoted {user.full_name} to Resident', current_user)
    socketio.emit('admin_demotion', room=f'user_{target_id}')

    return jsonify({'success': True, 'message': 'Admin demoted to Resident'})


@app.route('/api/announcements/<int:ann_id>', methods=['PUT'])
@login_required
def update_announcement(ann_id):
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    ann = Announcement.query.get(ann_id)
    if not ann or ann.society_name != current_user.society_name:
        return jsonify({'success': False, 'message': 'Announcement not found'}), 404
    
    data = request.get_json()
    ann.title = data.get('title', ann.title)
    ann.content = data.get('content', ann.content)
    db.session.commit()
    
    return jsonify({'success': True, 'message': 'Announcement updated'})


@app.route('/api/announcements/<int:ann_id>', methods=['DELETE'])
@login_required
def delete_announcement(ann_id):
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    ann = Announcement.query.get(ann_id)
    if not ann or ann.society_name != current_user.society_name:
        return jsonify({'success': False, 'message': 'Announcement not found'}), 404
    
    db.session.delete(ann)
    db.session.commit()
    
    return jsonify({'success': True, 'message': 'Announcement deleted'})



@app.route('/api/visitors/pending', methods=['GET'])
@login_required
def get_pending_visitors_admin():
    if current_user.role not in ['admin', 'guard']:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    pending = retained_visitors().filter_by(
        society_name=current_user.society_name,
        permission_status='pending'
    ).order_by(VisitorLog.created_at.desc()).all()
    
    return jsonify({
        'success': True,
        'visitors': [{
            'id': v.id,
            'visitor_name': v.visitor_name,
            'visitor_phone': v.visitor_phone,
            'purpose': v.purpose,
            'flat_number': v.flat_number,
            'resident_approval_required': v.guard_id is not None,
            'can_decide_as_host': is_selected_visitor_host(v, current_user),
            'permission_status': v.permission_status,
            'entry_time': api_timestamp(v.entry_time) if v.entry_time else None,
            'created_at': api_timestamp(v.created_at) if v.created_at else None
        } for v in pending],
        'pending_visitors': [{
            'id': v.id,
            'visitor_name': v.visitor_name,
            'purpose': v.purpose,
            'flat_number': v.flat_number,
            'resident_approval_required': v.guard_id is not None,
            'can_decide_as_host': is_selected_visitor_host(v, current_user),
            'entry_time': api_timestamp(v.entry_time) if v.entry_time else None
        } for v in pending]
    })


@app.route('/api/visitors/approve', methods=['POST'])
@login_required
def approve_visitor_admin():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    data = request.get_json()
    visitor = db.session.get(VisitorLog, data['visitor_id'], with_for_update=True)
    
    if not can_view_visitor(visitor):
        return jsonify({'success': False, 'message': 'Visitor not found'}), 404
    
    if visitor.guard_id is not None:
        return jsonify({'success': False, 'message': 'The selected resident must decide this request'}), 403
    if visitor.status in ('inside', 'exited'):
        return jsonify({'success': False, 'message': 'Visit has already started'}), 409
    visitor.permission_status = 'approved'
    visitor.decision_at = datetime.utcnow()
    db.session.commit()
    
    return jsonify({'success': True, 'message': 'Visitor approved'})


@app.route('/api/visitors/reject', methods=['POST'])
@login_required
def reject_visitor_admin():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    data = request.get_json()
    visitor = db.session.get(VisitorLog, data['visitor_id'], with_for_update=True)
    
    if not can_view_visitor(visitor):
        return jsonify({'success': False, 'message': 'Visitor not found'}), 404
    
    if visitor.guard_id is not None:
        return jsonify({'success': False, 'message': 'The selected resident must decide this request'}), 403
    if visitor.status in ('inside', 'exited'):
        return jsonify({'success': False, 'message': 'Visit has already started'}), 409
    visitor.permission_status = 'rejected'
    visitor.status = 'rejected'
    visitor.decision_at = datetime.utcnow()
    db.session.commit()
    
    return jsonify({'success': True, 'message': 'Visitor rejected'})


@app.route('/api/visitors/mark-entry', methods=['POST'])
@login_required
def guard_mark_visitor_entry():
    return check_in_visitor((request.get_json(silent=True) or {}).get('visitor_id'))


@app.route('/api/visitors/mark-exit', methods=['POST'])
@login_required
def guard_mark_visitor_exit():
    return jsonify({'success': False, 'message': 'Visitor exit recording has been retired'}), 410


@app.route('/api/visitor-log/pre-approve', methods=['POST'])
@login_required
def preapprove_visitor():
    flat = (current_user.flat_number or '').strip().upper()
    society = current_user.society_name or ''
    if not is_household_user(current_user) or not current_user.is_approved or not society.strip() or not flat:
        return jsonify({'success': False, 'message': 'Only residents and society admins with a registered flat can pre-approve visitors'}), 403
    data = request.get_json(silent=True) or {}
    name, purpose, date = (data.get(key) for key in ('visitor_name', 'purpose', 'expected_date'))
    time = data.get('expected_time') or ''
    phone = data.get('visitor_phone') or ''
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > 100:
        return jsonify({'success': False, 'message': 'Enter a visitor name'}), 400
    if not isinstance(purpose, str) or not purpose.strip() or len(purpose.strip()) > 200:
        return jsonify({'success': False, 'message': 'Enter a visit purpose'}), 400
    try:
        if datetime.strptime(date, '%Y-%m-%d').date().isoformat() != date or date < society_today():
            raise ValueError
        if time and datetime.strptime(time, '%H:%M').strftime('%H:%M') != time:
            raise ValueError
    except (TypeError, ValueError):
        return jsonify({'success': False, 'message': 'Choose a valid visit date and time'}), 400
    if not isinstance(phone, str) or len(phone.strip()) > 20:
        return jsonify({'success': False, 'message': 'Enter a valid phone number'}), 400
    visitor = VisitorLog(visitor_name=name.strip(), visitor_phone=phone.strip(), purpose=purpose.strip(),
        flat_number=flat, society_name=society,
        resident_id=current_user.id, expected_date=date, expected_time=time,
        is_pre_approved=True, status='pending', permission_status='pre-approved')
    db.session.add(visitor)
    db.session.commit()
    socketio.emit('expected_visitor_added', {'visitor_id': visitor.id}, room=f'society_{society}')
    return jsonify({'success': True, 'message': 'Visitor pre-approved', 'visitor_id': visitor.id})


@app.route('/api/visitors/expected', methods=['GET'])
@login_required
def get_expected_visitors_guard():
    if current_user.role != 'guard':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    today = society_today()
    expected = retained_visitors().filter(
        VisitorLog.society_name == current_user.society_name,
        VisitorLog.permission_status.in_(['approved', 'allowed', 'pre-approved']),
        VisitorLog.status != 'inside',
        VisitorLog.status != 'exited',
        ((VisitorLog.expected_date == today) | VisitorLog.expected_date.is_(None) | (VisitorLog.expected_date == ''))
    ).order_by(VisitorLog.created_at.desc()).limit(100).all()
    
    return jsonify({
        'success': True,
        'visitors': [{
            'id': v.id,
            'visitor_name': v.visitor_name,
            'purpose': v.purpose,
            'flat_number': v.flat_number,
            'expected_date': v.expected_date,
            'expected_time': v.expected_time,
            'is_pre_approved': bool(v.is_pre_approved)
        } for v in expected]
    })


@app.route('/api/visitors/inside', methods=['GET'])
@login_required
def get_visitors_currently_inside():
    if current_user.role not in ['guard', 'admin']:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    inside = retained_visitors().filter(
        VisitorLog.society_name == current_user.society_name,
        VisitorLog.status == 'inside'
    ).all()
    
    return jsonify({
        'success': True,
        'visitors_inside': [{
            'id': v.id,
            'visitor_name': v.visitor_name,
            'purpose': v.purpose,
            'flat_number': v.flat_number,
            'entry_time': api_timestamp(v.entry_time) if v.entry_time else None
        } for v in inside]
    })


@app.route('/api/gates', methods=['GET'])
@login_required
def get_gates():
    if current_user.role not in ['guard', 'admin']:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    society_name = current_user.society_name
    
    gates = Gate.query.filter_by(society_name=society_name).all()
    
    if not gates:
        default_gates = [
            Gate(society_name=society_name, gate_name='Main Gate', status='closed'),
            Gate(society_name=society_name, gate_name='Gate B (Parking)', status='closed'),
            Gate(society_name=society_name, gate_name='Emergency Exit', status='closed')
        ]
        for gate in default_gates:
            db.session.add(gate)
        db.session.commit()
        gates = default_gates
    
    return jsonify({
        'success': True,
        'gates': [{
            'id': g.id,
            'gate_name': g.gate_name,
            'status': g.status,
            'updated_at': api_timestamp(g.updated_at) if g.updated_at else None,
            'updated_by_name': g.updated_by_name
        } for g in gates]
    })


@app.route('/api/gates/<int:gate_id>/status', methods=['POST'])
@login_required
def update_gate_status(gate_id):
    if current_user.role not in ('guard', 'admin') or not current_user.society_name:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    gate = db.session.get(Gate, gate_id)
    if not gate or gate.society_name != current_user.society_name:
        return jsonify({'success': False, 'message': 'Gate not found'}), 404
    status = (request.get_json(silent=True) or {}).get('status')
    if status not in ('open', 'closed'):
        return jsonify({'success': False, 'message': 'Invalid status'}), 400
    message = f'{gate.gate_name} is now {status}'
    changed = Gate.query.filter_by(id=gate_id).filter(Gate.status != status).update({
        'status': status, 'updated_at': datetime.utcnow(),
        'updated_by_id': current_user.id, 'updated_by_name': current_user.full_name,
    })
    if changed:
        members = User.query.filter_by(society_name=gate.society_name, is_approved=True).filter(
            User.role.in_(['resident', 'guard', 'admin'])
        ).with_entities(User.id).all()
        db.session.add_all([Notification(user_id=member.id, title='Gate status updated',
            message=f'{message} ({current_user.full_name})', notification_type='gate_status',
            related_id=gate.id, society_name=gate.society_name) for member in members])
    db.session.commit()
    if changed:
        log_activity('Gate Status Changed', message, current_user)
        socketio.emit('gate_status_changed', {'gate_id': gate.id, 'status': status}, room=f'society_{gate.society_name}')
    return jsonify({'success': True, 'message': message, 'gate': {
        'id': gate.id, 'gate_name': gate.gate_name, 'status': gate.status,
        'updated_at': api_timestamp(gate.updated_at), 'updated_by_name': gate.updated_by_name,
    }})


@app.route('/api/admin/dashboard/data', methods=['GET'])
@login_required
def get_admin_dashboard_data():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    society_name = current_user.society_name
    
    residents = User.query.filter_by(user_type='resident', society_name=society_name, is_approved=True).count()
    pending_maintenance = MaintenanceRequest.query.filter_by(society_name=society_name, status='pending').count()
    today = datetime.utcnow().date()
    visitors_today = VisitorLog.query.filter(
        VisitorLog.society_name == society_name,
        db.func.date(VisitorLog.entry_time) == today
    ).count()
    
    return jsonify({
        'success': True,
        'data': {
            'residents': residents,
            'pending_requests': pending_maintenance,
            'visitors_today': visitors_today
        }
    })


@app.route('/api/admin/set-maintenance', methods=['POST'])
@login_required
def set_maintenance_amount():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    data = request.get_json()
    amount = parse_amount(data.get('amount'))
    if amount is None:
        return jsonify({'success': False, 'message': 'Enter a positive maintenance amount'}), 400
    month = data.get('month', datetime.utcnow().strftime('%B %Y'))
    
    residents = User.query.filter_by(
        user_type='resident',
        society_name=current_user.society_name,
        is_approved=True
    ).filter(User.role == 'resident', User.flat_number.is_not(None), User.flat_number != '').all()
    
    for resident in residents:
        payment = Payment(
            payer_id=resident.id,
            payer_name=resident.full_name,
            payee_id=current_user.id,
            payee_name=current_user.full_name,
            amount=amount,
            payment_type='maintenance',
            description=f'Maintenance for {month}',
            society_name=current_user.society_name,
            status='pending',
            due_date=month
        )
        db.session.add(payment)
    
    db.session.commit()
    log_activity('Set Maintenance', f"Set maintenance of ₹{amount} for {len(residents)} residents", current_user)
    
    return jsonify({
        'success': True,
        'message': f'Maintenance of ₹{amount} set for {len(residents)} residents',
        'bills_created': len(residents)
    })


@app.route('/api/admin/payments/overview', methods=['GET'])
@login_required
def get_payments_overview():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    month = request.args.get('month', datetime.utcnow().strftime('%B %Y'))
    
    payments = Payment.query.filter_by(
        society_name=current_user.society_name,
        payment_type='maintenance', due_date=month
    ).all()
    
    collected = sum(p.amount for p in payments if p.status == 'paid')
    pending = sum(p.amount for p in payments if p.status == 'pending')
    
    return jsonify({
        'success': True,
        'collected': collected,
        'pending': pending,
        'payments': [{
            'id': p.id,
            'payer_id': p.payer_id,
            'payer_name': p.payer_name,
            'amount': p.amount,
            'status': p.status,
            'due_date': p.due_date,
            'paid_date': api_timestamp(p.paid_date) if p.paid_date else None
        } for p in payments]
    })


@app.route('/api/admin/payments/mark-paid', methods=['POST'])
@login_required
def mark_payment_paid():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    data = request.get_json(silent=True) or {}
    payment = db.session.get(Payment, data.get('payment_id'), with_for_update=True) if data.get('payment_id') else None
    if not payment or payment.society_name != current_user.society_name or payment.payment_type not in ('society_bill', 'maintenance'):
        return jsonify({'success': False, 'message': 'Society bill not found'}), 404
    if payment.status == 'paid':
        return jsonify({'success': True, 'message': 'Payment already recorded'})
    if payment.status != 'pending' or db.session.get(PaymentCheckout, payment.id):
        return jsonify({'success': False, 'message': 'Bill requires payment reconciliation'}), 409
    proof = db.session.get(PaymentProof, payment.id)
    if proof and proof.status == 'submitted':
        return jsonify({'success': False, 'message': 'Review the submitted payment proof first'}), 409
    payment.status = 'paid'
    payment.paid_date = datetime.utcnow()
    payment.payment_method = 'cash'
    db.session.commit()
    log_activity('Payment Marked Paid', f'Recorded cash payment for bill {payment.id}', current_user)
    return jsonify({'success': True, 'message': 'Cash payment recorded'})


@app.route('/api/admin/payments/send-reminder', methods=['POST'])
@login_required
def send_payment_reminder():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    data = request.get_json(silent=True) or {}
    payment = db.session.get(Payment, data.get('payment_id')) if data.get('payment_id') else None
    if (not payment or payment.society_name != current_user.society_name or
            payment.payment_type not in ('society_bill', 'maintenance') or not payment.payer_id):
        return jsonify({'success': False, 'message': 'Resident bill not found'}), 404
    payer = db.session.get(User, payment.payer_id)
    if not payer or not payer.is_approved or payer.society_name != current_user.society_name:
        return jsonify({'success': False, 'message': 'Active resident not found'}), 404
    if payment.status != 'pending':
        return jsonify({'success': False, 'message': 'Only pending bills can be reminded'}), 409
    create_notification(payer.id, 'Payment reminder',
        f'Your society bill of ₹{payment.amount:,.2f} due {payment.due_date or "on the date shown in Payments"} is pending.',
        'payment_reminder', current_user.society_name, payment.id)
    log_activity('Sent Reminder', f'Sent payment reminder to {payer.full_name}', current_user)
    return jsonify({'success': True, 'message': 'Reminder added to the resident’s Urvoic notifications'})


CHAT_RETENTION_DAYS = 7
_CHAT_CLEANUP_INTERVAL = 900
_chat_cleanup_lock = Lock()
_chat_cleanup_next = 0.0


def chat_cutoff():
    return datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=CHAT_RETENTION_DAYS)


def active_chat_messages():
    return ChatMessage.query.filter(ChatMessage.created_at > chat_cutoff())


def purge_expired_chat_messages(batch_size=5000):
    """Delete one bounded batch. A DB lock prevents overlapping hosted jobs."""
    batch_size = min(5000, max(1, int(batch_size)))
    if db.engine.dialect.name == 'postgresql':
        count = db.session.execute(
            text('SELECT public.urvoic_purge_chat_messages(:batch)'), {'batch': batch_size}
        ).scalar_one()
    else:
        expired_ids = db.session.query(ChatMessage.id).filter(
            ChatMessage.created_at <= chat_cutoff()
        ).order_by(ChatMessage.created_at, ChatMessage.id).limit(batch_size)
        count = ChatMessage.query.filter(ChatMessage.id.in_(expired_ids)).delete(synchronize_session=False)
    db.session.commit()
    return count


def begin_chat_cleanup():
    # Supabase Cron does the same job when available. This is the no-Cron fallback.
    global _chat_cleanup_next
    if app.testing:
        return
    with _chat_cleanup_lock:
        now = monotonic()
        if now < _chat_cleanup_next:
            return
        _chat_cleanup_next = now + _CHAT_CLEANUP_INTERVAL
    def sweep():
        with app.app_context():
            try:
                purge_expired_chat_messages()
            except SQLAlchemyError:
                db.session.rollback()
                app.logger.exception('Scheduled Urvoic chat retention sweep failed')
    socketio.start_background_task(sweep)


@app.cli.command('purge-expired-chat-messages')
def purge_chat_command():
    """Run a bounded expiry sweep against this configured database."""
    click.echo(f'Deleted {purge_expired_chat_messages()} expired chat messages.')


def chat_identity():
    return (current_user.is_authenticated and current_user.is_approved
            and current_user.role in ('resident', 'admin', 'guard')
            and bool(current_user.society_name))


def chat_group_for_society(group_id):
    if not chat_identity() or not group_id:
        return None
    return ChatGroup.query.filter_by(id=group_id, society_name=current_user.society_name).first()


def chat_access(group):
    if not group:
        return None
    if group.group_type != 'restricted' or current_user.role == 'admin':
        return 'joined'
    entry = db.session.get(ChatGroupAccess, (group.id, current_user.id))
    return {'approved': 'joined', 'pending': 'pending'}.get(entry.status, 'not_requested') if entry else 'not_requested'


def chat_message_payload(message, group_id, photo):
    return {
        'id': message.id, 'message': message.message, 'sender_id': message.sender_id,
        'sender_name': message.sender_name,
        'avatar_url': url_for('chat_avatar', group_id=group_id, user_id=message.sender_id) if photo else None,
        'created_at': api_timestamp(message.created_at), 'is_mine': message.sender_id == current_user.id,
    }


@app.route('/api/chat/groups', methods=['GET'])
@app.route('/api/chat-groups/society', methods=['GET'])
@login_required
def get_society_chat_groups():
    if not chat_identity():
        return jsonify({'success': False, 'message': 'Join a society to use society chat'}), 403
    begin_chat_cleanup()
    society = current_user.society_name
    society_group = ChatGroup.query.filter_by(society_name=society, group_type='society').first()
    if not society_group:
        if db.engine.dialect.name == 'postgresql':
            db.session.execute(text('SELECT pg_advisory_xact_lock(1783310462, hashtext(:society))'), {'society': society})
            society_group = ChatGroup.query.filter_by(society_name=society, group_type='society').first()
        if not society_group:
            db.session.add(ChatGroup(name='Entire Society', group_type='society', society_name=society, created_by_id=current_user.id))
        db.session.commit()

    groups = ChatGroup.query.filter_by(society_name=society).order_by(ChatGroup.id).all()
    restricted = [group.id for group in groups if group.group_type == 'restricted']
    statuses = dict(db.session.query(ChatGroupAccess.group_id, ChatGroupAccess.status).filter(
        ChatGroupAccess.user_id == current_user.id, ChatGroupAccess.group_id.in_(restricted)
    ).all()) if restricted and current_user.role != 'admin' else {}
    access = {g.id: ('joined' if current_user.role == 'admin' or g.group_type != 'restricted' else
                     {'approved': 'joined', 'pending': 'pending'}.get(statuses.get(g.id), 'not_requested')) for g in groups}
    visible_group_ids = [gid for gid, state in access.items() if state == 'joined']
    previews = {}
    if visible_group_ids:
        latest = db.session.query(ChatMessage.id.label('message_id'), func.row_number().over(
            partition_by=ChatMessage.group_id, order_by=(ChatMessage.created_at.desc(), ChatMessage.id.desc())
        ).label('position')).filter(ChatMessage.group_id.in_(visible_group_ids), ChatMessage.created_at > chat_cutoff()).subquery()
        previews = {m.group_id: m for m in ChatMessage.query.join(latest, latest.c.message_id == ChatMessage.id)
                    .filter(latest.c.position == 1).all()}
    return jsonify({'success': True, 'retention_days': CHAT_RETENTION_DAYS, 'groups': [{
        'id': g.id, 'name': g.name, 'group_type': g.group_type, 'access_state': access[g.id],
        'can_request_join': g.group_type == 'restricted' and access[g.id] == 'not_requested',
        'created_at': api_timestamp(g.created_at),
        'last_message': previews[g.id].message if g.id in previews else None,
        'last_sender': previews[g.id].sender_name if g.id in previews else None,
        'last_time': api_timestamp(previews[g.id].created_at) if g.id in previews else None
    } for g in groups]})


@app.route('/api/chat/groups', methods=['POST'])
@app.route('/api/chat-groups/create', methods=['POST'])
@login_required
def create_chat_group_new():
    if not chat_identity():
        return jsonify({'success': False, 'message': 'Society membership is required'}), 403
    data = request.get_json(silent=True) or {}
    name, visibility = data.get('name'), data.get('visibility', 'open')
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 100 or visibility not in ('open', 'approval'):
        return jsonify({'success': False, 'message': 'Enter a group name of up to 100 characters'}), 400
    if visibility == 'approval' and current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Only a society admin can create an approval-only group'}), 403
    group = ChatGroup(name=name.strip(), group_type='restricted' if visibility == 'approval' else 'custom',
                      society_name=current_user.society_name, created_by_id=current_user.id)
    db.session.add(group)
    db.session.commit()
    return jsonify({'success': True, 'message': 'Group created', 'group_id': group.id})


@app.route('/api/chat-groups/<int:group_id>/join-request', methods=['POST'])
@login_required
def request_chat_group_access(group_id):
    group = chat_group_for_society(group_id)
    if not group:
        return jsonify({'success': False, 'message': 'Group not found'}), 404
    state = chat_access(group)
    if state != 'not_requested':
        return jsonify({'success': True, 'access_state': state})
    admins = User.query.filter_by(society_name=group.society_name, role='admin', is_approved=True).all()
    if not admins:
        return jsonify({'success': False, 'message': 'No society admin is available to review this request'}), 409
    db.session.add(ChatGroupAccess(group_id=group.id, user_id=current_user.id, status='pending'))
    for admin in admins:
        db.session.add(Notification(user_id=admin.id, title='Chat access request',
            message=f'{current_user.full_name} asked to join {group.name}. Open Residents Chat to review.',
            notification_type='chat_join_request', society_name=group.society_name, related_id=group.id))
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        existing = db.session.get(ChatGroupAccess, (group_id, current_user.id))
        if not existing:
            raise
        return jsonify({'success': True, 'access_state': 'joined' if existing.status == 'approved' else 'pending'})
    for admin in admins:
        emit_notification(admin.id, {'type': 'chat_join_request'})
    return jsonify({'success': True, 'access_state': 'pending', 'message': 'Join request sent to your society admin'})


@app.route('/api/chat-groups/join-requests', methods=['GET'])
@login_required
def list_chat_group_access_requests():
    if not chat_identity() or current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Society admin access required'}), 403
    rows = db.session.query(ChatGroupAccess, ChatGroup, User).join(
        ChatGroup, ChatGroupAccess.group_id == ChatGroup.id
    ).join(User, ChatGroupAccess.user_id == User.id).filter(
        ChatGroup.society_name == current_user.society_name, ChatGroup.group_type == 'restricted',
        ChatGroupAccess.status == 'pending', User.society_name == current_user.society_name,
        User.is_approved.is_(True), User.role.in_(('resident', 'guard'))
    ).order_by(ChatGroupAccess.requested_at, ChatGroupAccess.user_id).all()
    return jsonify({'success': True, 'requests': [{'group_id': group.id, 'group_name': group.name,
        'user_id': member.id, 'user_name': member.full_name} for _, group, member in rows]})


@app.route('/api/chat-groups/<int:group_id>/join-requests/<int:user_id>/approve', methods=['POST'])
@login_required
def approve_chat_group_access(group_id, user_id):
    if not chat_identity() or current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Society admin access required'}), 403
    group = chat_group_for_society(group_id)
    member = db.session.get(User, user_id)
    if (not group or group.group_type != 'restricted' or not member or not member.is_approved
            or member.society_name != group.society_name or member.role not in ('resident', 'guard')):
        return jsonify({'success': False, 'message': 'Join request not found'}), 404
    entry = db.session.get(ChatGroupAccess, (group_id, user_id), with_for_update=True)
    if not entry:
        return jsonify({'success': False, 'message': 'Join request not found'}), 404
    if entry.status != 'approved':
        entry.status, entry.decided_at = 'approved', datetime.now(timezone.utc).replace(tzinfo=None)
        db.session.add(Notification(user_id=member.id, title='Chat access approved',
            message=f'You can now open {group.name} in Residents Chat.',
            notification_type='chat_join_approved', society_name=group.society_name, related_id=group.id))
        db.session.commit()
        emit_notification(member.id, {'type': 'chat_join_approved'})
    return jsonify({'success': True, 'message': 'Chat access approved'})


@app.route('/api/chat-groups/<int:group_id>/messages', methods=['GET'])
@app.route('/api/chat/messages', methods=['GET'], defaults={'group_id': None})
@login_required
def get_group_messages(group_id):
    group_id = group_id or request.args.get('group_id', type=int)
    group = chat_group_for_society(group_id)
    if chat_access(group) != 'joined':
        return jsonify({'success': False, 'message': 'Group not found or access is pending'}), 404
    begin_chat_cleanup()
    limit = min(max(request.args.get('limit', default=50, type=int), 1), 200)
    messages = active_chat_messages().filter(ChatMessage.group_id == group.id).order_by(
        ChatMessage.created_at.desc(), ChatMessage.id.desc()).limit(limit).all()
    senders = dict(db.session.query(User.id, func.coalesce(User.profile_photo, '') != '').filter(
        User.id.in_({m.sender_id for m in messages})).all()) if messages else {}
    return jsonify({'success': True, 'retention_days': CHAT_RETENTION_DAYS, 'messages': [
        chat_message_payload(m, group.id, senders.get(m.sender_id)) for m in reversed(messages)]})


@app.route('/api/chat-groups/<int:group_id>/avatar/<int:user_id>')
@login_required
def chat_avatar(group_id, user_id):
    group = chat_group_for_society(group_id)
    if chat_access(group) != 'joined' or not active_chat_messages().filter(
            ChatMessage.group_id == group_id, ChatMessage.sender_id == user_id).first():
        return image_response(None)
    sender = db.session.get(User, user_id)
    photo = sender.profile_photo if sender else None
    if photo and photo.startswith('https://'):
        return redirect(photo)
    return image_response(photo)


def persist_chat_message(group_id, content):
    group = chat_group_for_society(group_id)
    if chat_access(group) != 'joined':
        return {'success': False, 'message': 'Group not found or access is pending'}, 404
    if not isinstance(content, str) or not 1 <= len(content.strip()) <= 2000:
        return {'success': False, 'message': 'Enter a message of up to 2,000 characters'}, 400
    begin_chat_cleanup()
    message = ChatMessage(message=content.strip(), group_id=group.id,
                          sender_id=current_user.id, sender_name=current_user.full_name)
    db.session.add(message)
    db.session.commit()
    socketio.emit('new_message', {'group_id': group.id, 'id': message.id}, room=f'chat_{group.id}')
    return {'success': True, 'message': 'Message sent', 'message_id': message.id}, 200


@app.route('/api/chat-groups/<int:group_id>/send', methods=['POST'])
@app.route('/api/chat/messages', methods=['POST'], defaults={'group_id': None})
@login_required
def send_group_message(group_id):
    data = request.get_json(silent=True) or {}
    supplied = data.get('group_id')
    payload, code = persist_chat_message(group_id or (supplied if type(supplied) is int else None), data.get('message'))
    return jsonify(payload), code


PLATFORM_RATING_ACTIONS = ('Rated App', 'Urvoic Rating')


def urvoic_rating_score():
    return case(*[(ActivityLog.description.endswith(f' rated Urvoic {value}/5 stars'), value)
                  for value in range(1, 6)])


def saved_urvoic_rating(user_id):
    score = urvoic_rating_score()
    return db.session.query(score).filter(
        ActivityLog.user_id == user_id, ActivityLog.action.in_(PLATFORM_RATING_ACTIONS),
        score.is_not(None)
    ).order_by(ActivityLog.id.desc()).limit(1).scalar()


@app.route('/api/super-admin/urvoic-feedback')
@login_required
def super_admin_urvoic_feedback():
    if current_user.role != 'super_admin' or not current_user.is_approved:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403

    # Keep the last rating from accounts that rated before the one-time limit.
    score = urvoic_rating_score()
    ranked = db.session.query(
        ActivityLog.id.label('id'), ActivityLog.user_name.label('name'), ActivityLog.society_name.label('society'),
        ActivityLog.created_at.label('created_at'), score.label('score'),
        func.row_number().over(partition_by=ActivityLog.user_id, order_by=ActivityLog.id.desc()).label('revision')
    ).filter(
        ActivityLog.action.in_(PLATFORM_RATING_ACTIONS), ActivityLog.user_id.is_not(None), score.is_not(None)
    ).subquery()
    rows = db.session.query(
        ranked, func.count().over().label('total'), func.avg(ranked.c.score).over().label('average')
    ).filter(ranked.c.revision == 1).order_by(ranked.c.id.desc()).limit(25).all()

    response = jsonify({
        'success': True, 'total': rows[0].total if rows else 0,
        'average': round(float(rows[0].average), 1) if rows else None,
        'recent': [{'name': entry.name, 'society': entry.society, 'rating': entry.score,
                    'created_at': api_timestamp(entry.created_at)} for entry in rows]
    })
    response.cache_control.private = True
    response.cache_control.no_store = True
    return response


@app.route('/api/rating', methods=['GET', 'POST'])
@login_required
def submit_rating():
    if current_user.role not in ('resident', 'admin', 'guard', 'business') or not current_user.is_approved:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403

    user_id = current_user.id
    existing = saved_urvoic_rating(user_id)
    if request.method == 'GET':
        response = jsonify({'success': True, 'rating': existing})
        response.cache_control.private = True
        response.cache_control.no_store = True
        return response

    def already_rated(score):
        return jsonify({'success': False, 'rating': score, 'message': 'You’ve already rated Urvoic.'}), 409

    if existing is not None:
        return already_rated(existing)
    data = request.get_json(silent=True) or {}
    rating = data.get('rating')
    if type(rating) is not int or not 1 <= rating <= 5:
        return jsonify({'success': False, 'message': 'Choose a rating from 1 to 5'}), 400
    try:
        log_activity('Urvoic Rating', f"{current_user.full_name} rated Urvoic {rating}/5 stars", current_user)
    except IntegrityError:
        # Two tabs may submit before either sees the first save. The unique index chooses one winner.
        db.session.rollback()
        current = saved_urvoic_rating(user_id)
        if current is not None:
            return already_rated(current)
        raise
    return jsonify({'success': True, 'rating': rating, 'message': 'Thank you for your rating!'})


@app.route('/api/admin/activity-log', methods=['GET'])
@login_required
def get_admin_activity_log():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    return get_activity_logs()


@app.route('/api/visitor-logs/history', methods=['GET'])
@login_required
def get_visitor_history():
    if not current_user.society_name or (not is_guard_user(current_user) and not is_household_user(current_user)):
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    query = retained_visitors().filter_by(society_name=current_user.society_name)
    if current_user.role == 'resident':
        query = query.filter(
            func.upper(func.trim(VisitorLog.flat_number)) == (current_user.flat_number or '').strip().upper(),
            db.or_(VisitorLog.guard_id.is_(None), VisitorLog.is_pre_approved.is_(True),
                   VisitorLog.resident_id == current_user.id)
        )
    visitors = query.order_by(VisitorLog.created_at.desc()).limit(50).all()
    
    return jsonify({
        'success': True,
        'visitors': [{
            'id': v.id,
            'visitor_name': v.visitor_name,
            'purpose': v.purpose,
            'flat_number': v.flat_number,
            'status': v.status,
            'permission_status': v.permission_status,
            'entry_time': api_timestamp(v.entry_time) if v.entry_time else None,
            'exit_time': api_timestamp(v.exit_time) if v.exit_time else None,
            'is_pre_approved': v.is_pre_approved,
            'expected_date': v.expected_date,
            'expected_time': v.expected_time,
            'created_at': api_timestamp(v.created_at) if v.created_at else None
        } for v in visitors]
    })


@app.route('/api/admin/businesses', methods=['GET'])
@login_required
def get_society_businesses():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    business_societies = BusinessSociety.query.filter_by(society_name=current_user.society_name).all()
    business_ids = [bs.business_id for bs in business_societies]
    
    businesses = User.query.filter(User.id.in_(business_ids), User.user_type == 'business').all()
    
    return jsonify({
        'success': True,
        'businesses': [{
            'id': b.id,
            'business_name': b.business_name,
            'full_name': b.full_name,
            'phone': b.phone,
            'business_category': b.business_category
        } for b in businesses]
    })


@app.route('/api/profile', methods=['PUT'])
@login_required
def update_profile():
    data = request.get_json(silent=True) or {}
    field, value = data.get('field'), data.get('value')
    limits = {'full_name': 100, 'phone': 20, 'bio': 500, 'gender': 50}
    if current_user.role == 'business':
        limits.update(business_name=200, business_category=100, business_address=500, service_hours=120)
    if not isinstance(field, str) or field not in limits or not isinstance(value, str):
        return jsonify({'success': False, 'message': 'This field cannot be changed here'}), 400
    value = value.strip()
    if len(value) > limits[field] or (field == 'full_name' and not value):
        return jsonify({'success': False, 'message': 'Enter a valid profile value'}), 400
    if field in ('bio', 'gender', 'service_hours'):
        details = db.session.get(ProfileDetails, current_user.id)
        if not details:
            details = ProfileDetails(user_id=current_user.id)
            db.session.add(details)
        setattr(details, field, value)
    else:
        setattr(current_user, field, value)
    db.session.commit()
    log_activity('Profile updated', 'Updated your profile details', current_user)
    return jsonify({'success': True, 'value': value})


@app.route('/api/profile/photo', methods=['GET'])
@login_required
def get_profile_photo():
    return image_response(current_user.profile_photo)


@app.route('/api/profile/photo', methods=['DELETE'])
@login_required
def remove_profile_photo():
    previous = current_user.profile_photo
    current_user.profile_photo = None
    db.session.commit()
    remove_stored_photo(previous)
    log_activity('Profile photo removed', 'Removed your profile photo', current_user)
    return jsonify({'success': True, 'message': 'Profile photo removed'})


@app.route('/api/profile/photo', methods=['POST'])
@login_required
def upload_profile_photo():
    data = request.get_json(silent=True) or {}
    try:
        photo = prepare_photo(data.get('photo'), max_size=(640, 640))
    except ValueError as error:
        return jsonify({'success': False, 'message': str(error)}), 400
    if not photo:
        return jsonify({'success': False, 'message': 'Choose an image'}), 400
    previous = current_user.profile_photo
    current_user.profile_photo = store_photo(photo)
    db.session.commit()
    remove_stored_photo(previous)
    log_activity('Profile photo updated', 'Updated your profile photo', current_user)
    return jsonify({'success': True, 'message': 'Photo updated',
                    'photo_url': profile_photo_url(current_user.profile_photo)})


@app.route('/api/business/bookings', methods=['GET'])
@login_required
def get_business_bookings():
    if current_user.user_type != 'business':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    bookings = MaintenanceRequest.query.filter_by(
        assigned_business_id=current_user.id
    ).order_by(MaintenanceRequest.created_at.desc()).all()
    
    result = []
    for b in bookings:
        creator = User.query.get(b.created_by_id)
        result.append({
            'id': b.id,
            'title': b.title,
            'description': b.description,
            'status': b.status,
            'scheduled_date': b.scheduled_date,
            'scheduled_time': b.scheduled_time,
            'flat_number': b.flat_number,
            'society_name': b.society_name,
            'created_by_id': b.created_by_id,
            'resident_name': creator.full_name if creator else 'Unknown',
            'resident_phone': creator.phone if creator else None,
            'created_at': api_timestamp(b.created_at) if b.created_at else None
        })
    
    return jsonify({
        'success': True,
        'bookings': result
    })


@app.route('/api/admin/stats', methods=['GET'])
@login_required
def get_admin_stats():
    if current_user.role != 'admin':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    society_name = current_user.society_name
    
    residents = User.query.filter_by(user_type='resident', society_name=society_name, is_approved=True).count()
    pending_requests = MaintenanceRequest.query.filter_by(society_name=society_name, status='pending').count()
    
    today = datetime.utcnow().date()
    visitors_today = VisitorLog.query.filter(
        VisitorLog.society_name == society_name,
        db.func.date(VisitorLog.entry_time) == today
    ).count()
    
    dues_collected = db.session.query(db.func.sum(Payment.amount)).filter(
        Payment.society_name == society_name,
        Payment.payment_type.in_(('society_bill', 'maintenance')),
        Payment.status == 'paid'
    ).scalar() or 0
    
    return jsonify({
        'success': True,
        'residents': residents,
        'pending_requests': pending_requests,
        'visitors_today': visitors_today,
        'dues_collected': dues_collected
    })


@app.route('/api/business/stats', methods=['GET'])
@login_required
def get_business_stats():
    if current_user.user_type != 'business':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    
    total_bookings = MaintenanceRequest.query.filter_by(assigned_business_id=current_user.id).count()
    pending_requests = MaintenanceRequest.query.filter_by(assigned_business_id=current_user.id, status='pending').count()
    
    month_start = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    earnings = db.session.query(db.func.sum(Earnings.amount)).filter(
        Earnings.provider_id == current_user.id,
        Earnings.status == 'Confirmed',
        Earnings.created_at >= month_start
    ).scalar() or 0
    
    avg_rating_result = db.session.query(db.func.avg(Review.rating)).filter_by(business_id=current_user.id).scalar()
    avg_rating = round(float(avg_rating_result), 1) if avg_rating_result else 0.0
    
    return jsonify({
        'success': True,
        'total_bookings': total_bookings,
        'pending_requests': pending_requests,
        'earnings': earnings,
        'avg_rating': avg_rating
    })


@socketio.on('connect')
def handle_connect(auth=None):
    if not current_user.is_authenticated or not current_user.is_approved:
        return False
    join_room(f"user_{current_user.id}")
    if current_user.society_name:
        join_room(f"society_{current_user.society_name}")


@socketio.on('join_chat_group')
def handle_join_group(data):
    supplied = data.get('group_id') if isinstance(data, dict) else None
    group = chat_group_for_society(supplied if type(supplied) is int else None)
    if chat_access(group) != 'joined':
        return {'success': False}
    join_room(f'chat_{group.id}')
    return {'success': True}


@socketio.on('join_user_room')
def handle_join_user_room(data):
    # The connect handler already subscribes permissioned sockets to their own user room.
    supplied = data.get('user_id') if isinstance(data, dict) else None
    if current_user.is_authenticated and current_user.is_approved and supplied == current_user.id:
        join_room(f'user_{current_user.id}')


@socketio.on('leave_chat_group')
def handle_leave_group(data):
    supplied = data.get('group_id') if isinstance(data, dict) else None
    if type(supplied) is int:
        leave_room(f'chat_{supplied}')


@socketio.on('send_message')
def handle_send_message(data):
    if not isinstance(data, dict) or type(data.get('group_id')) is not int:
        return {'success': False, 'message': 'Group not found'}
    result, _status = persist_chat_message(data['group_id'], data.get('message'))
    return result


def emit_notification(user_id, notification_data):
    socketio.emit('notification', notification_data, room=f"user_{user_id}")


DEMO_ROLES = {'resident': (901, 'Demo Resident'), 'admin': (902, 'Demo Admin'),
              'guard': (903, 'Demo Guard'), 'business': (904, 'Demo Business')}


def render_role_demo(role):
    demo_id, name = DEMO_ROLES[role]
    profile = {
        'id': demo_id, 'role': role, 'user_type': 'business' if role == 'business' else 'resident',
        'is_approved': True, 'full_name': name, 'email': role + '@example.test',
        'society_name': 'Maple Grove Society', 'phone': '', 'profile_photo': None,
        'flat_number': 'A-204' if role == 'resident' else 'QA-1234' if role == 'admin' else '',
        'bio': '',
    }
    if role == 'business':
        profile.update(business_name='Maple Grove Repairs', business_category='Home maintenance',
                       service_hours='9:00 AM – 6:00 PM', business_address='Unit 2, Maple Grove',
                       business_description='Sample plumbing and electrical services.', flat_number='Unit 2')
    html = render_template(f'demo_{role}.html', user=profile, demo_role=role,
                           demo_profile=profile, current_user_id=demo_id)
    response = app.make_response(html)
    # Do not let a real signed-in browser send application requests from a public demo.
    response.headers['Content-Security-Policy'] = (
        "default-src 'none'; script-src 'self' 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; "
        "connect-src 'none'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
    )
    return response


@app.route('/demo_resident')
def demo_resident():
    return render_role_demo('resident')


@app.route('/demo_admin')
def demo_admin():
    return render_role_demo('admin')


@app.route('/demo_guard')
def demo_guard():
    return render_role_demo('guard')


@app.route('/demo_business')
def demo_business():
    return render_role_demo('business')


@app.route('/api/visitors', methods=['POST'])
@login_required
def create_visitor():
    return create_visitor_log() if is_guard_user(current_user) else (
        jsonify({'success': False, 'message': 'Only the guard can register an arrival'}), 403
    )


@app.route('/api/visitors/<int:visitor_id>/approve', methods=['POST'])
@login_required
def approve_visitor(visitor_id):
    return decide_visitor_permission(visitor_id, 'allow')


@app.route('/api/maintenance-requests/<int:req_id>/upvote', methods=['POST'])
@login_required
def upvote_request(req_id):
    req = MaintenanceRequest.query.get(req_id)
    if not can_view_request(req):
        return jsonify({'success': False, 'message': 'Request not found'}), 404
    
    existing_upvote = MaintenanceUpvote.query.filter_by(
        user_id=current_user.id,
        request_id=req_id
    ).first()
    
    if existing_upvote:
        return jsonify({'success': False, 'message': 'Already upvoted', 'upvotes': req.upvotes or 0}), 400
    
    upvote = MaintenanceUpvote(user_id=current_user.id, request_id=req_id)
    db.session.add(upvote)
    req.upvotes = (req.upvotes or 0) + 1
    db.session.commit()
    
    socketio.emit('upvote_update', {
        'request_id': req_id,
        'upvotes': req.upvotes
    }, room=f"society_{current_user.society_name}")
    
    return jsonify({'success': True, 'upvotes': req.upvotes})

@app.route('/api/maintenance-requests/<int:req_id>/comment', methods=['POST'])
@login_required
def add_comment(req_id):
    req = MaintenanceRequest.query.get(req_id)
    if not can_view_request(req):
        return jsonify({'success': False, 'message': 'Request not found'}), 404
    data = request.get_json() or {}
    comment_text = (data.get('comment') or '').strip()
    if not comment_text:
        return jsonify({'success': False, 'message': 'Comment text is required'}), 400
    comment = MaintenanceComment(
        maintenance_request_id=req_id,
        user_id=current_user.id,
        user_name=current_user.full_name,
        comment_text=comment_text
    )
    db.session.add(comment)
    req.comments_count = (req.comments_count or 0) + 1
    db.session.commit()
    return jsonify({'success': True})

@app.route('/api/admin/approve-user/<int:user_id>', methods=['POST'])
@login_required
def approve_user(user_id):
    return review_account(user_id, 'approve')


@app.route('/api/guard/visitor-checkin/<int:visitor_id>', methods=['POST'])
@login_required
def guard_checkin_visitor(visitor_id):
    return check_in_visitor(visitor_id)


@app.route('/api/guard/visitor-checkout/<int:visitor_id>', methods=['POST'])
@login_required
def guard_checkout_visitor(visitor_id):
    return jsonify({'success': False, 'message': 'Visitor exit recording has been retired'}), 410


@app.route('/api/business/booking/<int:booking_id>/status', methods=['POST'])
@login_required
def update_booking_status(booking_id):
    if current_user.user_type != 'business':
        return jsonify({'success': False, 'message': 'Unauthorized'}), 403
    status = (request.get_json(silent=True) or {}).get('status')
    if not isinstance(status, str):
        return jsonify({'success': False, 'message': 'Choose a valid booking status'}), 400
    if status.lower() == 'completed':
        return complete_request(booking_id)
    if status.lower() in ('approved', 'in_progress'):
        return approve_request(booking_id)
    if status.lower() == 'denied':
        return deny_request(booking_id)
    return jsonify({'success': False, 'message': 'Choose a valid booking status'}), 400




@app.route('/api/maintenance-requests/<int:req_id>/comments', methods=['GET'])
@login_required
def get_request_comments(req_id):
    req = MaintenanceRequest.query.get(req_id)
    if not can_view_request(req):
        return jsonify({'success': False, 'message': 'Request not found'}), 404
    comments = MaintenanceComment.query.filter_by(maintenance_request_id=req_id).order_by(MaintenanceComment.created_at.desc()).all()
    return jsonify({
        'success': True,
        'comments': [{
            'id': c.id,
            'user_name': c.user_name,
            'comment_text': c.comment_text,
            'created_at': api_timestamp(c.created_at) if c.created_at else None
        } for c in comments]
    })

@app.route('/api/maintenance-requests/public', methods=['GET'])
@login_required
def get_public_requests():
    requests = MaintenanceRequest.query.filter_by(
        society_name=current_user.society_name,
        is_public=True
    ).order_by(MaintenanceRequest.upvotes.desc()).all()
    
    return jsonify({
        'success': True,
        'requests': [{
            'id': r.id,
            'photo_url': url_for('maintenance_photo', request_id=r.id) if r.photo else None,
            'title': r.title,
            'description': r.description,
            'status': r.status,
            'current_status': r.current_status,
            'upvotes': r.upvotes or 0,
            'comments_count': r.comments_count or 0,
            'flat_number': r.flat_number,
            'created_at': api_timestamp(r.created_at) if r.created_at else None
        } for r in requests]
    })


if __name__ == '__main__':
    _debug = os.environ.get('FLASK_DEBUG', 'false').lower() == 'true'
    _port = int(os.environ.get('APP_PORT', 5000))
    socketio.run(app, host='0.0.0.0', port=_port, debug=_debug, allow_unsafe_werkzeug=True)
