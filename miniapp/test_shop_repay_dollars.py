"""Shop owner debts repaid together, and shop stock cost and sale price in USD."""

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for path in (ROOT / "miniapp", ROOT / "bot"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

import core  # noqa: E402
import release  # noqa: E402
import shop_desk  # noqa: E402


class ShopRepayDollars(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_root, self.old_db = core.ROOT, core.DB
        core.ROOT = Path(self.tmp.name)
        core.DB = core.ROOT / "test.db"
        core.init()
        with core.tx() as c:
            ety = core.group(c, "ETY GLOBAL", "Woori", "credit", 15_000_000, 0)
            card = core.add_card(c, ety, "Ali", "94100912", "4682")
            order = core.purchase(
                c,
                {
                    "store": "Coupang",
                    "order_id": "ETY-1",
                    "date": "2025-12-01",
                    "card_id": card,
                    "recipient": "Ali",
                    "address": "Seoul",
                    "phone": "010-1234-5678",
                    "postcode": "04524",
                    "card_amount": 4_000_000,
                    "delivered": True,
                    "items": [{"model": "ASUS Vivobook 15 M1502YA-BQ615", "qty": 4, "line_charge": 4_000_000}],
                },
            )
            self.lot = core.one(c, "SELECT id FROM lots WHERE order_id=?", (order,))[0]

    def tearDown(self):
        core.ROOT, core.DB = self.old_root, self.old_db
        self.tmp.cleanup()

    def _expense(self, c, amount, category, person, source="personal", currency="USD"):
        return shop_desk.expense(c, [amount, "2026-11-10", "", category, person, source, currency, "1450", "12500", ""])

    def test_several_debts_of_one_owner_are_repaid_in_one_payment(self):
        with core.tx() as c:
            a = self._expense(c, "100", "Kommunal", "KOMIL AKA")
            b = self._expense(c, "400", "Ijara", "komil aka")
            before = c.execute("SELECT COUNT(*) FROM shop_expenses").fetchone()[0]
            shop_desk.repay(c, [f"{a},{b}", "500", "2026-11-14", "kassa"])
            self.assertEqual(c.execute("SELECT COUNT(*) FROM shop_expenses").fetchone()[0], before)
            rows = shop_desk.desk_view(c)["expenses"]
            self.assertTrue(all(r["owner_due_minor"] == 0 for r in rows if r["source"] == "personal"))
            self.assertEqual(len(shop_desk.desk_view(c)["repayments"]), 2)
            self.assertEqual(shop_desk.balances(c)["kassa"]["USD"], -50000)

    def test_partial_payment_closes_the_oldest_debt_first(self):
        with core.tx() as c:
            a = self._expense(c, "100", "Kommunal", "KOMIL AKA")
            b = self._expense(c, "400", "Ijara", "KOMIL AKA")
            shop_desk.repay(c, [f"{b},{a}", "250", "2026-11-14", "bank"])
            due = {r["id"]: r["owner_due_minor"] for r in shop_desk.desk_view(c)["expenses"]}
            self.assertEqual(due[a], 0)
            self.assertEqual(due[b], 25000)
            with self.assertRaises(ValueError):
                shop_desk.repay(c, [f"{a},{b}", "300", "2026-11-14", "bank"])

    def test_single_repayment_still_works(self):
        with core.tx() as c:
            a = self._expense(c, "100", "Kommunal", "KOMIL AKA")
            shop_desk.repay(c, [str(a), "40", "2026-11-14", "kassa"])
            due = {r["id"]: r["owner_due_minor"] for r in shop_desk.desk_view(c)["expenses"]}
            self.assertEqual(due[a], 6000)

    def test_other_owner_or_currency_is_rejected(self):
        with core.tx() as c:
            a = self._expense(c, "100", "Kommunal", "KOMIL AKA")
            b = self._expense(c, "50", "Reklama", "Aziz")
            d = self._expense(c, "100000", "Kargo", "KOMIL AKA", currency="KRW")
            kassa = self._expense(c, "20", "Kargo", "", source="kassa")
            for ids in (f"{a},{b}", f"{a},{d}", f"{a},{kassa}"):
                with self.assertRaises(ValueError):
                    shop_desk.repay(c, [ids, "10", "2026-11-14", "kassa"])
            self.assertEqual(c.execute("SELECT COUNT(*) FROM shop_owner_repayments").fetchone()[0], 0)

    def test_stock_cost_in_dollars_uses_the_recorded_rate(self):
        with core.tx() as c:
            release.init(c)
            core.pick(c, self.lot, 4)
            stock = core.insert(
                c,
                "INSERT INTO shop_stock(lot,qty,cost,dt,cargo_krw,cargo_usd_cents,fx_rate,weight_g)"
                " VALUES(?,?,?,?,?,?,?,?)",
                (self.lot, 4, 4_000_000, "2026-11-11", 58_000, 4000, "1450", 0),
            )
            rows = release.shop_view(c)["stock"]
            shop_desk.stock_dollars(c, rows)
            row = next(r for r in rows if r["id"] == stock)
            # 1,000,000 KRW / 1450 = 689.66, plus cargo 10 USD per unit.
            self.assertEqual(row["unit_cost_usd"], 699.66)
            self.assertEqual(row["left_cost_usd"], 2798.62)
            # Catalog price from Bekzod's sheet, no recorded sale yet.
            self.assertEqual(row["sale_price_usd"], 375)

            release.shop_sell(c, [stock, 1, "390", "1450", "2026-11-12"])
            rows = release.shop_view(c)["stock"]
            shop_desk.stock_dollars(c, rows)
            row = next(r for r in rows if r["id"] == stock)
            self.assertEqual(row["available"], 3)
            self.assertAlmostEqual(row["left_cost_usd"], 2098.97, places=2)
            # Latest recorded shop sale price wins over the catalog.
            self.assertEqual(row["sale_price_usd"], 390)

    def test_missing_rate_gives_no_dollar_cost(self):
        with core.tx() as c:
            release.init(c)
            core.pick(c, self.lot, 4)
            core.insert(
                c, "INSERT INTO shop_stock(lot,qty,cost,dt) VALUES(?,?,?,?)", (self.lot, 2, 2_000_000, "2026-11-11")
            )
            rows = release.shop_view(c)["stock"]
            shop_desk.stock_dollars(c, rows)
            self.assertIsNone(rows[0]["unit_cost_usd"])
            self.assertIsNone(rows[0]["left_cost_usd"])
            manager = release.manager_view(c)["stock"]
            shop_desk.stock_dollars(c, manager, with_cost=False)
            self.assertNotIn("unit_cost_usd", manager[0])
            self.assertEqual(manager[0]["sale_price_usd"], 375)


if __name__ == "__main__":
    unittest.main()
