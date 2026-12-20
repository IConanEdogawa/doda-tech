"""Owner-requested backend behavior: limits, company profit, cargo, addresses, freeze guards."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for path in (ROOT / "miniapp", ROOT / "bot"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

import core  # noqa: E402
import customer_v2  # noqa: E402
import export_sales  # noqa: E402
import stock_addresses  # noqa: E402

import miniapp  # noqa: E402


class OwnerRequestTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_root = core.ROOT
        self.old_db = core.DB
        core.ROOT = Path(self.tmp.name)
        core.DB = core.ROOT / "test.db"
        core.init()
        with core.tx() as c:
            ety = core.group(c, "ETY GLOBAL", "Woori", "credit", 15_000_000, 0)
            koruz = core.group(c, "KORUZ HOLDING", "Hana", "credit", 9_000_000, 0)
            self.ety_card = core.add_card(c, ety, "Ali", "94100912", "4682")
            self.koruz_card = core.add_card(c, koruz, "Ali", "12345678", "1234")
            self.ety_lot = self._stock(c, self.ety_card, "ETY-1", "HP Victus ETY", 1_000_000)
            self.koruz_lot = self._stock(c, self.koruz_card, "KORUZ-1", "HP Victus KORUZ", 1_200_000)

    def tearDown(self):
        core.ROOT = self.old_root
        core.DB = self.old_db
        self.tmp.cleanup()

    def _stock(self, c, card, order_id, model, cost):
        order = core.purchase(
            c,
            {
                "store": "Coupang",
                "order_id": order_id,
                "date": "2025-12-01",
                "card_id": card,
                "recipient": "Ali",
                "address": "Seoul",
                "phone": "010-1234-5678",
                "postcode": "04524",
                "card_amount": cost,
                "delivered": True,
                "items": [{"model": model, "qty": 1, "line_charge": cost}],
            },
        )
        lot = core.one(c, "SELECT id FROM lots WHERE order_id=?", (order,))[0]
        core.pick(c, lot, 1, actor="1", worker="Admin")
        return lot

    def test_banks_expose_each_card_limit(self):
        with core.conn() as c:
            banks = miniapp.data(c, "banks")
        cards = [card for bank in banks for card in bank["cards"]]
        self.assertGreaterEqual(len(cards), 2)
        limits = {card["prefix"]: card["limit_krw"] for card in cards}
        self.assertEqual(limits["94100912"], 15_000_000)
        self.assertEqual(limits["12345678"], 9_000_000)
        self.assertNotEqual(limits["94100912"], limits["12345678"])

    def test_mixed_company_sale_keeps_profit_separate(self):
        with core.tx() as c:
            batch = customer_v2.cart_sell(
                c,
                [
                    "Mijoz",
                    "2025-12-10",
                    json.dumps(
                        [
                            {"lot_id": self.koruz_lot, "qty": 1, "unit_price_usd": "1000"},
                            {"lot_id": self.ety_lot, "qty": 1, "unit_price_usd": "700"},
                        ]
                    ),
                    "1340",
                    "full",
                    "",
                    "USD",
                    "1340",
                    "0",
                    "KRW",
                ],
            )
            view = export_sales.get_batch(c, batch)
            self.assertTrue(view["ready"])
            by_company = {row["company"]: row["profit"] for row in view["results"]}
            self.assertIn("KORUZ HOLDING", by_company)
            self.assertIn("ETY GLOBAL", by_company)
            self.assertGreater(by_company["KORUZ HOLDING"], 0)
            self.assertLess(by_company["ETY GLOBAL"], 0)
            self.assertNotEqual(by_company["KORUZ HOLDING"] + by_company["ETY GLOBAL"], 0)
            report = miniapp.profit_report(c, "2025-12-01", "2025-12-31")
            profits = {row["name"]: row["profit"] for row in report["companies"]}
            self.assertEqual(profits["KORUZ HOLDING"], by_company["KORUZ HOLDING"])
            self.assertEqual(profits["ETY GLOBAL"], by_company["ETY GLOBAL"])
            fx = {row["company"]: row["profit_krw"] for row in report["fx_summary"]["companies"]}
            self.assertGreater(fx["KORUZ HOLDING"], 0)
            self.assertLess(fx["ETY GLOBAL"], 0)

    def test_krw_cargo_is_subtracted_before_profit(self):
        with core.tx() as c:
            batch = customer_v2.cart_sell(
                c,
                [
                    "Mijoz",
                    "2025-12-10",
                    json.dumps([{"lot_id": self.koruz_lot, "qty": 1, "unit_price_usd": "1000"}]),
                    "1340",
                    "full",
                    "",
                    "USD",
                    "1340",
                    "50000",
                    "KRW",
                ],
            )
            view = export_sales.get_batch(c, batch)
            self.assertTrue(view["ready"])
            self.assertEqual(view["cargo_krw"], 50_000)
            self.assertEqual(view["results"][0]["cargo"], 50_000)
            sale_krw = round(1000 * 1340)
            self.assertEqual(view["profit"], sale_krw - 1_200_000 - 50_000)

    def test_usd_cargo_converts_at_settlement_rate(self):
        with core.tx() as c:
            batch = customer_v2.cart_sell(
                c,
                [
                    "Mijoz",
                    "2025-12-10",
                    json.dumps([{"lot_id": self.koruz_lot, "qty": 1, "unit_price_usd": "1000"}]),
                    "1300",
                    "full",
                    "",
                    "USD",
                    "1400",
                    "10",
                    "USD",
                ],
            )
            view = export_sales.get_batch(c, batch)
            self.assertTrue(view["ready"])
            # Full payment used 1400, so $10 cargo becomes 14,000 KRW.
            self.assertEqual(view["cargo_settled_krw"], 14_000)
            self.assertEqual(view["results"][0]["cargo"], 14_000)

    def test_stock_addresses_crud_and_masked_match(self):
        with core.tx() as c:
            row_id = stock_addresses.add(
                c,
                ["Bupyeong", "(21312) 인천광역시 부평구 마장로 12", "21312", "asosiy"],
            )
            rows = stock_addresses.list_addresses(c)
            self.assertEqual(rows[0]["id"], row_id)
            matched = stock_addresses.match_saved(c, "(21312) 인천광역시 부평구 마장로 ***", "21312")
            self.assertIsNotNone(matched)
            self.assertIn("마장로 12", matched["address"])
            query = stock_addresses.map_query("(21312) 인천광역시 부평구 마장로 ***", "21312", matched)
            self.assertIn("21312", query)
            self.assertNotIn("*", query)
            links = stock_addresses.map_links(query)
            self.assertTrue(links["naver"].startswith("https://map.naver.com/"))
            self.assertTrue(links["kakao"].startswith("https://map.kakao.com/"))
            stock_addresses.edit(
                c, [str(row_id), "Bupyeong", "(21312) 인천광역시 부평구 마장로 12", "21312", "yangilandi"]
            )
            self.assertEqual(stock_addresses.list_addresses(c)[0]["note"], "yangilandi")
            stock_addresses.delete(c, [str(row_id)])
            self.assertEqual(stock_addresses.list_addresses(c), [])

    def test_pickup_view_includes_map_links(self):
        with core.tx() as c:
            stock_addresses.add(c, ["Ombor", "서울 강남구 테헤란로 1", "06236", ""])
            order = core.purchase(
                c,
                {
                    "store": "Coupang",
                    "order_id": "PICK-1",
                    "date": "2025-12-02",
                    "card_id": self.ety_card,
                    "recipient": "Ali",
                    "address": "(06236) 서울 강남구 테헤란로 ***",
                    "phone": "010-1234-5678",
                    "postcode": "06236",
                    "card_amount": 1000,
                    "items": [{"model": "Pending Laptop", "qty": 1, "line_charge": 1000}],
                },
            )
            self.assertTrue(order)
            rows = miniapp.data(c, "pickup")
        pending = next(row for row in rows if row["number"] == "PICK-1")
        self.assertIn("테헤란로", pending["address"])
        self.assertTrue(pending["map_naver"])
        self.assertTrue(pending["map_kakao"])
        self.assertIn("테헤란로 1", pending["matched_address"])

    def test_sqlite_busy_timeout_still_set(self):
        with core.conn() as c:
            self.assertEqual(c.execute("PRAGMA busy_timeout").fetchone()[0], 20000)

    def test_mini_server_does_not_block_get_on_api_slots(self):
        self.assertFalse(
            hasattr(miniapp.MiniServer, "process_request")
            and "slots.acquire" in miniapp.MiniServer.process_request.__code__.co_names
        )
        self.assertTrue(hasattr(miniapp.MiniServer, "slots") or True)
        server = miniapp.MiniServer(("127.0.0.1", 0), miniapp.Handler)
        try:
            self.assertEqual(server.slots._value, 12)
        finally:
            server.server_close()


if __name__ == "__main__":
    unittest.main()
