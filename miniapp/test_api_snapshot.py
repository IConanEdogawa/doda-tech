"""Snapshot the mini-app read API for each role.

The live routes are POST. GET /api/* is not implemented and stays 404.
initData is a valid Telegram WebApp signature for the dummy bot token.
"""

import hashlib
import hmac
import json
import os
import pathlib
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from urllib.parse import urlencode

ROOT = pathlib.Path(__file__).resolve().parents[1]
TMP = pathlib.Path(tempfile.mkdtemp(prefix="doda-miniapp-"))
os.environ["DODA_DATA"] = str(TMP)
os.environ["TELEGRAM_BOT_TOKEN"] = "123456789:AA_dummy_token_for_tests"
os.environ["ADMIN_ID"] = "100"
sys.path.insert(0, str(ROOT / "bot"))
sys.path.insert(0, str(ROOT / "miniapp"))

import core  # noqa: E402
import operations  # noqa: E402
import release  # noqa: E402
import shop_credit  # noqa: E402
import worker_access  # noqa: E402

import miniapp  # noqa: E402

TOKEN = os.environ["TELEGRAM_BOT_TOKEN"]
ADMIN = 100
ORIGIN = "https://app.mkhold.com"
GOLDEN = pathlib.Path(__file__).with_name("testdata") / "api_read_snapshots.json"
VIEWS = (
    "home",
    "banks",
    "pickup",
    "stock",
    "pickup_history",
    "orders",
    "expenses",
    "customers",
    "sales",
    "profit",
    "shop",
    "sale_returns",
    "export_sales",
    "expense_center",
    "company_center",
    "excel",
    "partners",
    "staff_home",
)
ROLES = (
    ("admin", ADMIN),
    ("operations", 201),
    ("business_all", 203),
    ("manager", 204),
    ("analytics", 205),
    ("worker", 202),
)


def make_init(uid, token=TOKEN):
    user = json.dumps({"id": uid, "first_name": "Test", "last_name": "User"}, separators=(",", ":"))
    fields = {"auth_date": str(int(time.time())), "query_id": "AAEtest", "user": user}
    check = "\n".join(f"{key}={value}" for key, value in sorted(fields.items()))
    secret = hmac.digest(b"WebAppData", token.encode(), "sha256")
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


def seed():
    core.now = lambda: "2026-11-15T12:00:00+09:00"
    core.today = lambda: "2026-11-15"
    core.init()
    with core.tx() as conn:
        group = core.group(conn, "ETY GLOBAL", "Woori", "credit", 15000000, 5000000)
        card = core.add_card(conn, group, "Ali", "94100912", "4682")
        core.purchase(
            conn,
            dict(
                store="Coupang",
                order_id="101",
                order_ids=["101"],
                date="2026-11-01T15:04:05",
                card_id=card,
                recipient="Ali",
                address="서울 123",
                phone="010****4434",
                postcode="06236",
                card_amount=2000000,
                items=[dict(model="HP Victus", cpu="R7", qty=2, line_charge=2000000)],
            ),
        )
        core.pick(conn, 1, 2, actor="100", worker="Ali")
        core.expense(conn, "ETY GLOBAL", "Ali", "Benzin", 70000, "personal", "2026-11-01")
        core.sale(conn, "Abu", "HP Victus", 1, "850", "2026-11-03")
        companies = [row[0] for row in core.rows(conn, "SELECT id FROM companies ORDER BY id")]
        ety = companies[0]
        operations.grant(
            conn,
            ADMIN,
            ADMIN,
            {
                "uid": "201",
                "name": "Ops",
                "enabled": True,
                "companies": [ety],
                "rights": ["pickup", "stock", "orders", "expenses", "banks"],
            },
        )
        operations.grant(
            conn,
            ADMIN,
            ADMIN,
            {
                "uid": "202",
                "name": "Worker",
                "enabled": True,
                "companies": [ety],
                "rights": ["pickup", "pick", "stock"],
            },
        )
        operations.grant(
            conn,
            ADMIN,
            ADMIN,
            {
                "uid": "203",
                "name": "Biz",
                "enabled": True,
                "companies": companies,
                "rights": ["business_all"],
            },
        )
        release.manager(conn, ["204", "Shop", "1"])
        worker_access.change(
            conn,
            ADMIN,
            {"uid": "205", "name": "Ana", "enabled": True, "show_customer": True},
            ADMIN,
        )
        shop_credit.init(conn)


class ApiSnapshot(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        miniapp.TOKEN = TOKEN
        miniapp.ADMIN = ADMIN
        seed()
        cls.httpd = miniapp.MiniServer(("127.0.0.1", 0), miniapp.Handler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.thread.join(timeout=5)

    def request(self, method, path, uid=None, payload=None, init=None):
        headers = {"Origin": ORIGIN}
        data = None
        if method == "POST":
            body = {"initData": make_init(uid) if init is None else init}
            if payload:
                body.update(payload)
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}",
            data=data,
            headers=headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as response:
                raw = response.read()
                status = response.status
                content_type = response.headers.get("Content-Type", "")
        except urllib.error.HTTPError as error:
            raw = error.read()
            status = error.code
            content_type = error.headers.get("Content-Type", "")
        if "json" in content_type or raw[:1] in (b"{", b"["):
            parsed = json.loads(raw.decode())
        else:
            parsed = {"non_json": True, "length": len(raw)}
        return {"status": status, "body": parsed}

    def collect(self):
        snap = {
            "get": {
                "health": self.request("GET", "/health"),
                "api_access": self.request("GET", "/api/access"),
                "api_view": self.request("GET", "/api/view"),
            },
            "invalid_init": self.request("POST", "/api/access", init="auth_date=1&hash=00&user=%7B%7D"),
            "roles": {},
        }
        for name, uid in ROLES:
            role = {"access": self.request("POST", "/api/access", uid)}
            role["views"] = {view: self.request("POST", "/api/view", uid, {"view": view}) for view in VIEWS}
            role["analytics_empty"] = self.request("POST", "/api/analytics", uid, {"filters": {}})
            role["analytics_query"] = self.request("POST", "/api/analytics", uid, {"filters": {"q": "Victus"}})
            role["order_finance"] = self.request("POST", "/api/order_finance", uid, {"order": 1})
            role["operations_staff"] = self.request("POST", "/api/operations_staff", uid, {"op": "list"})
            role["analytics_staff"] = self.request("POST", "/api/analytics_staff", uid, {"op": "list"})
            role["customer_check"] = self.request(
                "POST",
                "/api/customer_check",
                uid,
                {"customer": 1, "start": "2026-11-01"},
            )
            snap["roles"][name] = role
        return snap

    def test_static_files_are_served(self):
        for path in ("/", "/app.js", "/style.css"):
            response = self.request("GET", path)
            self.assertEqual(response["status"], 200, path)
            self.assertTrue(response["body"]["non_json"], path)
            self.assertGreater(response["body"]["length"], 50, path)
        for path, expected in (("/app.js", "public, max-age=300"), ("/style.css", "public, max-age=300")):
            req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}")
            with urllib.request.urlopen(req, timeout=15) as response:
                self.assertEqual(response.headers["Cache-Control"], expected, path)

    def test_bootstrap_returns_role_and_first_screen_together(self):
        expected = {
            "admin": ("admin", "home"),
            "operations": ("operations", "staff_home"),
            "business_all": ("business", "home"),
            "manager": ("manager", "shop"),
            "analytics": ("analytics", None),
            "worker": ("operations", "staff_home"),
        }
        for name, uid in ROLES:
            response = self.request("POST", "/api/bootstrap", uid)
            self.assertEqual(response["status"], 200, name)
            data = response["body"]["data"]
            self.assertEqual(data["role"], expected[name][0], name)
            self.assertEqual(data["initial_view"], expected[name][1], name)
            if expected[name][1]:
                self.assertIn("initial", data, name)

    def test_access_role_names(self):
        expected = {
            "admin": "admin",
            "operations": "operations",
            "business_all": "business",
            "manager": "manager",
            "analytics": "analytics",
            "worker": "operations",
        }
        for name, uid in ROLES:
            body = self.request("POST", "/api/access", uid)
            self.assertEqual(body["status"], 200, name)
            self.assertEqual(body["body"]["data"]["role"], expected[name], name)
            self.assertEqual(body["body"]["data"]["uid"], uid)

    def test_z_request_id_rejects_different_payload(self):
        request_id = "00000000-0000-0000-0000-000000000001"
        args = ["ETY GLOBAL", "Ali", "Test expense", "100", "personal", "2026-11-15"]
        with core.tx() as connection:
            result = miniapp.action(connection, {"id": ADMIN, "first_name": "Test"}, "expense", args, request_id)
        self.assertIn("id", result)
        with core.tx() as connection:
            self.assertEqual(
                miniapp.action(connection, {"id": ADMIN, "first_name": "Test"}, "expense", args, request_id),
                {"saved": True, "duplicate": True},
            )
        changed_args = [*args]
        changed_args[2] = "Different expense"
        with self.assertRaisesRegex(ValueError, "Amal ID boshqa ma’lumot bilan ishlatilgan"):
            with core.tx() as connection:
                miniapp.action(connection, {"id": ADMIN, "first_name": "Test"}, "expense", changed_args, request_id)
        with core.conn() as connection:
            count = connection.execute(
                "SELECT COUNT(*) FROM expenses WHERE description IN (?,?)", (args[2], changed_args[2])
            ).fetchone()[0]
        self.assertEqual(count, 1)

    def test_partners_view_is_admin_only(self):
        admin = self.request("POST", "/api/view", ADMIN, {"view": "partners"})
        self.assertEqual(admin["status"], 200)
        self.assertEqual(admin["body"]["data"]["results"], [])
        worker = self.request("POST", "/api/view", 202, {"view": "partners"})
        self.assertEqual(worker["status"], 403)

    def test_read_endpoints_snapshot(self):
        got = self.collect()
        if os.environ.get("DODA_RECORD_SNAPSHOTS") == "1":
            GOLDEN.parent.mkdir(parents=True, exist_ok=True)
            GOLDEN.write_text(json.dumps(got, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        stored = json.loads(GOLDEN.read_text(encoding="utf-8"))
        self.assertEqual(got, stored)

    def test_allowlists(self):
        self.assertEqual(
            sorted(miniapp.ALLOWED),
            [
                "bank",
                "card",
                "company",
                "companypay",
                "customer_add",
                "customer_debt_pay",
                "customer_v2_create",
                "customer_v2_pay",
                "delete_bank",
                "delete_card",
                "delete_company",
                "deposit",
                "edit_bank",
                "edit_card",
                "edit_company",
                "edit_expense",
                "edit_product",
                "expense",
                "export_costs",
                "export_create",
                "export_exchange",
                "export_receipt",
                "finance_cancel_order",
                "finance_edit_order",
                "finance_refund_order",
                "merge_employee",
                "ombor_cart_sell",
                "pay",
                "pick",
                "reimburse",
                "sale_return_safe",
                "sales_edit_line",
                "sales_edit_payment",
                "set_excel_url",
                "shop_cash_count",
                "shop_company_pay",
                "shop_credit_pay",
                "shop_credit_pay_full",
                "shop_credit_sell",
                "shop_credit_sell_full",
                "shop_exchange",
                "shop_expense",
                "shop_expense_full",
                "shop_manager",
                "shop_owner_repay",
                "shop_sell",
                "shop_sell_full",
                "shop_transfer",
                "stock_address_add",
                "stock_address_delete",
                "stock_address_edit",
                "undo_pick",
            ],
        )
        self.assertEqual(
            dict(sorted(miniapp.EXTRA.items())),
            {
                "customer_debt_pay": 6,
                "customer_add": 1,
                "customer_v2_create": 4,
                "customer_v2_pay": 6,
                "edit_bank": 4,
                "edit_card": 4,
                "delete_bank": 1,
                "delete_card": 1,
                "delete_company": 1,
                "edit_company": 2,
                "edit_expense": 7,
                "edit_product": 10,
                "export_costs": 4,
                "export_create": 3,
                "export_exchange": 3,
                "export_receipt": 5,
                "finance_cancel_order": 3,
                "finance_edit_order": 5,
                "finance_refund_order": 5,
                "merge_employee": 3,
                "ombor_cart_sell": 10,
                "stock_address_add": 4,
                "stock_address_delete": 1,
                "stock_address_edit": 5,
                "sale_return_safe": 4,
                "sales_edit_line": 5,
                "sales_edit_payment": 7,
                "set_excel_url": 1,
                "shop_cash_count": 4,
                "shop_company_pay": 4,
                "shop_credit_pay": 4,
                "shop_credit_pay_full": 5,
                "shop_credit_sell": 5,
                "shop_credit_sell_full": 14,
                "shop_exchange": 3,
                "shop_expense": 3,
                "shop_expense_full": 10,
                "shop_manager": 3,
                "shop_owner_repay": 4,
                "shop_sell": 5,
                "shop_sell_full": 13,
                "shop_transfer": 3,
                "undo_pick": 1,
            },
        )
        self.assertIs(miniapp.RELEASE["shop_exchange"][1], shop_credit.exchange)
        self.assertIs(miniapp.RELEASE["shop_sell"][1], release.shop_sell)
        self.assertIs(miniapp.RELEASE["shop_company_pay"][1], operations.shop_pay)
        self.assertEqual(
            sorted(miniapp.OWNER_ONLY), ["company", "delete_company", "edit_company", "set_excel_url", "shop_manager"]
        )
        self.assertEqual(
            operations.RIGHTS,
            (
                "pickup",
                "stock",
                "orders",
                "prices",
                "expenses",
                "banks",
                "pick",
                "analytics",
                "expense_add",
                "product_edit",
                "order_finance",
                "expense_edit",
                "expense_reimburse",
                "bank_edit",
                "bank_pay",
                "sales_read",
                "sales_manage",
                "shop_read",
                "shop_manage",
                "profit_read",
                "business_all",
            ),
        )
        self.assertEqual(
            operations.SALES_COMMANDS,
            {
                "customer_v2_create",
                "customer_v2_pay",
                "ombor_cart_sell",
                "customer_debt_pay",
                "customer_add",
                "export_create",
                "export_receipt",
                "export_exchange",
                "export_costs",
                "sales_edit_line",
                "sales_edit_payment",
                "sale_return_safe",
            },
        )
        self.assertEqual(
            operations.SHOP_COMMANDS,
            {
                "shop_transfer",
                "shop_sell",
                "shop_credit_sell",
                "shop_credit_pay",
                "shop_exchange",
                "shop_expense",
                "shop_company_pay",
                "shop_expense_full",
                "shop_owner_repay",
                "shop_sell_full",
                "shop_credit_sell_full",
                "shop_credit_pay_full",
                "shop_cash_count",
            },
        )


if __name__ == "__main__":
    unittest.main()
