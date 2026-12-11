"""Pin the editable-sheet headers used by the Excel write-back path."""

import json
import pathlib
import unittest

import editable_workbook as editable

GOLDEN = pathlib.Path(__file__).with_name("testdata") / "edit_headers.json"


class EditLayout(unittest.TestCase):
    def test_headers_and_sheet_titles(self):
        got = [{"title": spec[0], "headers": editable.headers(spec)} for spec in editable.SPECS]
        self.assertEqual(got, json.loads(GOLDEN.read_text(encoding="utf-8")))


if __name__ == "__main__":
    unittest.main()
