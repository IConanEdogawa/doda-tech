"""Pin current bot-core behavior before the readability refactor.

These checks cover receipt validation, card matching, and the money/date helpers.
They describe what the code does today, including edge cases.
"""

import pathlib
import tempfile
import unittest
from unittest.mock import patch

import analytics
import bot_v09
import core
from actions import SPEC

CARD_NOTE = "Karta: ko‘rinadigan raqamlar bo‘yicha mos."


class Behavior(unittest.TestCase):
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

    def matched(self, payload):
        with core.tx() as conn:
            return core.card_match(conn, payload)

    def test_money_helper(self):
        self.assertEqual(core.money("10"), 1000)
        self.assertEqual(core.money("$1,234.50"), 123450)
        self.assertEqual(core.money("10.5"), 1050)
        self.assertEqual(core.money(" 850 "), 85000)
        self.assertEqual(core.money("10.10"), 1010)
        self.assertEqual(core.usd(85000), "$850.00")
        self.assertEqual(core.won(2000000), "₩2,000,000")
        for bad in ("0", "-1", "1.001", "nope", ""):
            with self.assertRaises(ValueError) as caught:
                core.money(bad)
            self.assertEqual(str(caught.exception), "USD narx xato.")

    def test_date_helpers(self):
        self.assertEqual(core.day("2026-11-01T15:04:05+09:00"), "2026-11-01")
        cases = {
            "2026-11-01": ("2026-11-01", "2026-11-01"),
            "2026/11/01": ("2026-11-01", "2026-11-01"),
            "2026-11-01T15:04": ("2026-11-01T15:04+09:00", "2026-11-01 15:04"),
            "2026-11-01 15:04:05": ("2026-11-01T15:04:05+09:00", "2026-11-01 15:04:05"),
            "2026-11-01T06:04:05Z": ("2026-11-01T15:04:05+09:00", "2026-11-01 15:04:05"),
            "2026-11-01T15:04:05+09:00": ("2026-11-01T15:04:05+09:00", "2026-11-01 15:04:05"),
        }
        for raw, (stored, shown) in cases.items():
            self.assertEqual(core.purchase_date(raw), stored)
            self.assertEqual(core.purchase_display(raw), shown)
        for bad in ("bad", "", "2026-13-01", "2026-11"):
            with self.assertRaises(ValueError) as caught:
                core.purchase_date(bad)
            self.assertEqual(str(caught.exception), "Xarid sanasi yoki vaqti noto‘g‘ri.")

    def test_bank_and_store_aliases(self):
        self.assertEqual(core.bank("외환카드"), "hana")
        self.assertEqual(core.bank("KEB Hana"), "hana")
        self.assertEqual(core.store("쿠팡"), "Coupang")
        self.assertEqual(core.store("다이슨코리아(유)"), "Dyson")
        self.assertEqual(core.store("11번가"), "11st")

    def test_history_without_legacy_file(self):
        with patch.object(analytics, "LEGACY", pathlib.Path(self.tmp.name) / "missing.json"):
            with core.tx() as conn:
                self.assertEqual(list(analytics.history(conn)), [])

    def test_receipt_contact_fields(self):
        self.assertEqual(core.phone_mask("01012344434"), "010****4434")
        self.assertEqual(core.phone_mask("010****4434"), "010****4434")
        self.assertEqual(core.phone_mask(""), "")
        self.assertEqual(core.phone_mask(None), "")
        with self.assertRaises(ValueError) as caught:
            core.phone_mask("01112344434")
        self.assertEqual(
            str(caught.exception),
            "Telefon: 010****4434 kabi ko‘rinadigan raqamlarni yozing.",
        )
        self.assertEqual(core.postal("06236", "(06236) 서울 1"), "06236")
        self.assertEqual(core.postal("", "(06236) 서울 1"), "06236")
        self.assertEqual(core.postal(None, "서울 1"), "")
        with self.assertRaises(ValueError):
            core.postal("06237", "(06236) 서울 1")

    def test_card_mask_matching(self):
        # Visible-digit rules around core.card_candidates (mask assembly).
        strong = [
            ({"bank": "우리", "prefix": "941009", "last4_pattern": "468*"}, self.woori),
            ({"bank": "우리", "card_number": "94100912****4682"}, self.woori),
            ({"bank": "우리", "prefix": "94100912", "suffix": "4682"}, self.woori),
            ({"bank": "우리", "prefix": "941009", "suffix": "468"}, self.woori),
            ({"bank": "우리", "prefix": "941061", "last4_pattern": "206*"}, self.woori_b),
            ({"bank": "hana", "prefix": "123456", "suffix": "1234"}, self.hana),
            ({"bank": "우리", "prefix": "9410", "last4_pattern": "4682"}, self.woori),
            ({"bank": "우리", "card_number": "9410-0912-****-4682"}, self.woori),
            ({"bank": "우리", "prefix": "9410091*", "suffix": "4682"}, self.woori),
            ({"bank": "우리", "card_number": "941061******206*"}, self.woori_b),
        ]
        for payload, card_id in strong:
            rows, confident = self.candidates(payload)
            self.assertEqual([row["id"] for row in rows], [card_id], payload)
            self.assertTrue(confident, payload)
            matched_id, note = self.matched(payload)
            self.assertEqual(matched_id, card_id)
            self.assertEqual(note, CARD_NOTE)
        for payload, message in (
            ({"bank": "우리", "card_number": "94100912******4682"}, "Karta raqami yetishmaydi."),
            ({"bank": "우리", "card_number": "9410091212344682"}, "To‘liq karta raqamini yubormang."),
        ):
            with self.assertRaises(ValueError) as caught:
                self.candidates(payload)
            self.assertEqual(str(caught.exception), message)
        ambiguous = {"bank": "우리", "store": "Coupang", "prefix": "94100912", "last4_pattern": "9999"}
        rows, confident = self.candidates(ambiguous)
        self.assertEqual([row["id"] for row in rows], [self.woori, self.woori_b])
        self.assertFalse(confident)
        with self.assertRaises(ValueError) as caught:
            self.matched(ambiguous)
        self.assertIn("Karta tasdiqlanishi kerak:", str(caught.exception))
        self.assertIn(f"ID {self.woori}:", str(caught.exception))
        self.assertIn(f"ID {self.woori_b}:", str(caught.exception))

    def purchase(self, conn, hashes=(), **overrides):
        payload = dict(
            store="Coupang",
            order_id="501",
            order_ids=["501"],
            date="2026-11-02",
            card_id=self.woori,
            recipient="Kim",
            address="서울 9",
            account=None,
            card_amount=1000,
            historical=False,
            items=[dict(model="HP", qty=1, line_charge=1000)],
        )
        payload.update(overrides)
        return core.purchase(conn, payload, hashes)

    def test_receipt_validation(self):
        with core.tx() as conn:
            with self.assertRaises(ValueError) as caught:
                self.purchase(
                    conn,
                    items=[dict(model="노트북", qty=1, line_charge=1000)],
                )
            self.assertEqual(
                str(caught.exception),
                "Model/parametrni inglizchada kiriting: /fix items | JSON. Noma’lum parametrni bo‘sh qoldiring.",
            )
        with core.tx() as conn:
            with self.assertRaises(ValueError) as caught:
                self.purchase(
                    conn,
                    items=[
                        dict(model="HP", qty=1, line_charge=400),
                        dict(model="Dyson", qty=1, line_charge=500),
                    ],
                )
            self.assertEqual(str(caught.exception), "Mahsulot summalari karta to‘loviga teng emas.")
        with core.tx() as conn:
            order_id = self.purchase(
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
                self.purchase(
                    conn,
                    store="Dyson",
                    order_id="#123456789012",
                    order_ids=["KCP123456789012"],
                    items=[dict(model="Dyson V15", qty=1, line_charge=1000)],
                )
            self.assertEqual(str(caught.exception), "Takroriy Dyson buyurtmasi.")
        with core.tx() as conn:
            self.purchase(conn, order_id="hash-1", order_ids=["hash-1"], hashes=())
        with core.tx() as conn:
            self.purchase(conn, order_id="hash-2", order_ids=["hash-2"], hashes=("abc",))
        with self.assertRaises(ValueError) as caught:
            with core.tx() as conn:
                self.purchase(conn, order_id="hash-3", order_ids=["hash-3"], hashes=("abc",))
        self.assertEqual(str(caught.exception), "Takroriy chek.")
        translated = core.english_product("model", "다이슨")
        self.assertEqual(translated, "Dyson")

    def test_spec_sheet_merge(self):
        merged, receipt_hashes, notes = bot_v09.prepare_purchase_images(
            {
                "items": [
                    {
                        "model": "HP Victus 15-fa2710TX",
                        "cpu": "Core i5 13th Gen",
                        "ram": "8 GB",
                        "gpu": None,
                        "ssd": None,
                    }
                ],
                "specs": [
                    {
                        "model": "15-fa2710TX",
                        "cpu": "i5-13420H",
                        "ram": "8GB DDR4",
                        "gpu": "RTX 3050 6GB",
                        "ssd": "512GB",
                    }
                ],
                "spec_only_image_indices": [2],
            },
            ["h1", "h2"],
        )
        item = merged["items"][0]
        self.assertEqual(item["cpu"], "i5-13420H")
        self.assertEqual(item["ram"], "8GB DDR4")
        self.assertEqual(item["gpu"], "RTX 3050 6GB")
        self.assertEqual(item["ssd"], "512GB")
        self.assertEqual(receipt_hashes, ["h1"])
        self.assertEqual(notes, [])
        kept, _, conflict_notes = bot_v09.prepare_purchase_images(
            {
                "items": [{"model": "HP Victus 15-fa2710TX", "cpu": "i7-12700H", "ram": "16GB"}],
                "specs": [{"model": "15-fa2710TX", "cpu": "i5-13420H", "ram": "8GB"}],
                "spec_only_image_indices": [],
            },
            ["h1"],
        )
        self.assertEqual(kept["items"][0]["cpu"], "i7-12700H")
        self.assertEqual(kept["items"][0]["ram"], "16GB")
        self.assertEqual(
            conflict_notes,
            [
                "HP Victus 15-fa2710TX: CPU farq qiladi, chekdagi qiymat saqlandi.",
                "HP Victus 15-fa2710TX: RAM farq qiladi, chekdagi qiymat saqlandi.",
            ],
        )
        with self.assertRaises(ValueError) as caught:
            bot_v09.prepare_purchase_images(
                {"items": [{"model": "A"}], "specs": [], "spec_only_image_indices": [1]},
                ["only"],
            )
        self.assertEqual(str(caught.exception), "Kamida bitta buyurtma cheki kerak.")

    def test_command_lists_unchanged(self):
        self.assertEqual(
            sorted(SPEC),
            [
                "accountowner",
                "arrive",
                "bank",
                "cancel",
                "card",
                "cardrefund",
                "company",
                "companypay",
                "customerpay",
                "deposit",
                "expense",
                "pay",
                "pick",
                "profile",
                "purchase",
                "reimburse",
                "sale",
                "salelot",
                "salereturn",
                "serial",
                "staff",
                "transfer",
            ],
        )
        self.assertEqual(
            bot_v09.MENU,
            [
                ("📸 Yangi xarid", "purchase"),
                ("📦 Ombor", "stock"),
                ("🚚 Yuklarni olish", "pickup"),
                ("💵 Sotuvlar", "sale"),
                ("💳 Bank kartalari", "cards"),
                ("🏢 Kompaniyalar", "admin"),
                ("💸 Xarajatlar", "expenses"),
                ("👥 Mijozlar", "customers"),
                ("🔍 Mahsulot qidirish", "history"),
                ("📊 Hisobotlar", "reports"),
                ("📗 Excel", "excel"),
                ("👤 Xodimlar", "admin"),
                ("🔔 Ogohlantirishlar", "admin"),
                ("⚙️ Sozlamalar", "admin"),
            ],
        )
        self.assertEqual(
            core.RIGHTS,
            [
                "purchase",
                "sale",
                "stock",
                "pickup",
                "buyers",
                "cards",
                "payments",
                "expenses",
                "reports",
                "excel",
                "returns",
                "history",
                "customers",
            ],
        )


if __name__ == "__main__":
    unittest.main()
