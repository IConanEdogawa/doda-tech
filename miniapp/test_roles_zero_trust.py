"""Role fixes: shop cost hiding for read-only operations staff, partial business rights, bot staff fallback."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for path in (ROOT / "miniapp", ROOT / "bot"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

os.environ.setdefault("DODA_DATA", tempfile.mkdtemp(prefix="doda-roles-"))
os.environ.setdefault("ADMIN_ID", "100")

import bot_v09  # noqa: E402
import core  # noqa: E402
import operations  # noqa: E402
import release  # noqa: E402
import worker_access  # noqa: E402

import miniapp  # noqa: E402

ADMIN = 100


class FakeBot:
    def __init__(self):
        self.admin = ADMIN
        self.sessions = {}
        self.sent = []

    def send(self, u, msg, k=None):
        self.sent.append(msg)

    def rights(self, u):
        return bot_v09.Bot.rights(self, u)


class RolesZeroTrust(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_root, self.old_db = core.ROOT, core.DB
        core.ROOT = Path(self.tmp.name)
        core.DB = core.ROOT / "test.db"
        core.init()
        with core.tx() as c:
            g = core.group(c, "ETY GLOBAL", "hana", "credit", 50_000_000, 0)
            card = core.add_card(c, g, "Owner", "94105000", "7680")
            core.purchase(
                c,
                {
                    "store": "Dyson",
                    "order_id": "100000000001",
                    "date": "2025-12-01",
                    "card_id": card,
                    "recipient": "Ali",
                    "address": "Seoul",
                    "phone": "010-1234-5678",
                    "postcode": "04524",
                    "card_amount": 1_500_000,
                    "delivered": True,
                    "items": [{"model": "Dyson Supersonic", "qty": 3, "line_charge": 1_500_000}],
                },
            )
            lot = core.rows(c, "SELECT id FROM lots")[0]["id"]
            core.pick(c, lot, 3, actor="1", worker="Admin")
            release.init(c)
            stock = release.transfer(c, [lot, 2, "2025-12-02"])
            release.shop_sell(c, [stock, 1, 100, 1_300_000, "2025-12-03"])
            self.companies = [r[0] for r in core.rows(c, "SELECT id FROM companies")]

    def tearDown(self):
        core.ROOT, core.DB = self.old_root, self.old_db
        self.tmp.cleanup()

    def grant(self, uid, rights, enabled=True):
        with core.tx() as c:
            operations.grant(
                c,
                ADMIN,
                ADMIN,
                {"uid": str(uid), "name": "Xodim", "enabled": enabled, "companies": self.companies, "rights": rights},
            )

    def shop_view(self, uid):
        handler = object.__new__(miniapp.Handler)
        with core.conn() as c:
            return handler._operations_shop_view(c, {"id": uid})

    def test_shop_read_only_hides_cost_and_profit(self):
        self.grant(201, ["shop_read"])
        view = self.shop_view(201)
        self.assertFalse(view["can_manage"])
        self.assertNotIn("profit", view)
        self.assertNotIn("company_debts", view)
        self.assertTrue(view["stock"])
        for item in view["stock"]:
            self.assertNotIn("cost", item)
        for sale in view["sales"]:
            self.assertNotIn("cost", sale)
            self.assertNotIn("profit", sale)
        self.assertTrue(view["sales"])

    def test_shop_manage_keeps_cost_and_profit(self):
        self.grant(202, ["shop_manage"])
        view = self.shop_view(202)
        self.assertTrue(view["can_manage"])
        self.assertIn("profit", view)
        self.assertIn("cost", view["stock"][0])
        self.assertIn("profit", view["sales"][0])

    def test_partial_business_rights_are_enforced(self):
        # What the editor saves after switching off prices and profit_read in the full set.
        full = [r for r in operations.RIGHTS if r not in ("prices", "profit_read", "order_finance", "business_all")]
        self.grant(203, full)
        with core.conn() as c:
            self.assertFalse(operations.all_business(c, 203))
            profile = operations.view(c, 203, "staff_home")
            self.assertNotIn("business_all", profile["rights"])
            self.assertIn("stock", profile["rights"])
            self.assertIn("banks", profile["rights"])
            with self.assertRaises(PermissionError):
                operations.checked(c, 203, "profit_read")
            operations.checked(c, 203, "stock")
            operations.checked(c, 203, "banks")
        handler = object.__new__(miniapp.Handler)
        with core.conn() as c:
            with self.assertRaises(PermissionError):
                handler._operations_profit_view(c, {"id": 203}, {})

    def test_business_all_still_full(self):
        self.grant(204, ["business_all"])
        with core.conn() as c:
            self.assertTrue(operations.all_business(c, 204))

    def bot_reply(self, uid):
        bot = FakeBot()
        handled = worker_access.bot_route(bot, uid, {"text": "/stock"}, "/stock")
        return handled, bot.sent

    def legacy_staff(self, uid):
        with core.tx() as c:
            c.execute("INSERT INTO staff VALUES(?,?,?)", (uid, "Eski", json.dumps(list(core.RIGHTS))))

    def test_disabled_operations_does_not_fall_back_to_legacy_staff(self):
        self.legacy_staff(205)
        self.grant(205, ["stock"], enabled=False)
        handled, sent = self.bot_reply(205)
        self.assertTrue(handled)
        self.assertEqual(sent, ["Ruxsat yopilgan."])

    def test_disabled_manager_does_not_fall_back_to_legacy_staff(self):
        self.legacy_staff(206)
        with core.tx() as c:
            release.manager(c, ["206", "Menejer", "0"])
        handled, sent = self.bot_reply(206)
        self.assertTrue(handled)
        self.assertEqual(sent, ["Ruxsat yopilgan."])

    def test_legacy_staff_without_new_roles_still_passes_through(self):
        self.legacy_staff(207)
        handled, _ = self.bot_reply(207)
        self.assertFalse(handled)


if __name__ == "__main__":
    unittest.main()
