"""Pin excel/core behavior that differs from bot/core, plus shared helpers.

Card matching here is the excel copy. Do not expect the bot mask rules.
"""

import pathlib
import tempfile
import unittest
from unittest.mock import patch

import analytics
import core

CARD_NOTE = "Karta: ko‘rinadigan raqamlar bo‘yicha mos."


class ExcelBehavior(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = (core.ROOT, core.DB)
        core.ROOT = pathlib.Path(self.tmp.name)
        core.DB = core.ROOT / "test.db"
        core.init()
        with core.tx() as conn:
            ety = core.group(conn, "ETY GLOBAL", "Woori", "credit", 15000000, 5000000)
            self.woori = core.add_card(conn, ety, "Ali", "94100912", "4682")
            koruz = core.group(conn, "KORUZ HOLDING", "Hana", "debit", 0, 3000000)
            self.hana = core.add_card(conn, koruz, "Ali", "12345678", "1234")
            bm = core.group(conn, "BM HOLDING", "Woori", "credit", 10000000, 0)
            self.woori_b = core.add_card(conn, bm, "Bob", "94106120", "2064")

    def tearDown(self):
        core.ROOT, core.DB = self.old
        self.tmp.cleanup()

    def candidates(self, payload):
        with core.tx() as conn:
            return core.card_candidates(conn, payload)

    def test_money_and_dates(self):
        self.assertEqual(core.money("$1,234.50"), 123450)
        self.assertEqual(core.usd(85000), "$850.00")
        self.assertEqual(core.won(2000000), "₩2,000,000")
        self.assertEqual(core.purchase_date("2026-11-01T06:04:05Z"), "2026-11-01T15:04:05+09:00")
        self.assertEqual(core.purchase_display("2026-11-01T15:04"), "2026-11-01 15:04")
        self.assertEqual(core.day("2026-11-01T15:04:05+09:00"), "2026-11-01")
        with self.assertRaises(ValueError) as caught:
            core.money("0")
        self.assertEqual(str(caught.exception), "USD narx xato.")

    def test_history_without_legacy_file(self):
        with (
            patch.object(analytics, "LEGACY", pathlib.Path(self.tmp.name) / "missing.json"),
            patch.object(analytics, "SHEET2", pathlib.Path(self.tmp.name) / "missing2.json"),
        ):
            with core.tx() as conn:
                self.assertEqual(list(analytics.history(conn)), [])

    def test_card_mask_matching(self):
        strong = [
            ({"bank": "우리", "prefix": "941009", "last4_pattern": "468*"}, [self.woori]),
            ({"bank": "우리", "card_number": "94100912****4682"}, [self.woori]),
            ({"bank": "우리", "prefix": "94100912", "suffix": "4682"}, [self.woori]),
            ({"bank": "우리", "prefix": "941061", "last4_pattern": "206*"}, [self.woori_b]),
            ({"bank": "hana", "prefix": "123456", "suffix": "1234"}, [self.hana]),
            ({"bank": "우리", "prefix": "9410", "last4_pattern": "4682"}, [self.woori]),
            ({"bank": "우리", "card_number": "941061******206*"}, [self.woori_b]),
            ({"bank": "우리", "store": "Coupang", "prefix": "941009", "suffix": "4682"}, [self.woori]),
        ]
        for payload, ids in strong:
            rows, confident = self.candidates(payload)
            self.assertEqual([row["id"] for row in rows], ids, payload)
            self.assertTrue(confident, payload)
            with core.tx() as conn:
                matched_id, note = core.card_match(conn, payload)
            self.assertEqual(matched_id, ids[0])
            self.assertEqual(note, CARD_NOTE)
        # A bare 3-digit suffix can appear at either end of the stored four digits.
        rows, confident = self.candidates({"bank": "우리", "prefix": "941009", "suffix": "468"})
        self.assertEqual([row["id"] for row in rows], [self.woori])
        self.assertTrue(confident)
        with core.tx() as conn:
            matched_id, note = core.card_match(conn, {"bank": "우리", "prefix": "941009", "suffix": "468"})
        self.assertEqual(matched_id, self.woori)
        self.assertEqual(note, CARD_NOTE)
        mismatch = {"bank": "우리", "store": "Coupang", "prefix": "94100912", "last4_pattern": "9999"}
        rows, confident = self.candidates(mismatch)
        self.assertEqual([row["id"] for row in rows], [self.woori])
        self.assertFalse(confident)
        with self.assertRaisesRegex(ValueError, "Karta tasdiqlanishi kerak:"):
            with core.tx() as conn:
                core.card_match(conn, mismatch)
        for payload, message in (
            (
                {"bank": "우리", "card_number": "94100912******4682"},
                "Karta niqobi tushunilmadi. /fix prefix | 123456 yoki /fix suffix | 1234",
            ),
            ({"bank": "우리", "card_number": "9410091212344682"}, "To‘liq karta raqamini yubormang."),
        ):
            with self.assertRaises(ValueError) as caught:
                self.candidates(payload)
            self.assertEqual(str(caught.exception), message)

    def test_receipt_validation_with_explicit_card(self):
        def purchase(conn, **overrides):
            payload = dict(
                store="Coupang",
                order_id="501",
                order_ids=["501"],
                date="2026-11-02",
                card_id=self.woori,
                recipient="Kim",
                address="서울 9",
                card_amount=1000,
                items=[dict(model="HP", qty=1, line_charge=1000)],
            )
            payload.update(overrides)
            return core.purchase(conn, payload)

        with core.tx() as conn:
            with self.assertRaises(ValueError) as caught:
                purchase(conn, items=[dict(model="노트북", qty=1, line_charge=1000)])
            self.assertIn("inglizchada kiriting", str(caught.exception))
        with core.tx() as conn:
            order_id = purchase(
                conn,
                store="Dyson",
                order_id="KCP123456789012",
                order_ids=["#KCP123456789012"],
                items=[dict(model="Dyson V15", qty=1, line_charge=1000)],
            )
            number = core.one(conn, "SELECT number FROM orders WHERE id=?", (order_id,))[0]
            self.assertEqual(number, "123456789012")
        with core.tx() as conn:
            with self.assertRaises(ValueError) as caught:
                purchase(
                    conn,
                    items=[
                        dict(model="HP", qty=1, line_charge=400),
                        dict(model="Dyson", qty=1, line_charge=500),
                    ],
                )
            self.assertEqual(str(caught.exception), "Mahsulot summalari karta to‘loviga teng emas.")


if __name__ == "__main__":
    unittest.main()
