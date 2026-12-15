import os
import base64
from io import BytesIO
from datetime import datetime, timedelta
from PIL import Image
from sqlalchemy.exc import IntegrityError
from botocore.exceptions import EndpointConnectionError
import hashlib
import hmac
from unittest.mock import Mock, patch
import sys
import tempfile
import unittest

# Force isolated temp SQLite database before importing app (prevent touching Supabase)
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
for _k in ("user", "password", "host", "port", "DB_PORT", "dbname",
           "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME"):
    os.environ[_k] = ""
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.name}"
os.environ["SECRET_KEY"] = "test-secret-key-for-unit-tests-only"

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import (
    app,
    db,
    socketio,
    User,
    Society,
    BusinessSociety,
    MaintenanceRequest,
    VisitorLog,
    Notification,
    ShiftReport,
    purge_expired_visitor_history,
    ChatGroup,
    ChatMessage,
    purge_expired_chat_messages,
    Payment,
    PaymentCheckout,
    PaymentProof,
    PasswordResetToken,
    GoogleIdentity,
    ApprovalRequest,
    ActivityLog,
)


class UrvoicAuditVerificationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app.config["TESTING"] = True
        with app.app_context():
            db.create_all()

    @classmethod
    def tearDownClass(cls):
        with app.app_context():
            db.session.remove()
            db.engine.dispose()
        if os.path.exists(_tmp_db.name):
            os.remove(_tmp_db.name)

    def setUp(self):
        with app.app_context():
            db.drop_all()
            db.create_all()

            self.soc_a = Society(
                name="Alpha Society",
                address="1 Alpha St",
                city_state_pincode="City A 100001",
                total_blocks=2,
                total_flats=20,
            )
            self.soc_b = Society(
                name="Beta Society",
                address="2 Beta St",
                city_state_pincode="City B 200002",
                total_blocks=2,
                total_flats=20,
            )
            db.session.add_all([self.soc_a, self.soc_b])

            self.admin_a = User(
                email="admin_a@test.com",
                full_name="Admin A",
                phone="1111111111",
                user_type="resident",
                role="admin",
                is_main_admin=True,
                is_approved=True,
                society_name="Alpha Society",
                flat_number="A-101",
            )
            self.admin_a.set_password("pass123")

            self.res_a = User(
                email="res_a@test.com",
                full_name="Resident A",
                phone="2222222222",
                user_type="resident",
                role="resident",
                is_approved=True,
                society_name="Alpha Society",
                flat_number="A-102",
            )
            self.res_a.set_password("pass123")

            self.guard_a = User(
                email="guard_a@test.com",
                full_name="Guard A",
                phone="3333333333",
                user_type="resident",
                role="guard",
                is_approved=True,
                society_name="Alpha Society",
            )
            self.guard_a.set_password("pass123")

            self.pending_b = User(
                email="pending_b@test.com",
                full_name="Pending B",
                phone="4444444444",
                user_type="resident",
                role="resident",
                is_approved=False,
                society_name="Beta Society",
                flat_number="B-101",
            )
            self.pending_b.set_password("pass123")

            self.res_b = User(
                email="res_b@test.com",
                full_name="Resident B",
                phone="5555555555",
                user_type="resident",
                role="resident",
                is_approved=True,
                society_name="Beta Society",
                flat_number="B-102",
            )
            self.res_b.set_password("pass123")

            self.biz = User(
                email="biz@test.com",
                full_name="Biz Owner",
                phone="6666666666",
                user_type="business",
                role="business",
                is_approved=True,
                business_name="Quick Fix",
                business_category="Plumbing",
            )
            self.biz.set_password("pass123")

            db.session.add_all(
                [self.admin_a, self.res_a, self.guard_a, self.pending_b, self.res_b, self.biz]
            )
            db.session.commit()

            db.session.add(BusinessSociety(business_id=self.biz.id, society_name="Alpha Society"))

            self.group_a = ChatGroup(
                name="Alpha Society",
                group_type="society",
                society_name="Alpha Society",
                created_by_id=self.admin_a.id,
            )
            self.req_b = MaintenanceRequest(
                title="Beta Pipe Leak",
                description="Leak in Beta",
                request_type="public",
                is_public=True,
                society_name="Beta Society",
                flat_number="B-102",
                created_by_id=self.res_b.id,
            )
            self.visitor_a = VisitorLog(
                visitor_name="Guest A",
                visitor_phone="9999999999",
                purpose="Guest",
                flat_number="A-102",
                society_name="Alpha Society",
                resident_id=self.res_a.id,
                status="approved",
                permission_status="approved",
            )
            self.visitor_b = VisitorLog(
                visitor_name="Guest B",
                visitor_phone="8888888888",
                purpose="Guest",
                flat_number="B-102",
                society_name="Beta Society",
                resident_id=self.res_b.id,
                status="approved",
                permission_status="approved",
            )
            db.session.add_all([self.group_a, self.req_b, self.visitor_a, self.visitor_b])
            db.session.commit()

            self.ids = {
                "admin_a": self.admin_a.id,
                "res_a": self.res_a.id,
                "guard_a": self.guard_a.id,
                "pending_b": self.pending_b.id,
                "res_b": self.res_b.id,
                "biz": self.biz.id,
                "group_a": self.group_a.id,
                "req_b": self.req_b.id,
                "visitor_a": self.visitor_a.id,
                "visitor_b": self.visitor_b.id,
            }

    def login_as(self, client, email, password="pass123"):
        return client.post("/api/login", json={"email": email, "password": password})

    def test_promotion_updates_active_session_and_delivers_one_private_notice(self):
        admin, resident, unrelated = (app.test_client() for _ in range(3))
        for client, email in ((admin, 'admin_a@test.com'), (resident, 'res_a@test.com'),
                              (unrelated, 'res_b@test.com')):
            self.assertEqual(self.login_as(client, email).status_code, 200)
        resident_socket = socketio.test_client(app, flask_test_client=resident)
        unrelated_socket = socketio.test_client(app, flask_test_client=unrelated)
        try:
            self.assertEqual(resident.get('/dashboard/admin').status_code, 302)
            self.assertIn('data-account-role="resident"', resident.get('/dashboard/resident').get_data(as_text=True))
            payload = {'user_id': self.ids['res_a']}
            self.assertEqual(admin.post('/api/admin/promote-resident', json=payload).status_code, 200)
            self.assertIn('admin_promotion', [event['name'] for event in resident_socket.get_received()])
            self.assertNotIn('admin_promotion', [event['name'] for event in unrelated_socket.get_received()])
            self.assertEqual(admin.post('/api/admin/promote-user', json=payload).status_code, 200)
            self.assertNotIn('admin_promotion', [event['name'] for event in resident_socket.get_received()])
            result = resident.get('/api/notifications').get_json()
            self.assertEqual(result['role'], 'admin')
            promotion = result['admin_promotion']
            self.assertEqual(promotion['title'], 'You’ve been promoted to Admin')
            self.assertEqual(sum(n['type'] == 'admin_promotion' for n in result['notifications']), 1)
            self.assertIsNone(unrelated.get('/api/notifications').get_json()['admin_promotion'])
            self.assertEqual(resident.get('/dashboard/resident').location, '/dashboard/admin')
            self.assertEqual(resident.get('/dashboard/admin').status_code, 200)
            self.assertFalse(resident.get('/api/current-user').get_json()['user']['is_main_admin'])
            self.assertEqual(resident.post(f"/api/notifications/{promotion['id']}/read").status_code, 200)
            self.assertIsNone(resident.get('/api/notifications').get_json()['admin_promotion'])
            self.assertEqual(resident.get('/dashboard/resident').status_code, 200)
            self.assertEqual(self.login_as(app.test_client(), 'res_a@test.com').get_json()['redirect_url'],
                             '/dashboard/admin')
        finally:
            resident_socket.disconnect()
            unrelated_socket.disconnect()

    def test_promotion_requires_approved_same_society_resident_and_admin_actor(self):
        admin, resident = app.test_client(), app.test_client()
        for client, email in ((admin, 'admin_a@test.com'), (resident, 'res_a@test.com')):
            self.assertEqual(self.login_as(client, email).status_code, 200)
        for route in ('/api/admin/promote-user', '/api/admin/promote-resident'):
            self.assertEqual(resident.post(route, json={'user_id': self.ids['res_a']}).status_code, 403)
            for user in ('res_b', 'guard_a', 'biz'):
                self.assertEqual(admin.post(route, json={'user_id': self.ids[user]}).status_code, 404)
            self.assertEqual(admin.post(route, json={'user_id': True}).status_code, 400)
        self.assertEqual(resident.get('/api/notifications').get_json()['role'], 'resident')

    def test_demotion_revokes_admin_access_and_notifies_only_the_affected_session(self):
        main, member, unrelated = (app.test_client() for _ in range(3))
        for client, email in ((main, 'admin_a@test.com'), (member, 'res_a@test.com'),
                              (unrelated, 'res_b@test.com')):
            self.assertEqual(self.login_as(client, email).status_code, 200)
        payload = {'user_id': self.ids['res_a']}
        self.assertEqual(main.post('/api/admin/promote-resident', json=payload).status_code, 200)
        self.assertEqual(member.get('/api/admin/stats').status_code, 200)
        member_socket = socketio.test_client(app, flask_test_client=member)
        other_socket = socketio.test_client(app, flask_test_client=unrelated)
        try:
            self.assertEqual(member.post('/api/admin/demote-admin', json=payload).status_code, 400)
            self.assertEqual(member.post('/api/admin/demote-admin', json={'user_id': self.ids['admin_a']}).status_code, 400)
            self.assertEqual(unrelated.post('/api/admin/demote-admin', json=payload).status_code, 403)
            self.assertEqual(main.post('/api/admin/demote-admin', json=payload).status_code, 200)
            self.assertIn('admin_demotion', [e['name'] for e in member_socket.get_received()])
            self.assertNotIn('admin_demotion', [e['name'] for e in other_socket.get_received()])
            self.assertEqual(main.post('/api/admin/demote-user', json=payload).status_code, 200)
            self.assertNotIn('admin_demotion', [e['name'] for e in member_socket.get_received()])
            self.assertEqual(member.get('/api/admin/stats').status_code, 403)
            self.assertEqual(member.get('/dashboard/admin').location, '/dashboard/resident')
            self.assertEqual(member.get('/dashboard/resident').status_code, 200)
            notices = member.get('/api/notifications').get_json()
            self.assertEqual(notices['role'], 'resident')
            self.assertIsNone(notices['admin_promotion'])
            new = notices['role_change']
            self.assertEqual(new['title'], 'Your role has changed to Resident')
            old = next(n for n in notices['notifications'] if n['type'] == 'admin_promotion')
            self.assertTrue(old['is_read'])
            self.assertEqual(sum(n['type'] == 'admin_demotion' for n in notices['notifications']), 1)
            self.assertIsNone(unrelated.get('/api/notifications').get_json()['role_change'])
            member.post(f"/api/notifications/{new['id']}/read")
            self.assertIsNone(member.get('/api/notifications').get_json()['role_change'])
            self.assertEqual(main.post('/api/admin/promote-resident', json=payload).status_code, 200)
            self.assertEqual(member.get('/api/notifications').get_json()['role_change']['title'],
                             'You’ve been promoted to Admin')
        finally:
            member_socket.disconnect()
            other_socket.disconnect()

    def test_resident_can_only_create_society_maintenance_and_keeps_own_history(self):
        with app.app_context():
            old = MaintenanceRequest(title='Previous private request', description='Existing legacy request',
                                     request_type='private', is_public=False, created_by_id=self.ids['res_a'],
                                     society_name='Alpha Society', status='pending')
            peer = User(email='maintenance-peer@test.com', full_name='Maintenance Peer', phone='',
                        role='resident', user_type='resident', is_approved=True,
                        society_name='Alpha Society', flat_number='A-103')
            peer.set_password('pass123')
            db.session.add_all([old, peer])
            db.session.commit()
            old_id = old.id
        owner, peer, admin, foreign = (app.test_client() for _ in range(4))
        for client, email in ((owner, 'res_a'), (peer, 'maintenance-peer'),
                              (admin, 'admin_a'), (foreign, 'res_b')):
            self.assertEqual(self.login_as(client, f'{email}@test.com').status_code, 200)
        page = owner.get('/dashboard/resident').get_data(as_text=True)
        self.assertNotIn('Private (Personal)', page)
        self.assertNotIn('My Private Requests', page)
        self.assertIn('id="resident-my-requests"', page)
        url = '/api/maintenance-requests'
        base = {'title': 'Lift issue', 'description': 'Lift stops at ground floor'}
        for attempts in ({'request_type': 'private', 'is_public': False},
                         {'request_type': 'public', 'is_public': False},
                         {'request_type': 'private', 'is_public': True}, {}):
            self.assertEqual(owner.post(url, json={**base, **attempts}).status_code, 400)
        created = owner.post(url, json={**base, 'request_type': 'public', 'is_public': True})
        self.assertEqual(created.status_code, 200)
        new_id = created.get_json()['request_id']
        def ids(client, suffix=''):
            return {record['id'] for record in client.get(url + suffix).get_json()['requests']}
        self.assertEqual(ids(owner, '?mine=1'), {old_id, new_id})
        self.assertNotIn(old_id, ids(owner, '?type=public'))
        self.assertNotIn(old_id, ids(peer))
        self.assertIn(new_id, ids(peer, '?type=public'))
        self.assertNotIn(new_id, ids(foreign))
        self.assertIn(old_id, ids(admin))
        self.assertIn(new_id, ids(admin))

    def test_society_admin_can_create_and_assign_maintenance_from_own_workspace(self):
        admin, other, resident, provider = (app.test_client() for _ in range(4))
        for client, address in ((admin, 'admin_a@test.com'), (other, 'res_b@test.com'),
                                (resident, 'res_a@test.com'), (provider, 'biz@test.com')):
            self.assertEqual(self.login_as(client, address).status_code, 200)
        view = admin.get('/dashboard/admin').get_data(as_text=True)
        self.assertIn('id="admin-maintenance-compose"', view)
        self.assertIn('id="create-from-assign-work-btn"', view)
        self.assertNotIn('id="admin-maintenance-compose"', resident.get('/dashboard/resident').get_data(as_text=True))
        payload = dict(title='Repair main gate', description='Common entrance', request_type='public', is_public=True)
        self.assertEqual(provider.post('/api/maintenance-requests', json=payload).status_code, 403)
        response = admin.post('/api/maintenance-requests', json={**payload, 'society_name': 'Beta Society'})
        self.assertEqual(response.status_code, 200)
        request_id = response.get_json()['request_id']
        pending = admin.get('/api/maintenance-requests?type=public&status=pending').get_json()['requests']
        row = next(item for item in pending if item['id'] == request_id)
        self.assertEqual(row['society_name'], 'Alpha Society')
        self.assertIsNone(row['assigned_business_id'])
        self.assertNotIn(request_id, {item['id'] for item in other.get('/api/maintenance-requests').get_json()['requests']})
        self.assertIn(request_id, {item['id'] for item in resident.get('/api/maintenance-requests').get_json()['requests']})
        path = f'/api/maintenance-requests/{request_id}/assign'
        self.assertEqual(resident.post(path, json={'business_id': self.ids['biz']}).status_code, 403)
        self.assertNotIn(request_id, {item['id'] for item in provider.get('/api/business/bookings').get_json()['bookings']})
        self.assertEqual(admin.post(path, json={'business_id': self.ids['biz']}).status_code, 200)
        self.assertIn(request_id, {item['id'] for item in provider.get('/api/business/bookings').get_json()['bookings']})

    def test_shift_report_normalizes_ist_and_handles_overnight_shifts(self):
        guard, admin = app.test_client(), app.test_client()
        self.assertEqual(self.login_as(guard, 'guard_a@test.com').status_code, 200)
        self.assertEqual(self.login_as(admin, 'admin_a@test.com').status_code, 200)
        payload = {'shift_date': '2027-01-04', 'shift_start_time': '2027-01-04T00:15',
                   'shift_end_time': '2027-01-04T08:45', 'notes':'IST day boundary'}
        for invalid in ('wrong', 0, '2027-01-03T23:00'):
            self.assertEqual(guard.post('/api/shift-reports', json={**payload, 'shift_end_time': invalid}).status_code, 400)
        self.assertEqual(guard.get('/api/shift-reports').get_json()['reports'], [])
        result = guard.post('/api/shift-reports', json=payload)
        self.assertEqual(result.status_code, 200)
        report_id = result.get_json()['report_id']
        for client in (guard, admin):
            report = next(r for r in client.get('/api/shift-reports').get_json()['reports'] if r['id'] == report_id)
            self.assertEqual(report['shift_date'], '2027-01-04')
            self.assertEqual(report['shift_start_time'], '2027-01-03T18:45:00+00:00')
            self.assertEqual(report['shift_end_time'], '2027-01-04T03:15:00+00:00')
        overnight = guard.post('/api/shift-reports', json={
            'shift_date': '2027-01-04', 'shift_start_time': '2027-01-04T23:00',
            'shift_end_time': '2027-01-05T03:01:00+05:30',
        })
        self.assertEqual(overnight.status_code, 200)
        report = next(r for r in guard.get('/api/shift-reports').get_json()['reports'] if r['id'] == overnight.get_json()['report_id'])
        self.assertEqual(report['shift_start_time'], '2027-01-04T17:30:00+00:00')
        self.assertEqual(report['shift_end_time'], '2027-01-04T21:31:00+00:00')

    def test_admin_shift_alert_and_report_show_timing_notes_and_access_scope(self):
        guard, admin, resident, foreign, other_guard = (app.test_client() for _ in range(5))
        self.assertEqual(self.login_as(guard, 'guard_a@test.com').status_code, 200)
        self.assertEqual(self.login_as(admin, 'admin_a@test.com').status_code, 200)
        self.assertEqual(self.login_as(resident, 'res_a@test.com').status_code, 200)
        with app.app_context():
            User.query.filter_by(email='res_b@test.com').one().role = 'admin'
            peer = User(email='other_guard@test.com', full_name='Other Guard', phone='7777777777',
                        role='guard', user_type='resident', is_approved=True, society_name='Alpha Society')
            peer.set_password('pass123')
            db.session.add(peer)
            now = datetime(2027, 1, 4, 18, 40)
            for name, check_in in [('Night shift', now), ('Previous shift', now - timedelta(hours=2)),
                                    ('Only requested', None)]:
                db.session.add(VisitorLog(visitor_name=name, visitor_phone='9999999999', flat_number='A-102',
                                         society_name='Alpha Society', guard_id=self.ids['guard_a'],
                                         guard_check_in_time=check_in, created_at=now))
            db.session.commit()
        self.assertEqual(self.login_as(foreign, 'res_b@test.com').status_code, 200)
        self.assertEqual(self.login_as(other_guard, 'other_guard@test.com').status_code, 200)
        payload = {'shift_date': '2027-01-04', 'shift_start_time': '2027-01-04T23:00',
                   'shift_end_time': '2027-01-05T03:05', 'total_service_providers': 2,
                   'incidents': 'Gate B closed temporarily.', 'notes': 'Check the intercom on handover.'}
        with patch('app.emit_notification') as emit:
            response = guard.post('/api/shift-reports', json=payload)
            self.assertEqual(response.status_code, 200)
            emit.assert_called_once_with(self.ids['admin_a'], {'type': 'shift_report'})
        report_id = response.get_json()['report_id']
        url = f'/api/shift-reports/{report_id}'
        with app.app_context():
            notification = Notification.query.filter_by(related_id=report_id, notification_type='shift_report').one()
            notification.message = 'Legacy notification with no clock times'
            db.session.commit()
        report = admin.get(url).get_json()['report']
        self.assertEqual(report['duration_minutes'], 245)
        self.assertEqual(report['total_visitors'], 1)
        self.assertEqual(report['total_service_providers'], 2)
        self.assertEqual(report['notes'], payload['notes'])
        self.assertIn(report, admin.get('/api/shift-reports?limit=30').get_json()['reports'])
        self.assertIn('id="admin-shift-reports-view"', admin.get('/dashboard/admin').get_data(as_text=True))
        self.assertEqual(guard.get(url).status_code, 200)
        self.assertEqual(other_guard.get(url).status_code, 404)
        self.assertEqual(resident.get(url).status_code, 403)
        self.assertEqual(foreign.get(url).status_code, 404)
        alerts = admin.get('/api/notifications').get_json()['notifications']
        spot = next(a for a in alerts if a['type'] == 'shift_report')
        self.assertEqual(spot['report_id'], report_id)
        self.assertIn('4 Jan, 11:00 PM', spot['message'])
        self.assertIn('5 Jan, 03:05 AM (IST)', spot['message'])
        self.assertNotIn(payload['notes'], spot['message'])
        self.assertFalse(any(a['type'] == 'shift_report' for a in foreign.get('/api/notifications').get_json()['notifications']))
        with app.app_context():
            User.query.filter_by(id=self.ids['admin_a']).one().role = 'resident'
            db.session.commit()
        self.assertFalse(any(a['type'] == 'shift_report' for a in admin.get('/api/notifications').get_json()['notifications']))
        self.assertEqual(admin.get(url).status_code, 403)
        with app.app_context():
            legacy = ShiftReport(guard_id=self.ids['guard_a'], guard_name='Guard A', society_name='Alpha Society',
                                 shift_date='2027-01-05', shift_start_time=None)
            db.session.add(legacy)
            db.session.commit()
            legacy_id = legacy.id
        self.assertIsNone(guard.get(f'/api/shift-reports/{legacy_id}').get_json()['report']['duration_minutes'])

    def test_previously_dead_routes_are_registered(self):
        client = app.test_client()
        for path in ["/demo_resident", "/demo_admin", "/demo_guard", "/demo_business"]:
            resp = client.get(path)
            self.assertEqual(resp.status_code, 200, f"{path} failed")

    def test_public_demos_use_real_dashboards_but_no_real_identity_or_network(self):
        guest = app.test_client()
        signed_in = app.test_client()
        self.assertEqual(self.login_as(signed_in, 'admin_a@test.com').status_code, 200)
        anchors = {'resident': ('resident-dashboard-view', 'visitor-log-view', 901),
                   'admin': ('admin-dashboard-view', 'admin-shift-reports-view', 902),
                   'guard': ('guard-dashboard-view', 'shift-report-view', 903),
                   'business': ('dashboard-view', 'platform-billing-view', 904)}
        for role, (home, module, demo_id) in anchors.items():
            for client in (guest, signed_in):
                with self.subTest(role=role, signed_in=client is signed_in):
                    response = client.get(f'/demo_{role}')
                    html = response.get_data(as_text=True)
                    self.assertEqual(response.status_code, 200)
                    self.assertIn("connect-src 'none'", response.headers['Content-Security-Policy'])
                    self.assertIn("form-action 'none'", response.headers['Content-Security-Policy'])
                    self.assertIn(f'workspace--{role} workspace--demo', html)
                    self.assertIn(f'id="{home}"', html)
                    self.assertIn(f'id="{module}"', html)
                    self.assertIn(f'window.currentUserId = {demo_id};', html)
                    self.assertIn(f'/static/demo-fixtures-{role}.js', html)
                    self.assertNotIn('admin_a@test.com', html)
                    self.assertNotIn('socket.io-4.8.1.min.js', html)
                    self.assertNotIn('checkout.razorpay.com', html)
        live = signed_in.get('/dashboard/admin').get_data(as_text=True)
        self.assertNotIn('demo-workspace.js', live)
        self.assertNotIn('workspace--demo', live)

    def test_forgot_password_never_leaks_debug_token(self):
        client = app.test_client()
        with patch('app.auth_mail_settings', return_value=None):
            resp = client.post("/api/forgot-password", json={"email": "admin_a@test.com"})
        self.assertEqual(resp.status_code, 503)
        data = resp.get_json()
        self.assertNotIn("debug_token", data)

    def test_footer_links_to_urvoic_social_profiles(self):
        page = app.test_client().get('/').get_data(as_text=True)
        footer = page.split('<footer class="urv-footer"', 1)[1].split('</footer>', 1)[0]
        for name, url in [('Instagram', 'https://www.instagram.com/urvoic'),
                          ('YouTube', 'https://youtube.com/@urvoic')]:
            link = footer.split(f'href="{url}" target="_blank" rel="noopener noreferrer">', 1)[1].split("</a>", 1)[0]
            self.assertIn('<svg aria-hidden="true"', link)
            self.assertIn(f"<span>{name}</span>", link)

    def test_public_auth_controls_are_independently_opt_in(self):
        client = app.test_client()
        for verify, recovery in ((False, False), (True, False), (False, True), (True, True)):
            with self.subTest(verify=verify, recovery=recovery), patch.dict(os.environ, {
                'SIGNUP_EMAIL_VERIFICATION_ENABLED': str(verify).lower(),
                'PASSWORD_RECOVERY_UI_ENABLED': str(recovery).lower(),
            }):
                page = client.get('/').get_data(as_text=True)
                self.assertEqual('id="verifyEmailDialog"' in page, verify)
                self.assertEqual('Resend verification email' in page, verify)
                self.assertEqual('id="forgotPasswordDialog"' in page, recovery)
                self.assertEqual('Forgot password?' in page, recovery)
                self.assertNotIn('/google_login', page)

    def test_signup_without_verification_still_requires_society_approval(self):
        admin, applicant = app.test_client(), app.test_client()
        credentials = {'email': 'approval-only@example.test', 'password': 'test-password-1'}
        payload = {**credentials, 'full_name': 'Approval Only', 'phone': '9000000010', 'user_type': 'resident',
                   'society_name': 'Alpha Society', 'flat_number': 'A-109'}
        self.assertEqual(self.login_as(admin, 'admin_a@test.com').status_code, 200)
        with patch.dict(os.environ, {'SIGNUP_EMAIL_VERIFICATION_ENABLED': 'false', 'APPROVAL_EMAIL_ENABLED': 'false'}):
            with patch('app.send_account_email') as mail:
                response = applicant.post('/api/signup', json=payload)
                self.assertEqual(response.status_code, 200)
                self.assertFalse(response.get_json().get('verification_required', False))
                self.assertEqual(applicant.post('/api/login', json=credentials).status_code, 403)
                phone_auth = {'identifier': '+91 90000 00010', 'password': credentials['password']}
                self.assertEqual(applicant.post('/api/login', json=phone_auth).status_code, 403)
                requests = admin.get('/api/admin/approval-requests').get_json()['requests']
                entry = next(entry for entry in requests if entry['requester_email'] == credentials['email'])
                approved = admin.post('/api/admin/approve-join-request', json={'request_id': entry['id']})
                self.assertEqual(approved.status_code, 200)
                self.assertEqual(applicant.post('/api/login', json=credentials).status_code, 200)
                self.assertEqual(app.test_client().post('/api/login', json=phone_auth).status_code, 200)
                mail.assert_not_called()

    def test_phone_login_resolves_existing_accounts_and_keeps_legacy_email(self):
        with app.app_context():
            phones = {'admin_a': '9876543210', 'res_a': '+91 98765-43211',
                      'guard_a': '919876543212', 'biz': '+1 (202) 555-0141'}
            for key, phone in phones.items():
                db.session.get(User, self.ids[key]).phone = phone
            db.session.commit()
        for key, identifier, path in (
            ('admin_a', '+91 (98765) 43210', '/dashboard/admin'),
            ('res_a', '9876543211', '/dashboard/resident'),
            ('guard_a', '0091 98765 43212', '/dashboard/guard'),
            ('biz', '+1 202 555 0141', '/dashboard/business'),
        ):
            with self.subTest(role=key):
                client = app.test_client()
                result = client.post('/api/login', json={'identifier': identifier, 'password': 'pass123'})
                self.assertEqual(result.status_code, 200)
                payload = result.get_json()
                self.assertEqual(payload['user']['id'], self.ids[key])
                self.assertEqual(payload['redirect_url'], path)
        self.assertEqual(self.login_as(app.test_client(), 'RES_A@TEST.COM').status_code, 200)
        self.assertEqual(self.login_as(app.test_client(), '9876543211').status_code, 200)

    def test_phone_login_keeps_password_and_approval_rules_and_excludes_super_admin(self):
        with app.app_context():
            resident = db.session.get(User, self.ids['res_a'])
            resident.email_verification_required = True
            operator = User(email='operator-phone@example.test', phone='+91 98765 43219',
                            full_name='Synthetic operator', user_type='super_admin',
                            role='super_admin', is_approved=True)
            operator.set_password('synthetic-test-only')
            db.session.add(operator)
            db.session.commit()
        client = app.test_client()
        route = '/api/login'
        def login_phone(v, password='pass123'):
            return client.post(route, json={'identifier': v, 'password': password})
        self.assertEqual(login_phone('2222222222', 'wrong test password').status_code, 401)
        self.assertEqual(login_phone('1111111111 extension 2').status_code, 401)
        verification = login_phone('2222222222')
        self.assertEqual(verification.status_code, 403)
        self.assertTrue(verification.get_json()['verification_required'])
        pending = login_phone('4444444444')
        self.assertEqual(pending.status_code, 403)
        self.assertFalse(pending.get_json()['is_approved'])
        self.assertEqual(login_phone('9876543219','synthetic-test-only').status_code, 401)
        self.assertEqual(login_phone('operator-phone@example.test','synthetic-test-only').status_code, 401)
        self.assertEqual(login_phone('admin','synthetic-test-only').get_json()['user']['role'], 'super_admin')

    def test_non_unique_phones_fall_back_to_email_without_selecting_an_account(self):
        with app.app_context():
            db.session.get(User, self.ids['res_a']).phone = '9876543210'
            db.session.get(User, self.ids['res_b']).phone = '+91 98765-43210'
            db.session.commit()
        client = app.test_client()
        result = client.post('/api/login', json={'identifier':'9876543210','password':'pass123'})
        self.assertEqual(result.status_code, 401)
        self.assertEqual(result.get_json()['message'], 'Invalid credentials')
        self.assertEqual(self.login_as(client,'res_a@test.com').get_json()['user']['id'], self.ids['res_a'])
        self.assertEqual(self.login_as(client,'res_b@test.com').get_json()['user']['id'], self.ids['res_b'])

    def test_signup_email_confirmation_is_separate_from_society_approval(self):
        auth = dict(email='verify-resident@example.test', password='new-password-1')
        admin, applicant = app.test_client(), app.test_client()
        self.assertEqual(self.login_as(admin, 'admin_a@test.com').status_code, 200)
        payload = {**auth, 'full_name': 'Email Verify QA', 'phone': '9000000010', 'user_type': 'resident',
                   'society_name': 'Alpha Society', 'flat_number': 'A-109'}
        config = {'SIGNUP_EMAIL_VERIFICATION_ENABLED': 'true', 'RESEND_API_KEY': 'test-only',
                  'URVOIC_EMAIL_FROM': 'Urvoic <accounts@example.test>',
                  'URVOIC_PUBLIC_BASE_URL': 'https://qa.example.test'}
        with patch.dict(os.environ, config), patch('app.requests.post') as send:
            send.return_value.json.return_value = {'id': 'verification-test'}
            signup = applicant.post('/api/signup', json=payload)
            self.assertEqual(signup.status_code, 200)
            self.assertTrue(signup.get_json()['verification_required'])
            self.assertEqual(signup.get_json()['verification_email_status'], 'sent')
            self.assertEqual(send.call_args.args[0], 'https://api.resend.com/emails')
            invite = send.call_args.kwargs['json']
            self.assertEqual(invite['to'], [auth['email']])
            token = invite['text'].split('https://qa.example.test/verify-email#verification=')[1].split()[0]
            self.assertNotIn(token, signup.get_data(as_text=True))
            self.assertEqual(applicant.post('/api/login', json=auth).get_json()['verification_required'], True)
            self.assertEqual(admin.get('/api/admin/approval-requests').get_json()['requests'], [])
            self.assertEqual(admin.get('/api/notifications').get_json()['notifications'], [])
            with app.app_context():
                uid = User.query.filter_by(email=auth['email']).one().id
                first = ApprovalRequest.query.filter_by(requester_id=uid).one().id
            self.assertEqual(admin.post('/api/admin/approve-join-request', json={'request_id': first}).status_code, 409)
            self.assertEqual(applicant.get('/verify-email?token=' + token).status_code, 200)
            self.assertTrue(applicant.post('/api/login', json=auth).get_json()['verification_required'])
            self.assertEqual(applicant.post('/verify-email', data={'token': token + 'wrong'}).status_code, 400)
            self.assertEqual(applicant.post('/api/resend-verification', json={'email': auth['email']}).status_code, 200)
            self.assertEqual(send.call_count, 1)
            verified = applicant.post('/verify-email', data={'token': token})
            self.assertEqual(verified.status_code, 200)
            self.assertEqual(verified.headers['Referrer-Policy'], 'no-referrer')
            login = applicant.post('/api/login', json=auth)
            self.assertEqual(login.status_code, 403)
            self.assertFalse(login.get_json()['is_approved'])
            self.assertEqual(applicant.post('/verify-email', data={'token': token}).status_code, 200)
            self.assertEqual(len(admin.get('/api/notifications').get_json()['notifications']), 1)
            self.assertEqual(admin.get('/api/admin/approval-requests').get_json()['requests'][0]['id'], first)
            with patch.dict(os.environ, {'APPROVAL_EMAIL_ENABLED': 'false'}):
                self.assertEqual(admin.post('/api/admin/approve-join-request', json={'request_id': first}).status_code, 200)
            self.assertEqual(applicant.post('/api/login', json=auth).get_json()['redirect_url'], '/dashboard/resident')

    def test_failed_signup_email_can_be_resent_without_enabling_access(self):
        client = app.test_client()
        payload = {'email': 'verify-business@example.test', 'password': 'business-local-1', 'full_name': 'Email Business QA',
                   'user_type': 'business', 'phone': '9000000010', 'business_name': 'Test provider'}
        with patch.dict(os.environ, {'SIGNUP_EMAIL_VERIFICATION_ENABLED': 'true'}), patch('app.auth_mail_settings', return_value=None):
            self.assertEqual(client.post('/api/signup', json=payload).status_code, 503)
            with app.app_context():
                self.assertIsNone(User.query.filter_by(email=payload['email']).first())
        config = {'SIGNUP_EMAIL_VERIFICATION_ENABLED': 'true', 'RESEND_API_KEY': 'test-only',
                  'URVOIC_EMAIL_FROM': 'Urvoic <accounts@example.test>'}
        with patch.dict(os.environ, config), patch('app.requests.post') as send:
            send.side_effect = OSError('mock offline')
            signup = client.post('/api/signup', json=payload)
            self.assertEqual(signup.get_json()['verification_email_status'], 'failed')
            self.assertEqual(client.get('/api/current-user').status_code, 401)
            self.assertTrue(client.post('/api/login', json=payload).get_json()['verification_required'])
            with app.app_context():
                user = User.query.filter_by(email=payload['email']).one()
                user.email_verification_sent_at -= timedelta(minutes=2)
                db.session.commit()
            send.side_effect = None
            send.return_value.json.return_value = {'id': 'resent-test'}
            self.assertEqual(client.post('/api/resend-verification', json={'email': payload['email']}).status_code, 200)
            tok = send.call_args.kwargs['json']['text'].split('#verification=')[1].split()[0]
            self.assertEqual(client.post('/verify-email', data={'token': tok}).status_code, 200)
            self.assertEqual(client.post('/api/login', json=payload).get_json()['redirect_url'], '/dashboard/business')

    def test_society_founder_and_legacy_google_signin_cannot_bypass_email_verification(self):
        client = app.test_client()
        email = 'founder-test@gmail.com'
        payload = dict(society_name='Verification Founder Test', address='Test Street', city_state_pincode='Test City 123456',
                       admin_flat_number='A-101', admin_name='Founding Admin', admin_email=email, admin_phone='9100000000',
                       password='founder-test-password')
        config = {'SIGNUP_EMAIL_VERIFICATION_ENABLED': 'true', 'RESEND_API_KEY': 'test-only',
                  'URVOIC_EMAIL_FROM': 'Urvoic <accounts@example.test>', 'GOOGLE_OAUTH_CLIENT_ID': 'fake',
                  'GOOGLE_OAUTH_CLIENT_SECRET': 'fake'}
        with patch.dict(os.environ, config), patch('app.requests.post') as send:
            send.return_value.json.return_value = {'id': 'founder-test'}
            self.assertEqual(client.post('/api/register-society', json=payload).status_code, 200)
            token = send.call_args.kwargs['json']['text'].split('#verification=')[1].split()[0]
        self.assertEqual(client.get('/api/current-user').status_code, 401)
        self.assertEqual(client.get('/api/societies?search=Verification+Founder').get_json()['societies'], [])
        with client.session_transaction() as session:
            session['google_auth_state'] = 'validation-state'
        with patch.dict(os.environ, config), patch('google_auth.requests.post') as oauth, patch('google_auth.requests.get') as profile:
            oauth.return_value.json.return_value = {'access_token': 'local-scripted'}
            profile.return_value.json.return_value = {'email_verified': True, 'sub': 'local-google-id', 'email': email}
            callback = client.get('/google_login/callback?code=example&state=validation-state')
            self.assertEqual(callback.location, '/?verify=1')
        with app.app_context():
            self.assertIsNone(GoogleIdentity.query.filter_by(subject='local-google-id').first())
        self.assertEqual(client.post('/api/login', json={'email': email, 'password': payload['password']}).status_code, 403)
        self.assertEqual(client.post('/verify-email', data={'token': token}).status_code, 200)
        self.assertEqual(client.post('/api/login', json={'email': email, 'password': payload['password']}).get_json()['redirect_url'],
                         '/dashboard/admin')

    def test_password_reset_email_is_single_use_and_revokes_existing_sessions(self):
        existing, requester = app.test_client(), app.test_client()
        email = 'admin_a@test.com'
        self.assertEqual(self.login_as(existing, email).status_code, 200)
        config = {'RESEND_API_KEY': 'test-only', 'URVOIC_EMAIL_FROM': 'Urvoic <accounts@example.test>',
                  'URVOIC_PUBLIC_BASE_URL': 'https://qa.example.test'}
        with patch.dict(os.environ, config), patch('app.requests.post') as send:
            send.return_value.json.return_value = {'id': 'reset-test'}
            unknown = requester.post('/api/forgot-password', json={'email': 'unknown@example.test'})
            response = requester.post('/api/forgot-password', json={'email': email})
            self.assertEqual(unknown.get_json(), response.get_json())
            self.assertEqual(send.call_count, 1)
            recovery = send.call_args.kwargs['json']
            self.assertEqual(recovery['to'], [email])
            token = recovery['text'].split('https://qa.example.test/?reset=1#recovery=')[1].split()[0]
            self.assertNotIn(token, response.get_data(as_text=True))
            requester.post('/api/forgot-password', json={'email': email})
            self.assertEqual(send.call_count, 1)
            with app.app_context():
                record = PasswordResetToken.query.filter_by(user_id=self.ids['admin_a'], used=False).one()
                self.assertNotEqual(record.token, token)
            body = {'token': token, 'new_password': 'changed-secret-123'}
            self.assertEqual(requester.post('/api/reset-password', json=body).status_code, 200)
            self.assertEqual(requester.post('/api/reset-password', json=body).status_code, 400)
            self.assertEqual(existing.get('/api/current-user').status_code, 401)
            self.assertEqual(self.login_as(requester, email).status_code, 401)
            self.assertEqual(self.login_as(requester, email, body['new_password']).status_code, 200)

    def test_signup_cannot_escalate_to_admin(self):
        client = app.test_client()
        resp = client.post(
            "/api/signup",
            json={
                "email": "attacker@test.com",
                "password": "password123",
                "full_name": "Attacker",
                "phone": "9998887776",
                "user_type": "business",
                "role": "admin",
                "society_name": "Alpha Society",
            },
        )
        self.assertEqual(resp.status_code, 200)
        with app.app_context():
            u = User.query.filter_by(email="attacker@test.com").first()
            self.assertIsNotNone(u)
            self.assertEqual(u.role, "business")
            self.assertFalse(u.is_main_admin)

        resp2 = client.post(
            "/api/signup",
            json={
                "email": "attacker2@test.com",
                "password": "password123",
                "full_name": "Attacker 2",
                "phone": "9998887775",
                "user_type": "resident",
                "role": "admin",
                "society_name": "Alpha Society",
                "flat_number": "A-999",
            },
        )
        self.assertEqual(resp2.status_code, 200)
        with app.app_context():
            u2 = User.query.filter_by(email="attacker2@test.com").first()
            self.assertEqual(u2.role, "resident")
            self.assertFalse(u2.is_approved)

    def test_cross_society_idor_protections(self):
        client = app.test_client()
        self.login_as(client, "admin_a@test.com")

        # Admin A cannot approve Pending B from Beta Society
        resp = client.post(f"/api/admin/approve-user/{self.ids['pending_b']}")
        self.assertEqual(resp.status_code, 404)

        # Admin A's visitor history contains only Alpha Society arrivals.
        history = client.get('/api/visitor-logs/history').get_json()['visitors']
        self.assertNotIn(self.ids['visitor_b'], {item['id'] for item in history})

        # Resident A cannot upvote/comment on Beta Society request
        client_res = app.test_client()
        self.login_as(client_res, "res_a@test.com")
        self.assertEqual(
            client_res.post(f"/api/maintenance-requests/{self.ids['req_b']}/upvote").status_code,
            404,
        )
        self.assertEqual(
            client_res.post(
                f"/api/maintenance-requests/{self.ids['req_b']}/comment",
                json={"comment": "cross-tenant"},
            ).status_code,
            404,
        )
        self.assertEqual(
            client_res.get(f"/api/maintenance-requests/{self.ids['req_b']}/comments").status_code,
            404,
        )

        # Resident cannot create arbitrary payments via POST /api/payments
        self.assertEqual(
            client_res.post(
                "/api/payments",
                json={"amount": 100, "payment_type": "maintenance"},
            ).status_code,
            403,
        )

    def test_guard_checkin_checkout_works_with_role_guard(self):
        client = app.test_client()
        self.login_as(client, "guard_a@test.com")
        r1 = client.post(f"/api/guard/visitor-checkin/{self.ids['visitor_a']}")
        self.assertEqual(r1.status_code, 200)
        r2 = client.post(f"/api/guard/visitor-checkout/{self.ids['visitor_a']}")
        self.assertEqual(r2.status_code, 410)

    def test_review_photo_and_business_payments_retired(self):
        resident = app.test_client()
        self.login_as(resident, 'res_a@test.com')
        output = BytesIO()
        Image.new('RGB', (24, 24)).save(output, format='PNG')
        photo = 'data:image/png;base64,' + base64.b64encode(output.getvalue()).decode()
        targets = resident.get('/api/reviews/targets').get_json()['targets']
        self.assertIn(self.ids['guard_a'], {item['id'] for item in targets if item['category'] == 'guard'})
        result = resident.post('/api/reviews', json={
            'target_id': self.ids['biz'], 'rating': 5, 'review_text': 'Great work', 'photo': photo,
        })
        self.assertEqual(result.status_code, 200)
        review = resident.get('/api/reviews').get_json()['reviews'][0]
        image = resident.get(review['photo_url'])
        self.assertEqual(image.mimetype, 'image/jpeg')
        business = app.test_client()
        self.login_as(business, 'biz@test.com')
        self.assertEqual(business.get('/api/reviews').get_json()['reviews'][0]['reviewer_name'], 'Resident A')
        self.assertEqual(business.get('/api/payments').status_code, 403)
        self.assertEqual(business.post('/api/business/send-bill', json={}).status_code, 404)


    def test_socketio_auth_and_chat_send_message(self):
        # The transport rejects unauthenticated Socket.IO connections.
        anon_sock = socketio.test_client(app)
        self.assertFalse(anon_sock.is_connected())

        # Cross-society user cannot send to Alpha Society chat group
        client_b = app.test_client()
        self.login_as(client_b, "res_b@test.com")
        sock_b = socketio.test_client(app, flask_test_client=client_b)
        sock_b.emit("join_chat_group", {"group_id": self.ids["group_a"]})
        sock_b.emit("send_message", {"group_id": self.ids["group_a"], "message": "intruder"})
        with app.app_context():
            self.assertEqual(ChatMessage.query.count(), 0)
        sock_b.disconnect()

        # Approved Alpha resident CAN join and send message
        client_a = app.test_client()
        self.login_as(client_a, "res_a@test.com")
        sock_a = socketio.test_client(app, flask_test_client=client_a)
        sock_a.emit("join_chat_group", {"group_id": self.ids["group_a"]})
        sock_a.emit("send_message", {"group_id": self.ids["group_a"], "message": "Hello neighbors!"})
        with app.app_context():
            msgs = ChatMessage.query.all()
            self.assertEqual(len(msgs), 1)
            self.assertEqual(msgs[0].message, "Hello neighbors!")
        sock_a.disconnect()


    def test_chat_7_day_expiry_in_history_preview_and_storage(self):
        g, u = self.ids['group_a'], self.ids['res_a']
        with app.app_context():
            now = datetime.utcnow()
            for content, sent in [('expired', now-timedelta(days=7, minutes=1)),
                                  ('boundary-active', now-timedelta(days=7, minutes=-1)),
                                  ('recent', now)]:
                db.session.add(ChatMessage(message=content, group_id=g, sender_id=u,
                                          sender_name='Resident A', created_at=sent))
            db.session.commit()
        resident = app.test_client()
        self.login_as(resident, 'res_a@test.com')
        for url in (f'/api/chat-groups/{g}/messages', f'/api/chat/messages?group_id={g}'):
            data = resident.get(url).get_json()
            self.assertEqual(data['retention_days'], 7)
            self.assertEqual([m['message'] for m in data['messages']], ['boundary-active', 'recent'])
        self.assertEqual(resident.get('/api/chat-groups/society').get_json()['groups'][0]['last_message'], 'recent')
        with app.app_context():
            self.assertEqual(purge_expired_chat_messages(1), 1)
            self.assertEqual(purge_expired_chat_messages(1), 0)
            self.assertEqual(ChatMessage.query.count(), 2)

    def test_chat_group_approval_and_live_delivery_are_scoped_and_idempotent(self):
        admin, resident, outsider = (app.test_client() for _ in range(3))
        self.login_as(admin, 'admin_a@test.com')
        self.login_as(resident, 'res_a@test.com')
        self.login_as(outsider, 'res_b@test.com')
        created = admin.post('/api/chat-groups/create', json={'name':'Committee','visibility':'approval'})
        self.assertEqual(created.status_code, 200)
        gid = created.get_json()['group_id']
        base = f'/api/chat-groups/{gid}'
        sock = socketio.test_client(app, flask_test_client=resident)
        admin_sock = socketio.test_client(app, flask_test_client=admin)
        self.assertFalse(sock.emit('join_chat_group', {'group_id':gid}, callback=True)['success'])
        self.assertEqual(resident.get(base+'/messages').status_code, 404)
        self.assertEqual(outsider.post(base+'/join-request').status_code, 404)
        for _ in range(2):
            self.assertEqual(resident.post(base+'/join-request').get_json()['access_state'], 'pending')
        notices = admin.get('/api/notifications').get_json()['notifications']
        self.assertEqual(sum(n['title']=='Chat access request' for n in notices), 1)
        self.assertIsNone(next(g for g in resident.get('/api/chat-groups/society').get_json()['groups']
                              if g['id']==gid)['last_message'])
        self.assertEqual(len(admin.get('/api/chat-groups/join-requests').get_json()['requests']), 1)
        url = base + f"/join-requests/{self.ids['res_a']}/approve"
        self.assertEqual(resident.post(url).status_code, 403)
        for _ in range(2):
            self.assertEqual(admin.post(url).status_code, 200)
        notices = resident.get('/api/notifications').get_json()['notifications']
        self.assertEqual(sum(n['title']=='Chat access approved' for n in notices), 1)
        self.assertTrue(sock.emit('join_chat_group', {'group_id':gid}, callback=True)['success'])
        self.assertTrue(admin_sock.emit('join_chat_group', {'group_id':gid}, callback=True)['success'])
        admin_sock.get_received()
        sent = resident.post(base+'/send', json={'message':'Authorized live update'})
        self.assertEqual(sent.status_code, 200)
        notices = admin_sock.get_received()
        self.assertEqual([e['args'][0]['id'] for e in notices if e['name']=='new_message'], [sent.get_json()['message_id']])
        self.assertEqual(resident.post(base+'/send', json={'message':' '*5}).status_code, 400)
        self.assertEqual(sock.emit('send_message', {'group_id':gid,'message':'a'*2001}, callback=True)['success'],False)
        self.assertEqual(admin.get(base+'/messages').get_json()['messages'][0]['message'], 'Authorized live update')
        self.assertEqual(outsider.get(base+'/messages').status_code,404)
        sock.disconnect()
        admin_sock.disconnect()

    def test_login_validation_and_api_session_format(self):
        client = app.test_client()
        self.assertEqual(client.post('/api/login', json={}).status_code, 400)
        response = client.get('/api/current-user')
        self.assertEqual(response.status_code, 401)
        self.assertTrue(response.is_json)

    def test_registered_society_name_is_unique(self):
        client = app.test_client()
        payload = {
            'admin_email': 'owner@test.com', 'admin_name': 'Owner', 'admin_phone': '1234567890',
            'admin_flat_number': 'a-1', 'society_name': 'New Society', 'address': '1 Test Road',
            'city_state_pincode': 'Pune Maharashtra 411001', 'total_blocks': 1,
            'total_flats': 10, 'password': 'password123',
        }
        self.assertEqual(client.post('/api/register-society', json=payload).status_code, 200)
        with app.app_context():
            society = Society.query.filter_by(name='New Society').one()
            owner = User.query.filter_by(email=payload['admin_email']).one()
            self.assertEqual(owner.society_id, society.id)
        payload.update(admin_email='another@test.com', society_name=' new society ')
        self.assertEqual(client.post('/api/register-society', json=payload).status_code, 409)

    def test_dashboard_reads_do_not_refresh_cookie_after_signout(self):
        client = app.test_client()
        self.login_as(client, 'admin_a@test.com')
        for endpoint in ('/dashboard/admin', '/api/current-user', '/api/admin/stats'):
            response = client.get(endpoint)
            self.assertEqual(response.status_code, 200)
            self.assertFalse(any(value.startswith('session=') or value.startswith('remember_token=')
                                 for value in response.headers.getlist('Set-Cookie')))
        self.assertEqual(client.post('/api/logout').status_code, 200)
        self.assertEqual(client.get('/api/current-user').status_code, 401)

    def test_society_applicant_admin_notice_and_first_login_notification(self):
        with app.app_context():
            other_admin = User(email='beta-admin@example.test', full_name='Beta Admin', phone='9000000011',
                               user_type='resident', role='admin', society_name='Beta Society', is_approved=True)
            other_admin.set_password('pass123')
            db.session.add(other_admin)
            db.session.commit()
        admin = app.test_client()
        self.login_as(admin, 'admin_a@test.com')
        other = app.test_client()
        self.login_as(other, 'beta-admin@example.test')
        for role in ('resident', 'guard'):
            with self.subTest(role=role):
                applicant = app.test_client()
                email = role + '-application@example.test'
                payload = {'email': email, 'password': 'local-password', 'full_name': 'Test New ' + role,
                           'phone': '9000000010', 'user_type': 'resident', 'role': role,
                           'society_name': 'Alpha Society', 'flat_number': 'A-105'}
                self.assertEqual(applicant.post('/api/signup', json=payload).status_code, 200)
                notice = admin.get('/api/notifications').get_json()['notifications'][0]
                self.assertEqual(notice['type'], 'society_application')
                self.assertIn(payload['full_name'], notice['message'])
                self.assertEqual(other.get('/api/notifications').get_json()['notifications'], [])
                auth = {'email': email, 'password': payload['password']}
                self.assertEqual(applicant.post('/api/login', json=auth).status_code, 403)
                requests = admin.get('/api/admin/approval-requests').get_json()['requests']
                target = next(req for req in requests if req['requester_email'] == email)
                with patch.dict(os.environ, {'APPROVAL_EMAIL_ENABLED': 'false'}), patch('app.smtplib.SMTP') as smtp:
                    response = admin.post('/api/admin/approve-join-request', json={'request_id': target['id']})
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(response.get_json()['email_status'], 'disabled')
                    self.assertIn('Ask the applicant to sign in', response.get_json()['message'])
                    smtp.assert_not_called()
                self.assertEqual(admin.post('/api/admin/approve-join-request', json={'request_id': target['id']}).status_code, 404)
                login = applicant.post('/api/login', json=auth)
                self.assertEqual(login.get_json()['redirect_url'], '/dashboard/' + role)
                self.assertIn('data-resume-dashboard="/dashboard/' + role + '"', applicant.get('/').get_data(as_text=True))
                notices = applicant.get('/api/notifications').get_json()['notifications']
                self.assertEqual([item['type'] for item in notices], ['society_application_approved'])
                self.assertFalse(notices[0]['is_read'])

    def test_google_society_join_queues_same_admin_notice(self):
        applicant = app.test_client()
        with applicant.session_transaction() as session:
            session['google_onboarding'] = {'subject': 'google-local-test', 'email': 'google-qa@example.test', 'name': 'Google QA'}
            session['google_join_csrf'] = 'local-test-csrf'
        response = applicant.post('/google_login/onboarding', data={
            'csrf': 'local-test-csrf', 'society': 'Alpha Society', 'flat': 'A-108', 'phone': '9000000012'
        })
        self.assertEqual(response.status_code, 302)
        self.assertIn('pending_approval=1', response.location)
        admin = app.test_client()
        self.login_as(admin, 'admin_a@test.com')
        request = admin.get('/api/admin/approval-requests').get_json()['requests'][0]
        self.assertEqual(request['requester_email'], 'google-qa@example.test')
        notices = admin.get('/api/notifications').get_json()['notifications']
        self.assertEqual([item['type'] for item in notices], ['society_application'])
        self.assertIn('Google QA', notices[0]['message'])

    def test_approval_smtp_is_opt_in_and_cannot_rollback_approval(self):
        admin = app.test_client()
        self.login_as(admin, 'admin_a@test.com')
        for smtp_fails in (False, True):
            with self.subTest(smtp_fails=smtp_fails):
                applicant = app.test_client()
                email = f'approval-smtp-{int(smtp_fails)}@example.test'
                signup = applicant.post('/api/signup', json={
                    'email': email, 'password': 'local-password', 'full_name': 'Email QA',
                    'phone': '9000000012', 'user_type': 'resident', 'role': 'resident',
                    'society_name': 'Alpha Society', 'flat_number': 'A-109',
                })
                self.assertEqual(signup.status_code, 200)
                requests = admin.get('/api/admin/approval-requests').get_json()['requests']
                pending = next(req for req in requests if req['requester_email'] == email)
                config = {'APPROVAL_EMAIL_ENABLED': 'true', 'SMTP_HOST': 'smtp.example.test',
                          'SMTP_USER': 'bot@example.test', 'SMTP_PASSWORD': 'mock-only', 'SMTP_PORT': '587'}
                with patch.dict(os.environ, config), patch('app.smtplib.SMTP') as smtp:
                    if smtp_fails:
                        smtp.side_effect = OSError('synthetic SMTP unavailable')
                    result = admin.post('/api/admin/residents/approve', json={'user_id': pending['requester_id']})
                    self.assertEqual(result.status_code, 200)
                    self.assertEqual(result.get_json()['email_status'], 'failed' if smtp_fails else 'sent')
                    if not smtp_fails:
                        message = smtp.return_value.__enter__.return_value.send_message.call_args.args[0]
                        self.assertEqual(message['To'], email)
                        self.assertIn('Alpha Society', message.get_content())
                self.assertEqual(applicant.post('/api/login', json={'email': email, 'password': 'local-password'}).status_code, 200)
                self.assertEqual(applicant.get('/api/notifications').get_json()['notifications'][0]['type'], 'society_application_approved')

    def test_new_resident_and_guard_are_explicitly_pending(self):
        for role, flat in (('resident', 'A-106'), ('guard', '')):
            with self.subTest(role=role):
                client = app.test_client()
                email = f'new-{role}@example.test'
                response = client.post('/api/signup', json={
                    'email': email, 'password': 'synthetic-password', 'full_name': 'Test Person',
                    'phone': '9876543210', 'user_type': 'resident', 'role': role,
                    'society_name': 'Alpha Society', 'flat_number': flat,
                })
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.get_json()['requires_approval'])
                self.assertNotIn('user', response.get_json())
                self.assertEqual(client.get('/api/current-user').status_code, 401)
                login = client.post('/api/login', json={'email': email, 'password': 'synthetic-password'})
                self.assertEqual(login.status_code, 403)
                self.assertIn('pending', login.get_json()['message'])

    def test_all_authenticated_dashboards_render_role_workspaces(self):
        for role, email, marker in (('admin','admin_a@test.com','Society overview'),
                                     ('resident','res_a@test.com','Society services'),
                                     ('guard','guard_a@test.com','Gate operations'),
                                     ('business','biz@test.com','Business tools')):
            with self.subTest(role=role):
                client = app.test_client()
                self.login_as(client, email)
                result = client.get(f'/dashboard/{role}')
                self.assertEqual(result.status_code, 200)
                html = result.get_data(as_text=True)
                self.assertIn(marker, html)
                self.assertIn('/static/authenticated-workspace.css', html)
                self.assertIn('/static/workspace-icons.js', html)
                self.assertNotIn('unpkg.com/lucide', html)

    def test_workspace_shift_counts_use_one_ist_day(self):
        with app.app_context():
            for when in (datetime(2027,1,2,18,29),datetime(2027,1,2,18,30),
                         datetime(2027,1,3,18,29),datetime(2027,1,3,18,30)):
                db.session.add(VisitorLog(visitor_name='Shift sample',visitor_phone='9876543210',
                    flat_number='A-102',society_name='Alpha Society',guard_id=self.ids['guard_a'],
                    created_at=when))
            db.session.commit()
        guard = app.test_client()
        self.login_as(guard, 'guard_a@test.com')
        self.assertEqual(guard.post('/api/shift-reports', json={'shift_date':'bad'}).status_code,400)
        self.assertEqual(guard.post('/api/shift-reports', json={'shift_date':'2027-01-03'}).status_code,200)
        self.assertEqual(guard.get('/api/shift-reports').get_json()['reports'][0]['total_visitors'],2)

    def test_pending_bill_reminder_reaches_only_intended_resident_bell(self):
        with app.app_context():
            bill = Payment(payer_id=self.ids['res_a'],payer_name='Resident A',payee_id=self.ids['admin_a'],
                amount=125,payment_type='society_bill',status='pending',due_date='2027-01-10',society_name='Alpha Society')
            db.session.add(bill)
            db.session.flush()
            bill_id = bill.id
            db.session.commit()
        admin = app.test_client()
        self.login_as(admin, 'admin_a@test.com')
        self.assertEqual(admin.post('/api/admin/payments/send-reminder',json={'payment_id':bill_id}).status_code,200)
        for email, expected in (('res_a@test.com',True),('res_b@test.com',False)):
            resident = app.test_client()
            self.login_as(resident, email)
            notices = resident.get('/api/notifications').get_json()['notifications']
            self.assertEqual(any(notice['title']=='Payment reminder' for notice in notices),expected)

    def test_four_demo_roles_use_direct_links_and_local_actions(self):
        client = app.test_client()
        for role in ('resident', 'admin', 'guard', 'business'):
            with self.subTest(role=role):
                response = client.get(f'/demo_{role}')
                self.assertEqual(response.status_code, 200)
                html = response.get_data(as_text=True)
                self.assertIn('id="demo-workspace-role"', html)
                self.assertIn(f'value="/demo_{role}" selected', html)
                self.assertIn('<option value="/demo_resident"', html)
                self.assertIn('<option value="/demo_admin"', html)
                self.assertIn('<option value="/demo_guard"', html)
                self.assertIn('<option value="/demo_business"', html)
                self.assertIn('href="/">Back to Urvoic</a>', html)
                self.assertIn('/static/demo-workspace.js', html)
                self.assertIn("connect-src 'none'", response.headers["Content-Security-Policy"])
        with client.get('/static/demo-workspace.js') as response:
            self.assertEqual(response.status_code, 200)
            self.assertIn('Never fall through to native fetch', response.get_data(as_text=True))

    def test_society_picker_matches_registered_society_and_exposes_listbox(self):
        client = app.test_client()
        html = client.get('/').get_data(as_text=True)
        self.assertIn('id="signup-society-search"', html)
        self.assertIn('aria-controls="signup-society-results"', html)
        self.assertIn('role="listbox" aria-label="Matching societies" hidden', html)
        self.assertIn('/static/society-picker.css', html)
        data = client.get('/api/societies', query_string={'search': 'Alpha Soc'}).get_json()
        self.assertEqual([item['name'] for item in data['societies']], ['Alpha Society'])
        data = client.get('/api/societies', query_string={'search': 'No place & QA'}).get_json()
        self.assertEqual(data['societies'], [])

    def test_platform_pages_avoid_browser_native_dialogs(self):
        import re
        from pathlib import Path
        base = Path(__file__).resolve().parents[1]
        # Ignore calls on scoped application helpers such as window.urvoicDialog.confirm.
        native_dialog = re.compile(r"(?:(?<![.\w])|\b(?:window|globalThis)\.)(?:alert|confirm|prompt)\s*\(")
        paths = list((base / 'static').glob('*.js')) + list((base / 'templates').glob('*.html'))
        for path in paths:
            self.assertIsNone(native_dialog.search(path.read_text()), path.name)
        for role in ('admin', 'super_admin', 'resident', 'guard', 'business'):
            template = (base / 'templates' / (role + '_dashboard.html')).read_text()
            self.assertIn('/static/urvoic-dialog.js', template)
            self.assertIn('/static/urvoic-dialog.css', template)

    def test_society_registration_forms_location_and_optional_counts(self):
        client = app.test_client()
        page = client.get('/').get_data(as_text=True)
        self.assertIn('name="city_state_pincode"', page)
        payload = {
            'admin_email': ' browser-owner@test.com ', 'admin_name': 'Browser Owner',
            'admin_phone': '1234567890', 'admin_flat_number': 'a-101',
            'society_name': 'Browser Society', 'address': '1 Test Road',
            'city_state_pincode': '', 'password': 'password123',
        }
        rejected = client.post('/api/register-society', json=payload)
        self.assertEqual(rejected.status_code, 400)
        self.assertEqual(rejected.get_json()['field'], 'city_state_pincode')
        self.assertEqual(client.post('/api/register-society', json=['invalid']).status_code, 400)
        payload['city_state_pincode'] = ' Pune, Maharashtra 411001 '
        self.assertEqual(client.post('/api/register-society', json={**payload, 'total_flats': 'bad'}).status_code, 400)
        self.assertEqual(client.post('/api/register-society', json=payload).status_code, 200)
        self.assertEqual(client.get('/dashboard/admin').status_code, 200)
        with app.app_context():
            society = Society.query.filter_by(name='Browser Society').one()
            owner = User.query.filter_by(email='browser-owner@test.com').one()
            self.assertEqual(society.city_state_pincode, 'Pune, Maharashtra 411001')
            self.assertEqual((society.total_blocks, society.total_flats), (0, 0))
            self.assertEqual(owner.society_id, society.id)
            self.assertEqual(owner.flat_number, 'A-101')

    def test_guard_registration_resident_permission_and_checkout(self):
        resident = app.test_client()
        self.login_as(resident, 'res_a@test.com')
        self.assertEqual(resident.post('/api/visitor-log/pre-approve', json={'visitor_name': 'Guest'}).status_code, 400)
        guard = app.test_client()
        self.login_as(guard, 'guard_a@test.com')
        result = guard.post('/api/visitor-log', json={
            'visitor_name': 'Guest', 'visitor_phone': '1111111111', 'flat_number': 'a-102'
        })
        self.assertEqual(result.status_code, 200)
        visitor_id = result.get_json()['visitor_id']
        own_visits = resident.get('/api/visitor-log').get_json()['visitors']
        self.assertIn(visitor_id, {item['id'] for item in own_visits})
        self.assertEqual(guard.post(f'/api/guard/visitor-checkin/{visitor_id}').status_code, 409)
        self.assertEqual(resident.post(f'/api/visitor-log/{visitor_id}/permission', json={'action': 'allow'}).status_code, 200)
        self.assertEqual(guard.post(f'/api/guard/visitor-checkin/{visitor_id}').status_code, 200)
        self.assertEqual(guard.post(f'/api/guard/visitor-checkout/{visitor_id}').status_code, 410)


    def test_visitor_history_expires_after_24h_without_touching_pending_visits(self):
        now = datetime(2027, 1, 15, 14, 15)
        cutoff = now - timedelta(hours=24)
        with app.app_context():
            def visit(name, **values):
                base = dict(visitor_name=name, visitor_phone='0000000000', society_name='Alpha Society',
                            flat_number='A-102', resident_id=self.ids['res_a'], guard_id=self.ids['guard_a'],
                            created_at=cutoff - timedelta(hours=1), status='permission_requested', permission_status='pending')
                row = VisitorLog(**{**base, **values})
                db.session.add(row)
                db.session.flush()
                return row.id
            closed = visit('Expired check-in', status='inside', guard_check_in_time=cutoff, entry_time=cutoff,
                           permission_status='allowed')
            declined = visit('Expired denial', status='denied', permission_status='denied', decision_at=cutoff)
            still_recent = visit('Recent check-in', status='inside', guard_check_in_time=cutoff + timedelta(minutes=1),
                                 permission_status='allowed')
            recently_denied = visit('Recently decided', status='denied', permission_status='denied', decision_at=now)
            pending = visit('Awaiting permission')
            preapproved = visit('Future prescheduled visitor', is_pre_approved=True, status='pending',
                                permission_status='pre-approved', expected_date='2027-01-17', guard_id=None)
            for vid, kind in ((closed, 'visitor_arrival'), (declined, 'visitor_permission'), (closed, 'payment'),
                              (pending, 'visitor_permission')):
                db.session.add(Notification(user_id=self.ids['res_a'], title='Notice', message='Test',
                                            notification_type=kind, society_name='Alpha Society', related_id=vid))
            db.session.commit()
        resident, guard, admin = (app.test_client() for _ in range(3))
        for c, email in ((resident, 'res_a@test.com'), (guard, 'guard_a@test.com'), (admin, 'admin_a@test.com')):
            self.assertEqual(self.login_as(c, email).status_code, 200)
        with patch('app.visitor_history_cutoff', return_value=cutoff):
            for c in (resident, guard, admin):
                rows = c.get('/api/visitor-logs/history').get_json()['visitors']
                ids = {v['id'] for v in rows}
                self.assertTrue({still_recent, recently_denied, pending, preapproved}.issubset(ids))
                self.assertTrue({closed, declined}.isdisjoint(ids))
            recent_log = {v['id']: v for v in resident.get('/api/visitor-log').get_json()['visitors']}
            self.assertEqual(recent_log[recently_denied]['decision_at'], '2027-01-15T14:15:00+00:00')
            self.assertIsNone(recent_log[pending]['decision_at'])
            self.assertTrue({closed, declined}.isdisjoint(recent_log))
            self.assertEqual(guard.post(f'/api/guard/visitor-checkin/{closed}').status_code, 404)
            inside = {v['id'] for v in guard.get('/api/visitors/inside').get_json()['visitors_inside']}
            self.assertIn(still_recent, inside)
            self.assertNotIn(closed, inside)
            inbox = resident.get('/api/notifications').get_json()
            self.assertEqual({row['type'] for row in inbox['notifications']}, {'payment', 'visitor_permission'})
            self.assertEqual(inbox['unread_count'], 2)
            with app.app_context():
                self.assertIsNotNone(db.session.get(VisitorLog, closed))
                self.assertEqual(purge_expired_visitor_history(), 2)
                self.assertEqual(purge_expired_visitor_history(), 0)
                self.assertIsNone(db.session.get(VisitorLog, declined))
                visitor_notices = Notification.query.filter(
                    Notification.notification_type.in_(('visitor_permission', 'visitor_arrival'))
                ).all()
                self.assertEqual([n.related_id for n in visitor_notices], [pending])
                self.assertEqual(Notification.query.filter_by(notification_type='payment', related_id=closed).count(), 1)
                self.assertTrue(all(db.session.get(VisitorLog, ident) for ident in
                                    (still_recent, recently_denied, pending, preapproved)))

    def test_guard_routes_visitor_approval_only_to_the_selected_resident(self):
        with app.app_context():
            peer = User(email='flat-peer@test.com', full_name='Flat Peer', phone='1000000000',
                        user_type='resident', role='resident', is_approved=True,
                        society_name='Alpha Society', flat_number='A-102')
            peer.set_password('pass123')
            db.session.add(peer)
            db.session.get(User, self.ids['admin_a']).flat_number = 'A-102'
            db.session.get(User, self.ids['res_b']).flat_number = 'A-102'
            db.session.commit()
            peer_id = peer.id
        guard, resident, other, admin, foreign = (app.test_client() for _ in range(5))
        accounts = ((guard, 'guard_a'), (resident, 'res_a'), (other, 'flat-peer'),
                    (admin, 'admin_a'), (foreign, 'res_b'))
        for client, name in accounts:
            self.assertEqual(self.login_as(client, name + '@test.com').status_code, 200)
        gs, rs, osock, ads, fs = [socketio.test_client(app, flask_test_client=c) for c, _ in accounts]
        try:
            payload = dict(visitor_name='Sample visitor', visitor_phone='1111111111', flat_number=' a-102 ')
            self.assertEqual(guard.post('/api/visitor-log', json=payload).status_code, 409)
            for bad in ('res_b',):
                self.assertEqual(guard.post('/api/visitor-log', json={**payload, 'resident_id': self.ids[bad]}).status_code, 404)
            created = guard.post('/api/visitor-log', json={**payload, 'resident_id': self.ids['res_a']})
            self.assertEqual(created.status_code, 200)
            visit_id = created.get_json()['visitor_id']
            self.assertIn('new_visitor_pending', [e['name'] for e in rs.get_received()])
            for client, sock in ((other, osock), (admin, ads), (foreign, fs)):
                self.assertNotIn('new_visitor_pending', [e['name'] for e in sock.get_received()])
                self.assertFalse(any(n['type'] == 'visitor_permission' for n in client.get('/api/notifications').get_json()['notifications']))
                self.assertEqual(client.post(f'/api/visitor-log/{visit_id}/permission', json={'action': 'allow'}).status_code, 404)
            self.assertNotIn(visit_id, {v['id'] for v in other.get('/api/visitor-log').get_json()['visitors']})
            pending = admin.get('/api/visitors/pending').get_json()['visitors']
            self.assertTrue(next(v for v in pending if v['id'] == visit_id)['resident_approval_required'])
            for action in ('approve', 'reject'):
                self.assertEqual(admin.post('/api/visitors/' + action, json={'visitor_id': visit_id}).status_code, 403)
            self.assertEqual(guard.post(f'/api/visitor-log/{visit_id}/ask-permission').status_code, 200)
            notices = resident.get('/api/notifications').get_json()
            self.assertEqual(sum(n['type'] == 'visitor_permission' for n in notices['notifications']), 1)
            self.assertEqual(resident.post(f'/api/visitor-log/{visit_id}/permission', json={'action': 'deny'}).status_code, 200)
            self.assertIn('visitor_permission_update', [e['name'] for e in gs.get_received()])
            self.assertNotIn('visitor_permission_update', [e['name'] for e in osock.get_received()])
            self.assertEqual(resident.post(f'/api/visitor-log/{visit_id}/permission', json={'action': 'allow'}).status_code, 409)
            self.assertEqual(guard.post(f'/api/guard/visitor-checkin/{visit_id}').status_code, 409)
            visit2 = guard.post('/api/visitor-log', json={**payload, 'resident_id': peer_id}).get_json()['visitor_id']
            self.assertEqual(other.post(f'/api/visitor-log/{visit2}/permission', json={'action': 'allow'}).status_code, 200)
            self.assertEqual(guard.post(f'/api/guard/visitor-checkin/{visit2}').status_code, 200)
        finally:
            for sock in (gs, rs, osock, ads, fs):
                sock.disconnect()

    def test_guard_can_send_visitor_request_to_admin_as_flat_host(self):
        guard, admin, ordinary_resident = (app.test_client() for _ in range(3))
        for client, email in ((guard, 'guard_a'), (admin, 'admin_a'), (ordinary_resident, 'res_a')):
            self.assertEqual(self.login_as(client, email + '@test.com').status_code, 200)
        with app.app_context():
            db.session.get(User, self.ids['admin_a']).flat_number = ' 1234 '
            db.session.get(User, self.ids['res_a']).flat_number = '1234'
            db.session.commit()
        candidates = guard.get('/api/guard/residents').get_json()['residents']
        self.assertIn('admin', [r['role'] for r in candidates if r['id'] == self.ids['admin_a']])
        with patch('app.notify_visitor_host') as emit:
            result = guard.post('/api/visitor-log', json={'visitor_name':'QA synthetic visitor', 'visitor_phone':'0000000000',
                               'flat_number':' 1234 ', 'resident_id':self.ids['admin_a']})
            self.assertEqual(result.status_code, 200)
            self.assertEqual(emit.call_args.args[0].resident_id, self.ids['admin_a'])
        visit_id = result.get_json()['visitor_id']
        self.assertTrue(any(x['type'] == 'visitor_permission' for x in admin.get('/api/notifications').get_json()['notifications']))
        self.assertFalse(any(x['type'] == 'visitor_permission' for x in ordinary_resident.get('/api/notifications').get_json()['notifications']))
        pending = admin.get('/api/visitors/pending').get_json()['pending_visitors']
        self.assertTrue(next(x for x in pending if x['id'] == visit_id)['can_decide_as_host'])
        path = f'/api/visitor-log/{visit_id}/permission'
        self.assertEqual(ordinary_resident.post(path, json={'action':'deny'}).status_code, 404)
        self.assertEqual(admin.post('/api/visitors/approve', json={'visitor_id':visit_id}).status_code, 403)
        self.assertEqual(admin.post(path, json={'action':'allow'}).status_code,200)
        self.assertEqual(guard.post('/api/visitors/mark-entry', json={'visitor_id':visit_id}).status_code, 200)

    def test_offline_payment_proof_is_private_and_requires_admin_review(self):
        admin, resident, other, guard = (app.test_client() for _ in range(4))
        for client, email in ((admin, 'admin_a'), (resident, 'res_a'), (other, 'res_b'), (guard, 'guard_a')):
            self.assertEqual(self.login_as(client, email + '@test.com').status_code, 200)
        created = admin.post('/api/admin/create-bill', json={
            'title': 'Manual dues', 'amount': 400, 'due_date': '2027-01-01', 'recipient_id': self.ids['res_a']
        })
        self.assertEqual(created.status_code, 200)
        with app.app_context():
            payment_id = Payment.query.filter_by(description='Manual dues').one().id
        path = f'/api/payments/{payment_id}'
        image = BytesIO()
        Image.new('RGB', (14, 8), 'white').save(image, 'PNG')
        photo = 'data:image/png;base64,' + base64.b64encode(image.getvalue()).decode()
        payload = {'note': 'Paid using the bill QR; reference 123', 'photo': photo}
        self.assertEqual(other.post(path + '/proof', json=payload).status_code, 404)
        self.assertEqual(admin.post(path + '/proof', json=payload).status_code, 403)
        self.assertEqual(resident.post(path + '/proof', json={'note': 'no photo'}).status_code, 400)
        self.assertEqual(resident.post(path + '/proof', json={**payload, 'note': 'x' * 501}).status_code, 400)
        self.assertEqual(resident.post(path + '/proof', json=payload).status_code, 201)
        self.assertEqual(resident.post(path + '/proof', json=payload).status_code, 409)
        self.assertEqual(resident.post(path + '/pay').status_code, 409)
        self.assertEqual(admin.post('/api/payments/mark-paid', json={'payment_id': payment_id}).status_code, 409)
        for client in (admin, resident):
            entry = next(p for p in client.get('/api/payments').get_json()['payments'] if p['id'] == payment_id)
            self.assertEqual(entry['status'], 'pending')
            self.assertEqual(entry['proof']['status'], 'submitted')
            self.assertEqual(entry['proof']['note'], payload['note'])
            self.assertFalse(entry['can_submit_proof'])
            response = client.get(entry['proof']['photo_url'])
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.mimetype, 'image/jpeg')
            self.assertTrue(response.cache_control.no_store)
        for client in (other, guard):
            self.assertEqual(client.get(path + '/proof/photo').status_code, 404)
        self.assertEqual(other.post(path + '/proof/review', json={'action': 'approve'}).status_code, 403)
        self.assertEqual(resident.post(path + '/proof/review', json={'action': 'approve'}).status_code, 403)
        with app.app_context():
            self.assertEqual(db.session.get(PaymentProof, payment_id).status, 'submitted')
            foreign_admin = db.session.get(User, self.ids['res_b'])
            foreign_admin.role = 'admin'
            db.session.commit()
        self.assertEqual(other.get(path + '/proof/photo').status_code, 404)
        self.assertEqual(other.post(path + '/proof/review', json={'action': 'approve'}).status_code, 404)
        self.assertEqual(admin.post('/api/admin/promote-resident', json={'user_id': self.ids['res_a']}).status_code, 200)
        self.assertEqual(resident.post(path + '/proof/review', json={'action': 'approve'}).status_code, 403)
        self.assertEqual(admin.post('/api/admin/demote-admin', json={'user_id': self.ids['res_a']}).status_code, 200)
        self.assertTrue(any(n['type']=='payment_proof_received' for n in admin.get('/api/notifications').get_json()['notifications']))
        self.assertEqual(admin.post(path + '/proof/review', json={'action': 'reject', 'note': 'Send the transaction reference'}).status_code, 200)
        rejected = next(p for p in resident.get('/api/payments').get_json()['payments'] if p['id'] == payment_id)
        self.assertEqual(rejected['status'], 'pending')
        self.assertEqual(rejected['proof']['review_note'], 'Send the transaction reference')
        self.assertTrue(rejected['can_submit_proof'])
        self.assertEqual(resident.post(path + '/proof', json=payload).status_code, 201)
        self.assertEqual(admin.post(path + '/proof/review', json={'action': 'approve'}).status_code, 200)
        self.assertEqual(admin.post(path + '/proof/review', json={'action': 'approve'}).status_code, 409)
        self.assertTrue(any(n['type']=='payment_proof_reviewed' for n in resident.get('/api/notifications').get_json()['notifications']))
        with app.app_context():
            payment = db.session.get(Payment, payment_id)
            proof = db.session.get(PaymentProof, payment_id)
            self.assertEqual((payment.status, payment.payment_method, proof.status), ('paid', 'offline_proof', 'approved'))
            self.assertEqual(proof.reviewer_id, self.ids['admin_a'])
            gateway_bill = Payment(payer_id=self.ids['res_a'], payee_id=self.ids['admin_a'], amount=20,
                                   payment_type='society_bill', society_name='Alpha Society', status='pending')
            db.session.add(gateway_bill)
            db.session.flush()
            gateway_id = gateway_bill.id
            db.session.add(PaymentCheckout(payment_id=gateway_id, order_id='test_order', amount_paise=2000))
            db.session.commit()
        self.assertEqual(resident.post(f'/api/payments/{gateway_id}/proof', json=payload).status_code, 409)

    def test_society_bill_recipients_and_gateway_confirmation(self):
        admin = app.test_client()
        self.login_as(admin, 'admin_a@test.com')
        response = admin.post('/api/admin/create-bill', json={
            'title': 'Maintenance', 'amount': '450.50', 'due_date': '2027-01-01',
        })
        self.assertEqual(response.status_code, 200)
        with app.app_context():
            bills = Payment.query.filter_by(payment_type='society_bill').all()
            self.assertEqual({bill.payer_id for bill in bills}, {self.ids['res_a']})
            payment_id = next(bill.id for bill in bills if bill.payer_id == self.ids['res_a'])
        resident = app.test_client()
        self.login_as(resident, 'res_a@test.com')
        self.assertEqual(resident.post(f'/api/payments/{payment_id}/pay').status_code, 409)
        with patch.dict(os.environ, {'RAZORPAY_KEY_ID': 'rzp_test_fixture', 'RAZORPAY_KEY_SECRET': 'fixture',
                                    'RAZORPAY_SOCIETIES': 'Alpha Society'}):
            with patch('app.razorpay_request', return_value={'id': 'order_fixture'}) as gateway:
                order = resident.post(f'/api/payments/{payment_id}/pay')
                self.assertEqual(order.status_code, 200)
                self.assertEqual(order.get_json()['amount'], 45050)
                resident.post(f'/api/payments/{payment_id}/pay')
                self.assertEqual(gateway.call_count, 1)
            with app.app_context():
                self.assertEqual(db.session.get(Payment, payment_id).status, 'pending')
            captured = {'id': 'pay_fixture', 'order_id': 'order_fixture', 'amount': 45050,
                        'currency': 'INR', 'status': 'captured', 'amount_refunded': 0}
            signature = hmac.new(b'fixture', b'order_fixture|pay_fixture', hashlib.sha256).hexdigest()
            with patch('app.razorpay_request', return_value=captured):
                verification = resident.post(f'/api/payments/{payment_id}/verify', json={
                    'razorpay_payment_id': 'pay_fixture', 'razorpay_signature': signature,
                })
                self.assertEqual(verification.status_code, 200)
        with app.app_context():
            self.assertEqual(db.session.get(Payment, payment_id).status, 'paid')

    def test_individual_bills_and_platform_bills_stay_with_the_recipient(self):
        with app.app_context():
            accounts = [
                User(email='other@test.com', full_name='Other resident', user_type='resident', role='resident',
                     society_name='Alpha Society', flat_number='A-103', phone='', is_approved=True),
                User(email='beta-admin@test.com', full_name='Beta Admin', user_type='resident', role='admin',
                     society_name='Beta Society', phone='', is_approved=True),
                User(email='operator@test.com', full_name='Operator', user_type='super_admin', role='super_admin',
                     phone='', is_approved=True),
            ]
            for account in accounts:
                account.set_password('pass123')
            db.session.add_all(accounts)
            db.session.commit()
            other_id, beta_admin_id, _ = [account.id for account in accounts]

        admin, beta_admin, resident, operator = [app.test_client() for _ in range(4)]
        for client, email in ((admin, 'admin_a@test.com'), (beta_admin, 'beta-admin@test.com'),
                              (resident, 'res_a@test.com'), (operator, 'admin')):
            self.login_as(client, email)
        data = {'title': 'Repair charge', 'amount': '789.50', 'due_date': '2027-01-15'}
        roster = admin.get('/api/admin/bill-recipients').get_json()['residents']
        self.assertEqual({item['id'] for item in roster}, {other_id, self.ids['res_a']})
        self.assertEqual(admin.post('/api/admin/create-bill', json={**data, 'recipient_id': self.ids['res_b']}).status_code, 404)
        output = BytesIO()
        Image.new('RGB', (24, 24)).save(output, format='PNG')
        photo = 'data:image/png;base64,' + base64.b64encode(output.getvalue()).decode()
        bill_payload = {**data, 'recipient_id': other_id, 'photo': photo}
        self.assertEqual(admin.post('/api/admin/create-bill', json=bill_payload).get_json()['bills_created'], 1)
        self.assertEqual(resident.get('/api/payments').get_json()['payments'], [])
        other = app.test_client()
        self.login_as(other, 'other@test.com')
        photo_url = other.get('/api/payments').get_json()['payments'][0]['photo_url']
        self.assertEqual(other.get(photo_url).status_code, 200)
        self.assertEqual(resident.get(photo_url).status_code, 404)

        self.assertEqual(admin.post('/api/platform-bills', json=data).status_code, 403)
        self.assertEqual(resident.get('/api/platform-bills').status_code, 403)
        directory = operator.get('/api/super-admin/overview').get_json()['society_admins']
        self.assertEqual({item['id'] for item in directory}, {self.ids['admin_a'], beta_admin_id})
        result = operator.post('/api/platform-bills', json={**data, 'recipient_id': self.ids['admin_a']})
        self.assertEqual(result.status_code, 201)
        payment_id = result.get_json()['payment_id']
        self.assertEqual([bill['id'] for bill in admin.get('/api/platform-bills').get_json()['bills']], [payment_id])
        self.assertEqual(beta_admin.get('/api/platform-bills').get_json()['bills'], [])
        self.assertNotIn(payment_id, [bill['id'] for bill in admin.get('/api/payments').get_json()['payments']])
        endpoint = f'/api/platform-bills/{payment_id}/record-payment'
        self.assertEqual(admin.post(endpoint, json={'method': 'upi'}).status_code, 403)
        self.assertEqual(operator.post(endpoint, json={'method': 'bank_transfer'}).status_code, 200)
        bill = admin.get('/api/platform-bills').get_json()['bills'][0]
        self.assertEqual((bill['status'], bill['method']), ('paid', 'bank_transfer'))

    def test_business_platform_billing_is_distinct_private_and_optionally_payable(self):
        from app import BillAttachment, Notification, PaymentCheckout, prepare_photo

        with app.app_context():
            operator = User(email='operator-billing@test.com', full_name='Billing operator',
                user_type='super_admin', role='super_admin', is_approved=True, phone='')
            peer = User(email='other-business-billing@test.com', full_name='Other business owner',
                business_name='Other Business', user_type='business', role='business', is_approved=True, phone='')
            suspended = User(email='inactive-business-billing@test.com', full_name='Suspended business',
                business_name='Suspended Business', user_type='business', role='business', is_approved=False, phone='')
            for account in (operator, peer, suspended):
                account.set_password('pass123')
            db.session.add_all([operator, peer, suspended])
            # Legacy fixtures can still have a society name; the business fee must never join that ledger.
            db.session.get(User, self.ids['biz']).society_name = 'Alpha Society'
            db.session.commit()
            suspended_id = suspended.id

        admin, business, peer_business, resident, superclient = [app.test_client() for _ in range(5)]
        for client, email in ((admin,'admin_a@test.com'), (business,'biz@test.com'),
                               (peer_business,'other-business-billing@test.com'),
                               (resident,'res_a@test.com'), (superclient,'admin')):
            self.assertEqual(self.login_as(client, email).status_code, 200)

        recipient_path = '/api/super-admin/business-bill-recipients'
        directory = superclient.get(recipient_path).get_json()['businesses']
        self.assertIn(self.ids['biz'], {item['id'] for item in directory})
        self.assertNotIn(suspended_id, {item['id'] for item in directory})
        self.assertEqual(business.get(recipient_path).status_code, 403)

        route = '/api/platform-bills'
        bill = {'title':'Business software fee','amount':'231.50','due_date':'2027-02-03',
                'recipient_type':'business','recipient_id':self.ids['biz']}
        self.assertEqual(business.post(route,json=bill).status_code,403)
        self.assertEqual(admin.post(route,json=bill).status_code,403)
        self.assertEqual(superclient.post(route,json={**bill,'recipient_type':'unknown'}).status_code,400)
        self.assertEqual(superclient.post(route,json={**bill,'recipient_id':self.ids['admin_a']}).status_code,404)
        self.assertEqual(superclient.post(route,json={**bill,'recipient_id':suspended_id}).status_code,404)
        self.assertEqual(superclient.post(route,json={**bill,'amount':True}).status_code,400)
        self.assertEqual(superclient.post(route,json={**bill,'amount':'10.003'}).status_code,400)
        society_bill = superclient.post(route,json={**bill,'title':'Society software fee','recipient_type':'society_admin','recipient_id':self.ids['admin_a']})
        self.assertEqual(society_bill.status_code,201)
        society_id=society_bill.get_json()['payment_id']
        issued = superclient.post(route,json=bill)
        self.assertEqual(issued.status_code,201)
        payment_id=issued.get_json()['payment_id']
        business_rows=business.get(route).get_json()['bills']
        self.assertEqual([(row['id'],row['recipient_type'],row['online_available']) for row in business_rows],[(payment_id,'business',False)])
        self.assertEqual(peer_business.get(route).get_json()['bills'],[])
        self.assertEqual([row['id'] for row in admin.get(route).get_json()['bills']],[society_id])
        self.assertEqual(resident.get(route).status_code,403)
        self.assertEqual({row['id'] for row in superclient.get(route).get_json()['bills']},{society_id,payment_id})

        with app.app_context():
            saved=db.session.get(Payment,payment_id)
            self.assertEqual((saved.payment_type,saved.society_name),('business_platform_fee',None))
            alert=Notification.query.filter_by(user_id=self.ids['biz'],related_id=payment_id).one()
            self.assertEqual(alert.notification_type,'business_platform_bill')
            encoded=BytesIO()
            Image.new('RGB',(24,24)).save(encoded,format='PNG')
            photo='data:image/png;base64,'+base64.b64encode(encoded.getvalue()).decode()
            attached=BillAttachment(photo=prepare_photo(photo))
            db.session.add(attached)
            db.session.flush()
            saved.attachment_id=attached.id
            db.session.commit()
        photo_path=f'/api/payments/{payment_id}/photo'
        self.assertEqual(business.get(photo_path).status_code,200)
        self.assertEqual(peer_business.get(photo_path).status_code,404)
        self.assertEqual(admin.get(photo_path).status_code,404)
        self.assertEqual(resident.get(photo_path).status_code,404)
        for path in ('/api/admin/payments/mark-paid','/api/admin/payments/send-reminder'):
            self.assertEqual(admin.post(path,json={'payment_id':payment_id}).status_code,404)
        self.assertEqual(business.get('/api/payments').status_code,403)

        endpoint=f'{route}/{payment_id}/record-payment'
        self.assertEqual(business.post(endpoint,json={'method':'cash'}).status_code,403)
        self.assertEqual(superclient.post(endpoint,json={'method':'razorpay'}).status_code,400)
        self.assertEqual(superclient.post(endpoint,json={'method':'upi'}).status_code,200)
        self.assertEqual(superclient.post(endpoint,json={'method':'cash'}).status_code,200)
        recorded=business.get(route).get_json()['bills'][0]
        self.assertEqual((recorded['status'],recorded['method']),('paid','upi'))
        self.assertEqual(admin.get('/api/admin/stats').get_json()['dues_collected'],0)

        gateway_payment_id=superclient.post(route,json={**bill,'title':'Gateway fixture'}).get_json()['payment_id']
        pay=f'/api/payments/{gateway_payment_id}/pay'
        verify=f'/api/payments/{gateway_payment_id}/verify'
        self.assertEqual(business.post(pay).status_code,409)
        with patch.dict(os.environ,{'RAZORPAY_KEY_ID':'fixture_key','RAZORPAY_KEY_SECRET':'fixture_secret','RAZORPAY_PLATFORM_ENABLED':'true'}):
            self.assertEqual(peer_business.post(pay).status_code,404)
            self.assertEqual(peer_business.post(verify,json={}).status_code,404)
            self.assertEqual(admin.post(pay).status_code,404)
            self.assertEqual(business.post(f'/api/payments/{society_id}/pay').status_code,404)
            ch=business.get(route).get_json()['bills'][0]
            self.assertTrue(ch['online_available'])
            with patch('app.razorpay_request',return_value={'id':'order_test_business'}) as mock_gateway:
                for _ in range(2):
                    self.assertEqual(business.post(pay).get_json()['amount'],23150)
                self.assertEqual(mock_gateway.call_count,1)
            self.assertEqual(superclient.post(f'{route}/{gateway_payment_id}/record-payment',json={'method':'cash'}).status_code,409)
            self.assertEqual(business.post(verify,json={'razorpay_payment_id':'pay_Fixture123','razorpay_signature':'invalid'}).status_code,400)
            signature=hmac.new(b'fixture_secret',b'order_test_business|pay_Fixture123',hashlib.sha256).hexdigest()
            with patch('app.razorpay_request',return_value={'id':'pay_Fixture123','order_id':'order_test_business',
                       'amount':23150,'currency':'INR','status':'captured','amount_refunded':0}):
                for _ in range(2):
                    self.assertEqual(business.post(verify,json={'razorpay_payment_id':'pay_Fixture123',
                        'razorpay_signature':signature}).status_code,200)
        with app.app_context():
            self.assertEqual(db.session.get(PaymentCheckout,gateway_payment_id).gateway_payment_id,'pay_Fixture123')
            self.assertEqual(db.session.get(Payment,gateway_payment_id).status,'paid')

    def test_profile_photo_can_be_changed_removed_and_chat_avatar_updates(self):
        resident = app.test_client()
        self.login_as(resident, 'res_a@test.com')
        self.assertEqual(resident.put('/api/profile', json={'field': 'bio', 'value': 'Fixture bio'}).status_code, 200)
        self.assertEqual(resident.get('/api/current-user').get_json()['user']['bio'], 'Fixture bio')
        output = BytesIO()
        Image.new('RGB', (24, 24)).save(output, format='PNG')
        photo = 'data:image/png;base64,' + base64.b64encode(output.getvalue()).decode()
        self.assertEqual(resident.post('/api/profile/photo', json={'photo': photo}).status_code, 200)
        group = self.ids['group_a']
        self.assertEqual(resident.post(f'/api/chat-groups/{group}/send', json={'message': 'Hello!'}).status_code, 200)
        item = resident.get(f'/api/chat-groups/{group}/messages').get_json()['messages'][-1]
        self.assertTrue(item['created_at'].endswith('+00:00'))
        self.assertEqual(resident.get(item['avatar_url']).mimetype, 'image/jpeg')
        self.assertEqual(resident.delete('/api/profile/photo').status_code, 200)
        self.assertIsNone(resident.get('/api/current-user').get_json()['user']['profile_photo'])
        self.assertEqual(resident.get(item['avatar_url']).status_code, 404)


    def test_r2_profile_photo_uses_shared_bucket_without_exposing_object_key(self):
        resident = app.test_client()
        self.login_as(resident, 'res_a@test.com')
        image = BytesIO()
        Image.new('RGB', (24, 24)).save(image, format='PNG')
        photo = 'data:image/png;base64,' + base64.b64encode(image.getvalue()).decode()
        bucket = 'findyourole-staging-resumes'
        from media_storage import _encryption_headers
        with patch.dict(os.environ, {'SECRET_KEY': 'test-server-secret'}, clear=True):
            derived = _encryption_headers()
            self.assertEqual(derived['SSECustomerAlgorithm'], 'AES256')
            self.assertEqual(derived['SSECustomerKey'],
                             hmac.digest(b'test-server-secret', b'urvoic-r2-sse-c-v1', 'sha256'))
        storage = Mock()
        key_bytes = bytes(range(32))
        encryption_env = {'R2_MEDIA_ENCRYPTION_KEY': base64.b64encode(key_bytes).decode()}
        with patch('media_storage._bucket', return_value=(storage, bucket)), patch.dict(os.environ, encryption_env):
            with patch.dict(os.environ, {'R2_MEDIA_ENCRYPTION_KEY': ''}):
                self.assertEqual(resident.post('/api/profile/photo', json={'photo': photo}).status_code, 503)
                storage.put_object.assert_not_called()
            uploaded = resident.post('/api/profile/photo', json={'photo': photo})
            self.assertEqual(uploaded.status_code, 200)
            self.assertEqual(uploaded.json['photo_url'], '/api/profile/photo')
            stored_object = storage.put_object.call_args.kwargs
            key = stored_object['Key']
            self.assertEqual(stored_object['Bucket'], bucket)
            self.assertEqual(stored_object['SSECustomerAlgorithm'], 'AES256')
            self.assertEqual(stored_object['SSECustomerKey'], key_bytes)
            self.assertRegex(key, r'^urvoic/media/[a-f0-9]{32}[.]jpg$')
            storage.get_object.return_value = {'Body': BytesIO(stored_object['Body'])}

            self.assertNotEqual(app.test_client().get('/api/profile/photo').status_code, 200)
            storage.get_object.assert_not_called()
            photo_response = resident.get('/api/profile/photo')
            self.assertEqual(photo_response.data, stored_object['Body'])
            storage.get_object.assert_called_once_with(
                Bucket=bucket, Key=key, SSECustomerAlgorithm='AES256', SSECustomerKey=key_bytes,
            )
            self.assertIn('no-store', photo_response.headers['Cache-Control'])
            self.assertEqual(resident.get('/api/current-user').json['user']['profile_photo'],
                             '/api/profile/photo')

            storage.put_object.side_effect = EndpointConnectionError(endpoint_url='https://r2.example.test')
            self.assertEqual(resident.post('/api/profile/photo', json={'photo': photo}).status_code, 503)
            with app.app_context():
                self.assertEqual(db.session.get(User, self.ids['res_a']).profile_photo, f'r2:{key}')
            self.assertEqual(resident.delete('/api/profile/photo').status_code, 200)
            storage.delete_object.assert_called_once_with(Bucket=bucket, Key=key)
            self.assertEqual(resident.get('/api/profile/photo').status_code, 404)

    def test_super_admin_feedback_uses_latest_platform_rating_per_account(self):
        with app.app_context():
            operator = User(email='ratings-operator@test.com', full_name='Ratings Operator', phone='',
                            user_type='super_admin', role='super_admin', is_approved=True)
            operator.set_password('pass123')
            db.session.add(operator)
            db.session.commit()
            db.session.add(ActivityLog(action='Rated App', description='Invalid score: 8/5',
                                       user_id=self.ids['res_b'], user_name='Ignore bad score'))
            db.session.add(ActivityLog(action='Service review', description='Another user rated Urvoic 5/5 stars',
                                       user_id=self.ids['res_b'], user_name='Ignore unrelated event'))
            db.session.commit()
        operator, resident, guard, admin = (app.test_client() for _ in range(4))
        for client, email in ((operator, 'admin'), (resident, 'res_a@test.com'),
                              (guard, 'guard_a@test.com'), (admin, 'admin_a@test.com')):
            self.assertEqual(self.login_as(client, email).status_code, 200)
        route = '/api/super-admin/urvoic-feedback'
        self.assertEqual(app.test_client().get(route).status_code, 401)
        for client in (resident, guard, admin):
            self.assertEqual(client.get(route).status_code, 403)
        empty = operator.get(route).get_json()
        self.assertEqual((empty['total'], empty['average'], empty['recent']), (0, None, []))
        with app.app_context():
            for rating in (2, 5):
                db.session.add(ActivityLog(action='Rated App', description=f'Resident A rated Urvoic {rating}/5 stars',
                                           user_id=self.ids['res_a'], user_name='Resident A', society_name='Alpha Society'))
            db.session.commit()
        self.assertEqual(resident.get('/api/rating').get_json()['rating'], 5)
        self.assertEqual(resident.post('/api/rating', json={'rating': 1}).status_code, 409)
        self.assertEqual(guard.post('/api/rating', json={'rating': 3}).status_code, 200)
        reply = operator.get(route)
        self.assertEqual(reply.status_code, 200)
        self.assertTrue(reply.cache_control.no_store)
        result = reply.get_json()
        self.assertEqual((result['total'], result['average']), (2, 4.0))
        self.assertEqual([row['rating'] for row in result['recent']], [3, 5])
        self.assertEqual(result['recent'][1]['society'], 'Alpha Society')
        self.assertEqual(result['recent'][1]['name'], 'Resident A')
        self.assertNotIn('email', result['recent'][0])

    def test_one_time_urvoic_rating_is_shared_across_sessions_and_role_changes(self):
        accounts = ('res_a@test.com', 'guard_a@test.com', 'admin_a@test.com', 'biz@test.com')
        for email in accounts:
            first, second = app.test_client(), app.test_client()
            for client in (first, second):
                self.assertEqual(self.login_as(client, email).status_code, 200)
            initial = first.get('/api/rating')
            self.assertIsNone(initial.get_json()['rating'])
            self.assertTrue(initial.cache_control.no_store)
            self.assertEqual(first.post('/api/rating', json={'rating': True}).status_code, 400)
            self.assertEqual(first.post('/api/rating', json={'rating': 4}).get_json()['rating'], 4)
            repeat = second.post('/api/rating', json={'rating': 5})
            self.assertEqual(repeat.status_code, 409)
            self.assertEqual(repeat.get_json()['rating'], 4)
        operator, first = app.test_client(), app.test_client()
        self.login_as(operator, 'admin_a@test.com')
        self.login_as(first, 'res_a@test.com')
        self.assertEqual(operator.post('/api/admin/promote-resident', json={'user_id': self.ids['res_a']}).status_code, 200)
        self.assertEqual(first.get('/api/rating').get_json()['rating'], 4)
        self.assertEqual(first.post('/api/rating', json={'rating': 1}).status_code, 409)
        with app.app_context():
            self.assertEqual(ActivityLog.query.filter_by(action='Urvoic Rating').count(), 4)
            db.session.add(ActivityLog(action='Urvoic Rating', description='Duplicate', user_id=self.ids['res_a']))
            with self.assertRaises(IntegrityError):
                db.session.commit()
            db.session.rollback()

    def test_super_admin_can_reassign_revoked_business_from_memberships(self):
        with app.app_context():
            operator = User(email='platform@example.test', full_name='Platform QA', phone='',
                            user_type='super_admin', role='super_admin', is_approved=True)
            operator.set_password('local-operator-password')
            db.session.add(operator)
            db.session.commit()
            alpha_id = Society.query.filter_by(name='Alpha Society').one().id
            beta_id = Society.query.filter_by(name='Beta Society').one().id
            legacy = BusinessSociety.query.filter_by(business_id=self.ids['biz'], society_name='Alpha Society').one()
            db.session.delete(legacy)  # Replicate a revocation from the old build: no history and no pending request.
            db.session.commit()

        platform, business, ordinary_admin = [app.test_client() for _ in range(3)]
        self.assertEqual(self.login_as(platform, 'admin', 'local-operator-password').status_code, 200)
        self.assertEqual(self.login_as(business, 'biz@test.com').status_code, 200)
        self.assertEqual(self.login_as(ordinary_admin, 'admin_a@test.com').status_code, 200)
        path = '/api/super-admin/business-memberships'
        provider = self.ids['biz']
        payload = {'business_id': provider, 'society_id': alpha_id}
        self.assertEqual(ordinary_admin.post(path, json=payload).status_code, 403)
        self.assertEqual(business.post(path, json=payload).status_code, 403)
        self.assertEqual(platform.post(path, json={**payload, 'business_id': self.ids['res_a']}).status_code, 404)
        self.assertEqual(platform.post(path, json={**payload, 'society_id': 999999}).status_code, 404)
        self.assertEqual(platform.post(path, json={**payload, 'society_id': True}).status_code, 400)

        overview = platform.get('/api/super-admin/overview').get_json()
        self.assertFalse(overview['requests'])
        self.assertFalse(overview['membership_history'])
        self.assertIn(provider, {item['id'] for item in overview['active_businesses']})
        first = platform.post(path, json=payload)
        self.assertEqual(first.status_code, 201)
        membership_id = first.get_json()['membership_id']
        repeat = platform.post(path, json=payload)
        self.assertEqual((repeat.status_code, repeat.get_json()['membership_id']), (200, membership_id))
        self.assertEqual(platform.post(path, json={**payload, 'society_id': beta_id}).status_code, 201)
        self.assertEqual(platform.delete(f'{path}/{membership_id}').status_code, 200)
        self.assertEqual(platform.delete(f'{path}/{membership_id}').status_code, 404)
        self.assertEqual([item['society_name'] for item in business.get('/api/business/societies').get_json()['societies']],
                         ['Beta Society'])
        overview = platform.get('/api/super-admin/overview').get_json()
        revoked = next(item for item in overview['membership_history'] if item['event'] == 'revoked')
        self.assertEqual((revoked['business_id'], revoked['society_id'], revoked['can_restore']),
                         (provider, alpha_id, True))

        self.assertEqual(platform.put(f'/api/super-admin/accounts/{provider}', json={'active': False}).status_code, 200)
        self.assertEqual(platform.post(path, json=payload).status_code, 409)
        hidden = platform.get('/api/super-admin/overview').get_json()
        self.assertNotIn(provider, {item['id'] for item in hidden['active_businesses']})
        self.assertFalse(next(item for item in hidden['membership_history'] if item['id'] == revoked['id'])['can_restore'])
        self.assertEqual(platform.put(f'/api/super-admin/accounts/{provider}', json={'active': True}).status_code, 200)

        self.assertEqual(platform.post(path, json=payload).status_code, 201)
        overview = platform.get('/api/super-admin/overview').get_json()
        self.assertEqual({item['society'] for item in overview['memberships'] if item['business_id'] == provider},
                         {'Alpha Society', 'Beta Society'})
        events = [item['event'] for item in overview['membership_history'] if item['society_id'] == alpha_id]
        self.assertEqual(events, ['restored', 'revoked', 'assigned'])
        self.assertFalse(any(item['can_restore'] for item in overview['membership_history']))

    def test_business_membership_is_managed_by_super_admin(self):
        business = app.test_client()
        self.assertEqual(business.post('/api/signup', json={
            'email': 'provider@test.com', 'password': 'password123', 'full_name': 'Provider',
            'phone': '1234567890', 'user_type': 'business', 'societies': ['Alpha Society'],
        }).status_code, 200)
        self.assertEqual(business.get('/api/business/societies').get_json()['societies'], [])
        admin = app.test_client()
        self.login_as(admin, 'admin_a@test.com')
        self.assertEqual(admin.get('/api/admin/approval-requests').get_json()['requests'], [])
        self.assertEqual(admin.get('/api/super-admin/overview').status_code, 403)
        runner = app.test_cli_runner()
        args = ['create-super-admin', 'super@test.com']
        password = 'test-platform-password-only'
        weak = runner.invoke(args=args, input='too-short\ntoo-short\n')
        self.assertNotEqual(weak.exit_code, 0)
        result = runner.invoke(args=args, input=f'{password}\n{password}\n')
        self.assertEqual(result.exit_code, 0, result.output)
        duplicate = runner.invoke(args=['create-super-admin', 'another@test.com'])
        self.assertIn('already exists', duplicate.output)
        platform = app.test_client()
        self.assertEqual(platform.post('/api/login', json={
            'email': 'super@test.com', 'password': password,
        }).status_code, 401)
        login = platform.post('/api/login', json={'email': 'admin', 'password': password})
        self.assertEqual(login.status_code, 200)
        self.assertEqual(login.get_json()['redirect_url'], '/dashboard/super-admin')
        self.assertEqual(platform.get('/dashboard/super-admin').status_code, 200)
        pending = platform.get('/api/super-admin/overview').get_json()['requests']
        request_id = pending[0]['id']
        self.assertEqual(admin.post('/api/admin/approve-join-request', json={'request_id': request_id}).status_code, 404)
        self.assertEqual(pending[0]['society'], '')
        with app.app_context():
            society_id = Society.query.filter_by(name='Alpha Society').one().id
        self.assertEqual(platform.post(f'/api/super-admin/business-requests/{request_id}',
                                      json={'action': 'approve', 'society_ids': [society_id]}).status_code, 200)
        self.assertEqual(len(business.get('/api/business/societies').get_json()['societies']), 1)

        with app.app_context():
            db.session.add(User(email='second@test.com', full_name='Second', phone='',
                                user_type='super_admin', role='super_admin', password_hash='unused'))
            with self.assertRaises(IntegrityError):
                db.session.flush()
            db.session.rollback()

        new_password = 'rotated-platform-test-password'
        rotated = runner.invoke(args=[*args, '--reset-password'], input=f'{new_password}\n{new_password}\n')
        self.assertEqual(rotated.exit_code, 0, rotated.output)
        fresh = app.test_client()
        self.assertEqual(fresh.post('/api/login', json={'email': 'admin', 'password': password}).status_code, 401)
        self.assertEqual(fresh.post('/api/login', json={'email': 'admin', 'password': new_password}).status_code, 200)

    def test_admin_recent_activity_only_shows_own_events(self):
        with app.app_context():
            db.session.add_all([
                ActivityLog(action='Admin item', user_id=self.ids['admin_a'], society_name='Alpha Society'),
                ActivityLog(action='Resident item', user_id=self.ids['res_a'], society_name='Alpha Society'),
            ])
            db.session.commit()
        client = app.test_client()
        self.login_as(client, 'admin_a@test.com')
        for url in ('/api/activity-logs', '/api/admin/activity-log'):
            events = client.get(url).get_json()['activities']
            self.assertEqual([event['action'] for event in events], ['Admin item'])
            self.assertTrue(events[0]['created_at'].endswith('+00:00'))


    def test_announcements_stay_visible_with_individual_read_receipts(self):
        admin = app.test_client()
        self.login_as(admin, 'admin_a@test.com')
        notice = admin.post('/api/announcements', json={'title': 'Water supply', 'content': 'Starts at 9 am'})
        self.assertEqual(notice.status_code, 200)
        notice_id = notice.get_json()['announcement_id']
        resident = app.test_client()
        self.login_as(resident, 'res_a@test.com')
        guard = app.test_client()
        self.login_as(guard, 'guard_a@test.com')
        for recipient in (resident, guard):
            self.assertEqual(recipient.get('/api/announcements/unread').get_json()['unread_count'], 1)
            self.assertTrue(recipient.get('/api/announcements').get_json()['announcements'][0]['unread'])
        route = f'/api/announcements/{notice_id}/seen'
        for _ in range(2):
            self.assertEqual(resident.post(route).get_json()['unread_count'], 0)
        after = resident.get('/api/announcements').get_json()['announcements']
        self.assertEqual(after[0]['title'], 'Water supply')
        self.assertFalse(after[0]['unread'])
        self.assertEqual(guard.get('/api/announcements/unread').get_json()['unread_count'], 1)
        other = app.test_client()
        self.login_as(other, 'res_b@test.com')
        self.assertEqual(other.post(route).status_code, 404)
        self.assertEqual(guard.post(route).get_json()['unread_count'], 0)


    def test_resident_preapproval_appears_for_local_guard(self):
        from app import society_today
        resident = app.test_client()
        self.login_as(resident, 'res_a@test.com')
        response = resident.post('/api/visitor-log/pre-approve', json={
            'visitor_name': 'Courier', 'purpose': 'Delivery', 'expected_date': society_today(),
            'expected_time': '13:30',
        })
        self.assertEqual(response.status_code, 200)
        guard = app.test_client()
        self.login_as(guard, 'guard_a@test.com')
        dashboard = guard.get('/dashboard/guard').get_data(as_text=True)
        self.assertNotIn('showMaintVisitorsPage', dashboard)
        visitors = guard.get('/api/visitors/expected').get_json()['visitors']
        visitor = next(item for item in visitors if item['id'] == response.get_json()['visitor_id'])
        self.assertTrue(visitor['is_pre_approved'])
        self.assertEqual(visitor['expected_time'], '13:30')
        self.assertEqual(guard.post('/api/visitors/mark-entry', json={'visitor_id': visitor['id']}).status_code, 200)

    def test_admin_preapproval_uses_registered_flat_and_notifies_admin_on_arrival(self):
        from app import society_today
        admin = app.test_client()
        self.login_as(admin, 'admin_a@test.com')
        data = {
            'visitor_name': 'Admin visitor', 'purpose': 'Meeting', 'expected_date': society_today(),
            'expected_time': '13:30', 'flat_number': 'B-102', 'society_name': 'Beta Society',
            'resident_id': self.ids['res_b'],
        }
        route = '/api/visitor-log/pre-approve'
        response = admin.post(route, json=data)
        self.assertEqual(response.status_code, 200)
        visitor_id = response.get_json()['visitor_id']
        with app.app_context():
            visit = db.session.get(VisitorLog, visitor_id)
            self.assertEqual((visit.flat_number, visit.society_name, visit.resident_id),
                             ('A-101', 'Alpha Society', self.ids['admin_a']))
        guard = app.test_client()
        self.login_as(guard, 'guard_a@test.com')
        guard_queue = guard.get('/api/visitors/expected').get_json()['visitors']
        self.assertTrue(any(v['id'] == visitor_id and v['flat_number'] == 'A-101' and
                            v['is_pre_approved'] for v in guard_queue))
        self.assertEqual(guard.post(route, json=data).status_code, 403)
        self.assertEqual(guard.post('/api/visitors/mark-entry', json={'visitor_id': visitor_id}).status_code, 200)
        with app.app_context():
            notices = Notification.query.filter_by(notification_type='visitor_arrival', related_id=visitor_id).all()
            self.assertEqual([notice.user_id for notice in notices], [self.ids['admin_a']])
            db.session.get(User, self.ids['admin_a']).flat_number = '  '
            db.session.commit()
        self.assertEqual(admin.post(route, json=data).status_code, 403)

    def test_gate_changes_notify_each_local_member_once(self):
        guard = app.test_client()
        self.login_as(guard, 'guard_a@test.com')
        gate = guard.get('/api/gates').get_json()['gates'][0]
        state = 'open' if gate['status'] == 'closed' else 'closed'
        for _ in range(2):
            self.assertEqual(guard.post(f"/api/gates/{gate['id']}/status", json={'status': state}).status_code, 200)
        for email, count in (('res_a@test.com', 1), ('guard_a@test.com', 1), ('admin_a@test.com', 1), ('res_b@test.com', 0)):
            client = app.test_client()
            self.login_as(client, email)
            notices = client.get('/api/notifications').get_json()['notifications']
            self.assertEqual(sum(item['type'] == 'gate_status' for item in notices), count)

    def test_public_information_routes_and_footer(self):
        client = app.test_client()
        pages = {
            '/about': 'About us', '/contact': 'Contact', '/help': 'Help Centre',
            '/privacy': 'Privacy Policy', '/terms': 'Terms &amp; Conditions',
            '/guidelines': 'Community Guidelines',
        }
        for path, title in pages.items():
            with self.subTest(path=path):
                response = client.get(path)
                self.assertEqual(response.status_code, 200)
                html = response.get_data(as_text=True)
                self.assertIn(f'<h1>{title}</h1>', html)
                self.assertIn(f'href="{path}" aria-current="page"', html)
                self.assertNotIn('Founder &amp; CEO', html)
        for start_page in ('/', '/demo_admin', '/demo_resident', '/demo_guard', '/demo_business'):
            html = client.get(start_page).get_data(as_text=True)
            for path in pages:
                self.assertIn(f'href="{path}"', html)
        with patch.dict(os.environ, {'PASSWORD_RECOVERY_UI_ENABLED': 'false'}):
            self.assertNotIn('Select Forgot password?', client.get('/help').get_data(as_text=True))
        self.assertEqual(client.get('/not-an-information-page').status_code, 404)

    def test_demo_exit_is_a_home_link_and_real_workspaces_keep_logout(self):
        client = app.test_client()
        for role in ('resident', 'admin', 'guard', 'business'):
            with self.subTest(role=role):
                demo = client.get(f'/demo_{role}').get_data(as_text=True)
                self.assertIn('href="/" class="btn-sidebar btn-demo-exit"', demo)
                self.assertIn('>Exit demo<', demo)
                self.assertNotIn('class="btn-sidebar btn-logout"', demo)
        for role, email in (('resident', 'res_a@test.com'), ('admin', 'admin_a@test.com'),
                            ('guard', 'guard_a@test.com'), ('business', 'biz@test.com')):
            with self.subTest(role=role):
                signed_in = app.test_client()
                self.login_as(signed_in, email)
                response = signed_in.get(f'/dashboard/{role}')
                self.assertEqual(response.status_code, 200)
                dashboard = response.get_data(as_text=True)
                self.assertNotIn('btn-demo-exit', dashboard)
                self.assertIn('class="btn-sidebar btn-logout"', dashboard)


if __name__ == "__main__":
    unittest.main()
