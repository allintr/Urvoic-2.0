import os
import sys
import tempfile
import unittest

# Force isolated temp SQLite database before importing app
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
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
    ChatGroup,
    ChatMessage,
    Payment,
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

    def test_previously_dead_routes_are_registered(self):
        client = app.test_client()
        for path in ["/demo_resident", "/demo_admin", "/demo_guard", "/demo_business"]:
            resp = client.get(path)
            self.assertEqual(resp.status_code, 200, f"{path} failed")

    def test_forgot_password_never_leaks_debug_token(self):
        client = app.test_client()
        resp = client.post("/api/forgot-password", json={"email": "admin_a@test.com"})
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertNotIn("debug_token", data)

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

        # Admin A cannot fetch QR code of Beta Society visitor
        resp_qr = client.get(f"/api/visitor-log/{self.ids['visitor_b']}/qr-code-base64")
        self.assertEqual(resp_qr.status_code, 404)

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
        self.assertEqual(r2.status_code, 200)

    def test_pre_approve_without_phone_and_reviews_and_send_bill(self):
        client_res = app.test_client()
        self.login_as(client_res, "res_a@test.com")

        # Pre-approve without visitor_phone
        r_pre = client_res.post(
            "/api/visitor-log/pre-approve",
            json={"visitor_name": "Courier", "purpose": "delivery"},
        )
        self.assertEqual(r_pre.status_code, 200)

        # Review BusinessSociety-linked business
        r_rev = client_res.post(
            "/api/reviews",
            json={"business_id": self.ids["biz"], "rating": 5, "review_text": "Great work"},
        )
        self.assertEqual(r_rev.status_code, 200)

        client_biz = app.test_client()
        self.login_as(client_biz, "biz@test.com")
        r_get_rev = client_biz.get("/api/reviews")
        self.assertEqual(r_get_rev.status_code, 200)
        reviews = r_get_rev.get_json()["reviews"]
        self.assertEqual(len(reviews), 1)
        self.assertEqual(reviews[0]["reviewer_name"], "Resident A")

        # Business send bill works cleanly
        r_bill = client_biz.post(
            "/api/business/send-bill",
            json={"resident_id": self.ids["res_a"], "description": "Pipe repair", "amount": 500},
        )
        self.assertEqual(r_bill.status_code, 200)
        with app.app_context():
            p = Payment.query.get(r_bill.get_json()["payment_id"])
            self.assertEqual(p.payer_id, self.ids["res_a"])
            self.assertEqual(p.payee_id, self.ids["biz"])
            self.assertEqual(p.amount, 500.0)

    def test_socketio_auth_and_chat_send_message(self):
        # Unauthenticated socket client cannot join or send messages
        anon_sock = socketio.test_client(app)
        anon_sock.emit("join_chat_group", {"group_id": self.ids["group_a"]})
        anon_sock.emit("send_message", {"group_id": self.ids["group_a"], "message": "hacked"})
        with app.app_context():
            self.assertEqual(ChatMessage.query.count(), 0)
        anon_sock.disconnect()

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


if __name__ == "__main__":
    unittest.main()
