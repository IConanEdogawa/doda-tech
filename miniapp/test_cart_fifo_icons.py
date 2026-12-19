"""Tests for Ombor cart sales, USD/KRW FX, FIFO debt repayment, FX reports, and device_type icons."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for path in (ROOT / "miniapp", ROOT / "bot"):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

import bot_v09  # noqa: E402
import core  # noqa: E402
import customer_v2  # noqa: E402

import miniapp  # noqa: E402


class CartFifoIconsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_root = core.ROOT
        self.old_db = core.DB
        core.ROOT = Path(self.tmp.name)
        core.DB = core.ROOT / "test.db"
        core.init()
        with core.tx() as c:
            g = core.group(c, "ETY GLOBAL", "hana", "credit", 50_000_000, 0)
            self.card = core.add_card(c, g, "Owner", "94105000", "7680")
            # Lot 1: Dyson Supersonic Hair Dryer, qty=3, total cost=1,500,000 KRW (500,000 each)
            o1 = core.purchase(
                c,
                {
                    "store": "Dyson",
                    "order_id": "100000000001",
                    "date": "2025-12-01",
                    "card_id": self.card,
                    "recipient": "Ali",
                    "address": "Seoul",
                    "phone": "010-1234-5678",
                    "postcode": "04524",
                    "card_amount": 1_500_000,
                    "delivered": True,
                    "items": [
                        {
                            "model": "Dyson Supersonic Hair Dryer",
                            "qty": 3,
                            "line_charge": 1_500_000,
                            "device_type": "hair_dryer",
                        }
                    ],
                },
            )
            # Lot 2: MacBook Air M3, qty=2, total cost=2,600,000 KRW (1,300,000 each)
            o2 = core.purchase(
                c,
                {
                    "store": "Coupang",
                    "order_id": "ORD-MAC-2",
                    "date": "2025-12-02",
                    "card_id": self.card,
                    "recipient": "Ali",
                    "address": "Seoul",
                    "phone": "010-1234-5678",
                    "postcode": "04524",
                    "card_amount": 2_600_000,
                    "delivered": True,
                    "items": [
                        {
                            "model": "Apple MacBook Air M3",
                            "cpu": "M3",
                            "ram": "16GB",
                            "ssd": "512GB",
                            "qty": 2,
                            "line_charge": 2_600_000,
                        }
                    ],
                },
            )
            lots = core.rows(c, "SELECT id, order_id, device_type FROM lots ORDER BY id")
            self.lot_dyson = next(r["id"] for r in lots if r["order_id"] == o1)
            self.lot_mac = next(r["id"] for r in lots if r["order_id"] == o2)
            core.pick(c, self.lot_dyson, 3, actor="1", worker="Admin")
            core.pick(c, self.lot_mac, 2, actor="1", worker="Admin")

    def tearDown(self):
        core.ROOT = self.old_root
        core.DB = self.old_db
        self.tmp.cleanup()

    def test_device_type_inference_and_persistence(self):
        with core.tx() as c:
            rows = {r["id"]: r["device_type"] for r in core.rows(c, "SELECT id, device_type FROM lots")}
            self.assertEqual(rows[self.lot_dyson], "hair_dryer")
            self.assertEqual(rows[self.lot_mac], "laptop")

        self.assertEqual(core.infer_device_type("Dyson Airwrap Styler"), "hair_dryer")
        self.assertEqual(core.infer_device_type("iPhone 16 Pro"), "phone")
        self.assertEqual(core.infer_device_type("AirPods Pro 2"), "headphones")
        self.assertEqual(core.infer_device_type("Dyson R3 Nurobi Spot+Scrub UV Robot Cleaner"), "vacuum")
        self.assertEqual(core.infer_device_type("iPad Pro 13"), "tablet")
        self.assertEqual(core.infer_device_type("Apple Watch Ultra"), "watch")
        self.assertEqual(core.infer_device_type("PlayStation 5 Slim"), "gaming")
        self.assertEqual(core.infer_device_type("Mystery Box", explicit="invalid_kind"), "other")
        self.assertEqual(core.infer_device_type("Mystery Box", explicit="camera"), "camera")

        prepared, _, _ = bot_v09.prepare_purchase_images(
            {
                "spec_only_image_indices": [],
                "specs": [],
                "items": [{"model": "Samsung Galaxy S25 Ultra", "qty": 1, "device_type": None}],
            },
            ["hash1"],
        )
        self.assertEqual(prepared["items"][0]["device_type"], "phone")

    def test_cart_sell_stock_validation_and_full_payment(self):
        with core.tx() as c:
            # Exceeding available stock fails atomically
            with self.assertRaises(ValueError):
                customer_v2.cart_sell(
                    c,
                    [
                        "Sardor",
                        "2025-12-10",
                        json.dumps([{"lot_id": self.lot_dyson, "qty": 4, "unit_price_usd": "450"}]),
                        "1380",
                        "full",
                        "",
                        "USD",
                        "1380",
                    ],
                )
            stock_before = {r["id"]: r["available"] for r in core.inventory(c)}
            self.assertEqual(stock_before[self.lot_dyson], 3)

            # Valid full payment cart sale with 2 items
            batch_id = customer_v2.cart_sell(
                c,
                [
                    "Sardor",
                    "2025-12-10",
                    json.dumps(
                        [
                            {"lot_id": self.lot_dyson, "qty": 2, "unit_price_usd": "450"},
                            {"lot_id": self.lot_mac, "qty": 1, "unit_price_usd": "1200"},
                        ]
                    ),
                    "1380",
                    "full",
                    "",
                    "USD",
                    "1380",
                ],
            )
            self.assertGreater(batch_id, 0)
            stock_after = {r["id"]: r["available"] for r in core.inventory(c)}
            self.assertEqual(stock_after[self.lot_dyson], 1)
            self.assertEqual(stock_after[self.lot_mac], 1)

            cid = core.customer(c, "Sardor")
            self.assertEqual(core.customer_balance(c, cid), 0)
            sched = customer_v2.item_debt_schedule(c, cid)
            self.assertEqual(len(sched), 2)
            self.assertTrue(all(item["status"] == "paid" for item in sched))
            self.assertEqual(customer_v2.last_fx_rate(c), "1380")

    def test_cart_sell_nasiya_and_strict_fifo_usd_and_krw_repayment(self):
        with core.tx() as c:
            # Sell Item 1 ($400) and Item 2 ($1200) on partial nasiya with $150 paid upfront
            customer_v2.cart_sell(
                c,
                [
                    "Aziz",
                    "2025-12-10",
                    json.dumps(
                        [
                            {"lot_id": self.lot_dyson, "qty": 1, "unit_price_usd": "400"},
                            {"lot_id": self.lot_mac, "qty": 1, "unit_price_usd": "1200"},
                        ]
                    ),
                    "1380",
                    "nasiya",
                    "150",
                    "USD",
                    "1380",
                ],
            )
            cid = core.customer(c, "Aziz")
            # Total = $1600, paid = $150, remaining = $1450
            self.assertEqual(core.customer_balance(c, cid), 145_000)
            sched = customer_v2.item_debt_schedule(c, cid)
            self.assertEqual(sched[0]["status"], "partial")
            self.assertEqual(sched[0]["paid_usd_cents"], 15_000)
            self.assertEqual(sched[0]["remaining_usd_cents"], 25_000)
            self.assertEqual(sched[1]["status"], "unpaid")
            self.assertEqual(sched[1]["paid_usd_cents"], 0)
            self.assertEqual(sched[1]["remaining_usd_cents"], 120_000)

            # Repay in KRW: 560,000 KRW at fx_rate=1400 -> $400 USD
            # Strict FIFO: first $250 closes Item 1 completely, remaining $150 goes to Item 2!
            g_id = customer_v2.debt_pay(c, [str(cid), "560000", "KRW", "1400", "2025-12-12", ""])
            pay_row = dict(core.one(c, "SELECT * FROM customer_v2_payments WHERE id=?", (g_id,)))
            self.assertEqual(pay_row["currency"], "KRW")
            self.assertEqual(pay_row["original_amount"], 560_000)
            self.assertEqual(pay_row["amount"], 40_000)
            self.assertEqual(pay_row["won"], 560_000)

            sched = customer_v2.item_debt_schedule(c, cid)
            self.assertEqual(sched[0]["status"], "paid")
            self.assertEqual(sched[0]["remaining_usd_cents"], 0)
            self.assertEqual(sched[1]["status"], "partial")
            self.assertEqual(sched[1]["paid_usd_cents"], 15_000)
            self.assertEqual(sched[1]["remaining_usd_cents"], 105_000)
            self.assertEqual(core.customer_balance(c, cid), 105_000)

            # Repay remaining $1050 in USD at fx_rate=1410 -> closes Item 2 completely
            customer_v2.debt_pay(c, [str(cid), "1050", "USD", "1410", "2025-12-15", ""])
            sched = customer_v2.item_debt_schedule(c, cid)
            self.assertTrue(all(item["status"] == "paid" for item in sched))
            self.assertEqual(core.customer_balance(c, cid), 0)

    def test_fx_aware_profit_report_and_legacy_compatibility(self):
        with core.tx() as c:
            # 1. Legacy sale without fx_rate
            core.sale(c, "LegacyClient", "Dyson Supersonic Hair Dryer", 1, "420", "2025-12-05", [self.lot_dyson])
            # 2. New cart sale on full nasiya (0 paid): 1 MacBook @ $1300, fx=1400 -> 1,820,000 KRW vs 1,300,000 cost
            customer_v2.cart_sell(
                c,
                [
                    "NewClient",
                    "2025-12-11",
                    json.dumps([{"lot_id": self.lot_mac, "qty": 1, "unit_price_usd": "1300"}]),
                    "1400",
                    "nasiya",
                    "",
                    "USD",
                    "1400",
                ],
            )
            rep = miniapp.profit_report(c, "2025-12-01", "2025-12-31")
            fx = rep["fx_summary"]
            # Legacy $420 is tracked separately without crashing
            self.assertEqual(fx["legacy_unrated_usd_cents"], 42_000)
            self.assertEqual(fx["total_sales_usd_cents"], 172_000)
            self.assertEqual(fx["total_sales_krw"], 1_820_000)
            self.assertEqual(fx["total_cost_krw"], 1_300_000)
            self.assertEqual(fx["gross_profit_krw"], 520_000)
            self.assertEqual(fx["receivable_usd_cents"], 130_000)
            self.assertEqual(fx["receivable_krw"], 1_820_000)
            self.assertEqual(fx["paid_usd_cents"], 0)
            self.assertEqual(fx["avg_fx_rate"], 1400.0)


if __name__ == "__main__":
    unittest.main()
