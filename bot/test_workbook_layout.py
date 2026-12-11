"""Pin the workbook export: sheet order and the header row of every sheet."""

import json
import pathlib
import tempfile
import unittest

import core
import workbook

GOLDEN = pathlib.Path(__file__).with_name("testdata") / "workbook_sheets.json"


def layout():
    tmp = tempfile.TemporaryDirectory()
    old = (core.ROOT, core.DB, workbook.PATH)
    core.ROOT = pathlib.Path(tmp.name)
    core.DB = core.ROOT / "test.db"
    workbook.PATH = core.ROOT / "test.xlsx"
    try:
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
                    date="2026-11-01",
                    card_id=card,
                    recipient="Ali",
                    address="서울 123",
                    card_amount=2000000,
                    items=[dict(model="HP Victus", cpu="R7", qty=2, line_charge=2000000)],
                ),
            )
        book = workbook.initial()
        initial = [
            {"title": sheet.title, "headers": [sheet.cell(1, col).value for col in range(1, sheet.max_column + 1)]}
            for sheet in book.worksheets
        ]
        workbook.refresh(book)
        refreshed = [
            {"title": sheet.title, "headers": [sheet.cell(1, col).value for col in range(1, sheet.max_column + 1)]}
            for sheet in book.worksheets
        ]
        return {"initial": initial, "refresh": refreshed}
    finally:
        core.ROOT, core.DB, workbook.PATH = old
        tmp.cleanup()


class WorkbookLayout(unittest.TestCase):
    def test_sheet_names_and_headers(self):
        self.assertEqual(layout(), json.loads(GOLDEN.read_text(encoding="utf-8")))


if __name__ == "__main__":
    unittest.main()
