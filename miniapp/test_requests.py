"""Mini-app action idempotency on a database prepared only by core.ensure_schema."""

import os
import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
TMP = pathlib.Path(tempfile.mkdtemp(prefix="doda-miniapp-requests-"))
os.environ["DODA_DATA"] = str(TMP)
os.environ["TELEGRAM_BOT_TOKEN"] = "123456789:AA_dummy_token_for_tests"
os.environ["ADMIN_ID"] = "100"
sys.path.insert(0, str(ROOT / "bot"))
sys.path.insert(0, str(ROOT / "miniapp"))

import core  # noqa: E402

import miniapp  # noqa: E402

ADMIN = {"id": 100, "first_name": "Admin"}
REQUEST = "0f8fad5b-d9cb-469f-a165-70867728950e"


class MiniappRequests(unittest.TestCase):
    def setUp(self):
        if core.DB.exists():
            core.DB.unlink()
        # Base tables only, as if core.init() never ran; mini-app startup then calls ensure_schema.
        connection = core.conn()
        try:
            connection.executescript(core.SCHEMA)
            connection.execute("DROP TABLE IF EXISTS miniapp_requests")
            connection.executemany("INSERT OR IGNORE INTO companies(name) VALUES(?)", [(x,) for x in core.COMPANIES])
            core.ensure_schema(connection)
            connection.commit()
        finally:
            connection.close()

    def act(self, command, args, request_id=REQUEST):
        with core.tx() as connection:
            return miniapp.action(connection, ADMIN, command, args, request_id)

    def expense_count(self):
        with core.tx() as connection:
            return connection.execute("SELECT COUNT(*) FROM expenses").fetchone()[0]

    def test_request_id_retry_and_conflict(self):
        args = ["ETY GLOBAL", "Ali", "Benzin", "70000", "personal", "2026-11-01"]
        self.assertEqual(self.act("expense", args), {"saved": True, "id": 1})
        self.assertEqual(self.act("expense", args), {"saved": True, "duplicate": True})
        self.assertEqual(self.expense_count(), 1)
        for command, changed in (
            ("expense", ["ETY GLOBAL", "Ali", "Benzin", "80000", "personal", "2026-11-01"]),
            ("reimburse", ["ETY GLOBAL", "Ali", "70000", "2026-11-01"]),
        ):
            with self.assertRaises(ValueError) as caught:
                self.act(command, changed)
            self.assertEqual(str(caught.exception), "Amal ID boshqa ma’lumot bilan ishlatilgan. Yangi ID yarating.")
        self.assertEqual(self.expense_count(), 1)
        self.assertEqual(self.act("expense", args), {"saved": True, "duplicate": True})


if __name__ == "__main__":
    unittest.main()
