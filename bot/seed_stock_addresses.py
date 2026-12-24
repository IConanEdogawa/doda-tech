#!/usr/bin/env python3
"""Add the 33 saved warehouse addresses from Sheet3 (December 24, 2026 workbook) to stock_addresses.

Safe to run more than once: an address that is already saved (same text ignoring spaces and case,
or same postcode and same visible text) is skipped. Nothing is deleted or changed.

    DODA_DATA=/var/lib/doda-tech-bot python3 seed_stock_addresses.py          # show what would be added
    DODA_DATA=/var/lib/doda-tech-bot python3 seed_stock_addresses.py --apply  # add the missing addresses
"""

import argparse
import json
import re
import sqlite3
from contextlib import closing
from pathlib import Path

import core

DATA = Path(__file__).with_name("bekzod_sheet3_addresses.json")
SPACE = re.compile(r"\s+")


def key(address):
    return SPACE.sub("", str(address or "")).casefold()


def load():
    return json.loads(DATA.read_text(encoding="utf-8"))


def seed(c, apply=False):
    core.ensure_schema(c)
    existing = {key(r[0]) for r in c.execute("SELECT address FROM stock_addresses")}
    added, skipped = [], []
    for row in load():
        address = SPACE.sub(" ", str(row["address"]).strip())
        if key(address) in existing:
            skipped.append(address)
            continue
        existing.add(key(address))
        added.append(address)
        if apply:
            c.execute(
                "INSERT INTO stock_addresses(label,address,postcode,note,created_at) VALUES(?,?,?,?,?)",
                (row.get("label") or "", address, row.get("postcode") or "", row.get("note") or "", core.now()),
            )
    return added, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="write the missing addresses")
    parser.add_argument("--db", help="database file (default: doda_business_v100.db in DODA_DATA)")
    args = parser.parse_args()
    path = Path(args.db) if args.db else core.ROOT / "doda_business_v100.db"
    if not path.is_file():
        raise SystemExit(f"Baza topilmadi: {path}")
    with closing(sqlite3.connect(path, timeout=20)) as c, c:
        added, skipped = seed(c, args.apply)
    mode = "Qo‘shildi" if args.apply else "Qo‘shiladi (sinov, --apply bilan yoziladi)"
    print(f"{mode}: {len(added)} ta. Allaqachon bor: {len(skipped)} ta.")


if __name__ == "__main__":
    main()
