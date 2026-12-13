import os
from datetime import datetime
import secrets

import requests
from flask import Blueprint, current_app, redirect, render_template, request, session, url_for
from flask_login import login_user
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError


google_auth = Blueprint('google_auth', __name__)
AUTHORIZATION_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
TOKEN_URL = 'https://oauth2.googleapis.com/token'
USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'


def callback_url():
    fixed_url = os.environ.get('GOOGLE_OAUTH_REDIRECT_URI')
    if fixed_url:
        return fixed_url
    return url_for('google_auth.callback', _external=True,
                   _scheme='https' if os.environ.get('APP_ENV') == 'production' else None)


@google_auth.route('/google_login')
def login():
    from urllib.parse import urlencode

    client_id = os.environ.get('GOOGLE_OAUTH_CLIENT_ID')
    if not client_id or not os.environ.get('GOOGLE_OAUTH_CLIENT_SECRET'):
        return 'Google sign-in is unavailable.', 503
    state = secrets.token_urlsafe(32)
    session['google_auth_state'] = state
    return redirect(f'{AUTHORIZATION_URL}?{urlencode({
        "client_id": client_id, "redirect_uri": callback_url(), "response_type": "code",
        "scope": "openid email profile", "state": state,
    })}')


@google_auth.route('/google_login/callback')
def callback():
    from app import GoogleIdentity, User, account_email_ready, dashboard_path, db

    state = session.pop('google_auth_state', '')
    incoming = request.args.get('state', '')
    code = request.args.get('code')
    if not state or not secrets.compare_digest(state.encode(), incoming.encode()) or not code:
        return 'Google sign-in expired. Start again from the login page.', 400
    try:
        token = requests.post(TOKEN_URL, data={
            'client_id': os.environ['GOOGLE_OAUTH_CLIENT_ID'],
            'client_secret': os.environ['GOOGLE_OAUTH_CLIENT_SECRET'],
            'code': code, 'redirect_uri': callback_url(), 'grant_type': 'authorization_code',
        }, timeout=10)
        token.raise_for_status()
        profile = requests.get(USERINFO_URL, headers={
            'Authorization': f'Bearer {token.json()["access_token"]}',
        }, timeout=10)
        profile.raise_for_status()
        claims = profile.json()
    except (requests.RequestException, KeyError, ValueError):
        current_app.logger.warning('Google sign-in provider request failed')
        return 'Google sign-in is temporarily unavailable.', 502
    if claims.get('email_verified') is not True or not claims.get('sub') or not claims.get('email'):
        return 'Google did not provide a verified identity.', 400
    subject, email = claims['sub'], claims['email'].strip().lower()
    identity = db.session.get(GoogleIdentity, subject)
    user = db.session.get(User, identity.user_id) if identity else None
    if not user:
        user = User.query.filter(func.lower(User.email) == email).first()
    if user and user.role == 'super_admin':
        return 'Use your password to sign in to this existing account.', 409
    if user and not account_email_ready(user):
        return redirect('/?verify=1')
    if user and not identity:
        if not (email.endswith('@gmail.com') or claims.get('hd')):
            return 'Use your password to sign in to this existing account.', 409
        if GoogleIdentity.query.filter_by(user_id=user.id).first():
            return 'This account is already linked to a different Google identity.', 409
        db.session.add(GoogleIdentity(subject=subject, user_id=user.id))
        db.session.commit()
    if not user or (not user.is_approved and not user.society_name):
        session['google_onboarding'] = {'subject': subject, 'email': email,
            'name': claims.get('name', 'Resident')[:100]}
        return redirect(url_for('google_auth.onboarding'))
    if not user.is_approved:
        return redirect('/?pending_approval=1')
    login_user(user, remember=True)
    session.permanent = True
    return redirect(dashboard_path(user) or url_for('index'))


@google_auth.route('/google_login/onboarding', methods=['GET', 'POST'])
def onboarding():
    from app import ApprovalRequest, GoogleIdentity, User, account_email_ready, db, emit_notification, find_society, queue_society_application_notifications

    profile = session.get('google_onboarding')
    if not profile:
        return redirect(url_for('index'))
    error = None
    if request.method == 'POST':
        csrf = session.pop('google_join_csrf', '')
        supplied = request.form.get('csrf', '')
        if not csrf or not secrets.compare_digest(csrf.encode(), supplied.encode()):
            return 'Form expired. Reopen the society join page.', 400
        society = find_society(request.form.get('society'))
        owner = db.session.get(User, society.admin_id) if society and society.admin_id else None
        if owner and not account_email_ready(owner):
            society = None
        flat = request.form.get('flat', '').strip().upper()
        phone = request.form.get('phone', '').strip()
        if society and 0 < len(flat) <= 50 and 0 < len(phone) <= 20:
            identity = db.session.get(GoogleIdentity, profile['subject'])
            user = db.session.get(User, identity.user_id) if identity else None
            if user and (user.is_approved or user.society_name):
                return redirect('/?pending_approval=1')
            if not user:
                user = User(email=profile['email'], full_name=profile['name'],
                            user_type='resident', role='resident', is_approved=False, phone=phone,
                            email_verified_at=datetime.utcnow())
                user.set_password(secrets.token_urlsafe(32))
                db.session.add(user)
            user.society_id = society.id
            user.society_name, user.flat_number, user.phone = society.name, flat, phone
            try:
                db.session.flush()
                if not identity:
                    db.session.add(GoogleIdentity(subject=profile['subject'], user_id=user.id))
                approval = ApprovalRequest(requester_id=user.id, requester_name=user.full_name,
                    requester_email=user.email, user_type='resident', society_name=society.name)
                db.session.add(approval)
                admin_ids = queue_society_application_notifications(approval, society.id)
                db.session.commit()
            except IntegrityError:
                db.session.rollback()
                return 'Account already exists. Sign in again to continue.', 409
            for admin_id in admin_ids:
                emit_notification(admin_id, {'type': 'society_application'})
            session.pop('google_onboarding', None)
            return redirect('/?pending_approval=1')
        error = 'Enter a registered society name, your flat number and phone number.'
    csrf = secrets.token_urlsafe(32)
    session['google_join_csrf'] = csrf
    return render_template('google_onboarding.html', csrf=csrf, error=error)
