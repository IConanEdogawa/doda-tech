import pathlib
import sqlite3
import tempfile
import unittest

import core
import workbook
from actions import run
from bot_v09 import Bot, sync_unified_workbook


class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = (core.ROOT, core.DB, workbook.PATH)
        core.ROOT = pathlib.Path(self.tmp.name)
        core.DB = core.ROOT / "test.db"
        workbook.PATH = core.ROOT / "test.xlsx"
        core.init()
        with core.tx() as c:
            self.g = core.group(c, "ETY GLOBAL", "Woori", "credit", 15000000, 5000000)
            self.k = core.add_card(c, self.g, "Ali", "94100912", "4682")
            self.g2 = core.group(c, "KORUZ HOLDING", "Hana", "debit", 0, 3000000)
            self.k2 = core.add_card(c, self.g2, "Ali", "12345678", "1234")

    def tearDown(self):
        core.ROOT, core.DB, workbook.PATH = self.old
        self.tmp.cleanup()

    def order(self, c, oid="101", card=None, dt="2026-11-01", charge=2000000, items=None, historical=False):
        return core.purchase(
            c,
            dict(
                store="Coupang",
                order_id=oid,
                order_ids=[oid],
                date=dt,
                card_id=card or self.k,
                recipient="Ali",
                address="서울 123",
                account=None,
                card_amount=charge,
                historical=historical,
                items=items or [dict(model="HP Victus", cpu="R7", qty=2, line_charge=charge)],
            ),
        )

    def test_mixed_order_charged_once(self):
        with core.tx() as c:
            self.order(
                c,
                items=[
                    dict(model="HP Victus", qty=1, line_charge=1200000),
                    dict(model="Dyson", qty=2, line_charge=800000),
                ],
            )
            self.assertEqual(core.status(c, self.g)["balance"], 7000000)
            self.assertEqual(len(core.inventory(c)), 2)
            self.assertEqual(core.one(c, "SELECT count(*) FROM bank_events")[0], 1)

    def test_identical_purchase_lines_are_grouped(self):
        items = [dict(model="HP Victus", cpu="R7", qty=1, line_charge=100) for _ in range(5)]
        with core.tx() as c:
            self.order(c, charge=500, items=items)
            lot = core.one(c, "SELECT qty,cost FROM lots")
            self.assertEqual(tuple(lot), (5, 500))
            self.assertEqual(core.one(c, "SELECT count(*) FROM lots")[0], 1)

    def test_connection_uses_wal_with_busy_timeout(self):
        with core.conn() as c:
            self.assertEqual(c.execute("PRAGMA journal_mode").fetchone()[0], "wal")
            self.assertEqual(c.execute("PRAGMA busy_timeout").fetchone()[0], 20000)

    def test_reader_can_query_during_uncommitted_write(self):
        with core.tx() as writer:
            writer.execute("INSERT INTO companies(name) VALUES(?)", ("Uncommitted",))
            reader = core.conn()
            try:
                self.assertGreater(reader.execute("SELECT COUNT(*) FROM companies").fetchone()[0], 0)
            finally:
                reader.close()

    def test_bot_sync_uses_unified_workbook(self):
        old_db = core.DB
        core.DB = core.ROOT / "doda_business_v100.db"
        try:
            core.init()
            path, count, errors = sync_unified_workbook(core.ROOT / "unified.xlsx")
            self.assertTrue(path.exists())
            self.assertEqual(count, 0)
            self.assertEqual(errors, [])
        finally:
            core.DB = old_db

    def test_duplicate_rollback(self):
        with core.tx() as c:
            self.order(c)
        with self.assertRaises(ValueError) as caught:
            with core.tx() as c:
                self.order(c)
        self.assertIn("allaqachon saqlangan", str(caught.exception))
        self.assertNotIn("UNIQUE constraint", str(caught.exception))
        with core.tx() as c:
            self.assertEqual(core.status(c, self.g)["balance"], 7000000)

    def test_refund_not_cancel(self):
        with core.tx() as c:
            o = self.order(c)
            l = core.inventory(c)[0]["id"]
            core.cancel(c, l, 1)
            self.assertEqual(core.status(c, self.g)["balance"], 7000000)
            core.refund(c, o, 1000000, "2026-11-03")
            self.assertEqual(core.status(c, self.g)["balance"], 6000000)
            self.assertEqual(core.one(c, "SELECT card FROM bank_events WHERE kind='refund'")[0], self.k)

    def test_debit_and_credit(self):
        with core.tx() as c:
            self.order(c, card=self.k2)
            self.assertEqual(core.status(c, self.g2)["balance"], 1000000)
            core.event(c, self.g2, "deposit", 500000, "2026-11-02")
            self.assertEqual(core.status(c, self.g2)["balance"], 1500000)
            core.event(c, self.g, "payment", 1000000, "2026-11-02")
            self.assertEqual(core.status(c, self.g)["balance"], 4000000)

    def test_mask_position(self):
        with core.tx() as c:
            self.assertEqual(core.match_card(c, {"bank": "우리", "prefix": "941009", "last4_pattern": "468*"}), self.k)

    def test_fifo_and_transfer(self):
        with core.tx() as c:
            self.order(c)
            self.order(c, "102", card=self.k2, dt="2026-11-02")
            ls = core.inventory(c)
            for r in ls:
                core.pick(c, r["id"], 2)
            s = core.sale(c, "Abu", "HP Victus", 3, "850", "2026-11-03")
            self.assertEqual([r["available"] for r in core.inventory(c)], [0, 1])
            self.assertEqual(core.customer_balance(c, core.customer(c, "Abu")), 255000)
            core.customer_pay(c, "Abu", "1000", "2026-11-04")
            core.transfer(c, s, 1, "Ilyos", "870", "2026-11-05")
            self.assertEqual(core.customer_balance(c, core.customer(c, "Abu")), 70000)
            self.assertEqual(core.customer_balance(c, core.customer(c, "Ilyos")), 87000)
            self.assertEqual([r["available"] for r in core.inventory(c)], [0, 1])
            core.sale_return(c, s, 1)
            self.assertEqual(sum(r["available"] for r in core.inventory(c)), 2)

    def test_historical_no_debt(self):
        with core.tx() as c:
            self.order(c, historical=True)
            self.assertEqual(core.status(c, self.g)["balance"], 5000000)

    def test_unknown_account_and_missing(self):
        with core.tx() as c:
            self.order(c)
            self.assertEqual(core.one(c, "SELECT account FROM profiles")[0], "")

    def test_staff_expense(self):
        with core.tx() as c:
            core.expense(c, "ETY GLOBAL", "Ali", "Benzin", 70000, "personal", "2026-11-01")
            core.reimburse(c, "ETY GLOBAL", "Ali", 20000, "2026-11-30")
            self.assertEqual(core.employee_balance(c, 1, "Ali"), 50000)
            self.assertEqual(core.employee_balance(c, 2, "Ali"), 0)

    def test_xlsx_idempotency(self):
        w = workbook.initial()
        s = w[workbook.INPUT["company"]]
        s.cell(2, 1, "NEW CO")
        self.assertEqual(workbook.process(w)[0], 1)
        self.assertEqual(workbook.process(w)[0], 0)
        s.cell(2, 1, "CHANGED")
        self.assertIn("o‘zgargan", workbook.process(w)[1][0])
        workbook.refresh(w)
        workbook.save(w, workbook.PATH)
        self.assertTrue(workbook.PATH.exists())

    def test_mixed_ids_rejected(self):
        with self.assertRaises(ValueError):
            with core.tx() as c:
                core.purchase(c, {"store": "Coupang", "order_id": "100", "order_ids": ["100", "101"]})

    def test_missing_price_rolls_back(self):
        with self.assertRaises(ValueError):
            with core.tx() as c:
                self.order(c, items=[dict(model="HP", qty=1), dict(model="Dyson", qty=1)])
        with core.tx() as c:
            self.assertEqual(core.one(c, "SELECT count(*) FROM orders")[0], 0)

    def test_staff_cannot_download_admin_workbook(self):
        class Fake:
            def send(self, *a):
                pass

            def document(self, *a):
                raise AssertionError("Leaked admin workbook")

        with core.tx() as c:
            run(c, "staff", ["2", "Ali", "excel"])
        b = Bot(Fake(), 1)
        with self.assertRaises(ValueError):
            b.handle(
                {"update_id": 1, "message": {"from": {"id": 2}, "chat": {"id": 2, "type": "private"}, "text": "/excel"}}
            )

    def test_backup(self):
        f = core.backup()
        self.assertTrue(f.exists())
        c = sqlite3.connect(f)
        self.assertEqual(c.execute("PRAGMA integrity_check").fetchone()[0], "ok")
        c.close()


if __name__ == "__main__":
    unittest.main()
