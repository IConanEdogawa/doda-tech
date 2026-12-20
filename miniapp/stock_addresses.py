"""Saved warehouse delivery addresses and masked-receipt matching."""

import re
from urllib.parse import quote

import core

MASK_CHARS = re.compile(r"[*＊•●×xX·]+")
SPACE = re.compile(r"\s+")


def init(c):
    core.ensure_schema(c)


def _has_table(c):
    return bool(c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_addresses'").fetchone())


def _clean(value, limit=500):
    text = SPACE.sub(" ", str(value or "").strip())
    if len(text) > limit:
        raise ValueError("Manzil juda uzun.")
    return text


def list_addresses(c):
    if not _has_table(c):
        return []
    return [
        dict(row)
        for row in core.rows(
            c, "SELECT id,label,address,postcode,note,created_at FROM stock_addresses ORDER BY id DESC"
        )
    ]


def add(c, args):
    init(c)
    label, address, postcode, note = (args + ["", "", "", ""])[:4]
    address = _clean(address)
    if not address:
        raise ValueError("Manzilni yozing.")
    postcode = _clean(postcode, 10)
    if postcode and not re.fullmatch(r"\d{5}", postcode):
        raise ValueError("Pochta indeksi 5 raqam bo‘lsin.")
    if not postcode:
        found = re.search(r"\((\d{5})\)", address)
        postcode = found.group(1) if found else ""
    return core.insert(
        c,
        "INSERT INTO stock_addresses(label,address,postcode,note,created_at) VALUES(?,?,?,?,?)",
        (_clean(label, 120), address, postcode, _clean(note, 300), core.now()),
    )


def edit(c, args):
    init(c)
    raw_id, label, address, postcode, note = (args + ["", "", "", "", ""])[:5]
    row_id = core.num(raw_id)
    core.one(c, "SELECT id FROM stock_addresses WHERE id=?", (row_id,))
    address = _clean(address)
    if not address:
        raise ValueError("Manzilni yozing.")
    postcode = _clean(postcode, 10)
    if postcode and not re.fullmatch(r"\d{5}", postcode):
        raise ValueError("Pochta indeksi 5 raqam bo‘lsin.")
    c.execute(
        "UPDATE stock_addresses SET label=?,address=?,postcode=?,note=? WHERE id=?",
        (_clean(label, 120), address, postcode, _clean(note, 300), row_id),
    )
    return row_id


def delete(c, args):
    init(c)
    row_id = core.num(args[0])
    core.one(c, "SELECT id FROM stock_addresses WHERE id=?", (row_id,))
    c.execute("DELETE FROM stock_addresses WHERE id=?", (row_id,))
    return row_id


def visible_text(value):
    text = MASK_CHARS.sub(" ", str(value or ""))
    text = text.replace("(", " ").replace(")", " ")
    return SPACE.sub(" ", text).strip()


def zip_of(address, postcode=""):
    code = str(postcode or "").strip()
    if re.fullmatch(r"\d{5}", code):
        return code
    found = re.search(r"\((\d{5})\)", str(address or ""))
    if found:
        return found.group(1)
    found = re.search(r"\b(\d{5})\b", str(address or ""))
    return found.group(1) if found else ""


def _tokens(value):
    return [part for part in visible_text(value).casefold().split(" ") if len(part) >= 2]


def match_saved(c, address, postcode=""):
    """Return the unique saved address that fits a masked receipt address, if any."""
    zip_code = zip_of(address, postcode)
    visible = [token for token in _tokens(address) if token != zip_code]
    if not zip_code and not visible:
        return None
    candidates = []
    for row in list_addresses(c):
        saved_zip = zip_of(row["address"], row["postcode"])
        if zip_code and saved_zip and zip_code != saved_zip:
            continue
        saved_text = visible_text(row["address"]).casefold()
        saved_tokens = [token for token in _tokens(row["address"]) if token != saved_zip]
        if visible and not all(token in saved_text for token in visible):
            continue
        if saved_tokens and visible and not any(token in visible for token in saved_tokens if len(token) >= 2):
            continue
        if zip_code and not saved_zip:
            continue
        candidates.append(row)
    if len(candidates) == 1:
        return candidates[0]
    if zip_code:
        zipped = [row for row in candidates if zip_of(row["address"], row["postcode"]) == zip_code]
        if len(zipped) == 1:
            return zipped[0]
    return None


def map_query(address, postcode="", matched=None):
    if matched and matched.get("address"):
        full = matched["address"]
        zip_code = zip_of(full, matched.get("postcode") or "")
        return SPACE.sub(" ", f"{zip_code} {visible_text(full)}").strip()
    zip_code = zip_of(address, postcode)
    street = visible_text(address)
    return SPACE.sub(" ", f"{zip_code} {street}").strip()


def map_links(query):
    encoded = quote(query or "", safe="")
    if not encoded:
        return {"naver": "", "kakao": ""}
    return {
        "naver": "https://map.naver.com/p/search/" + encoded,
        "kakao": "https://map.kakao.com/?q=" + encoded,
    }


def enrich_pickup(c, item):
    address = item.get("address") or ""
    postcode = item.get("postcode") or ""
    matched = match_saved(c, address, postcode)
    query = map_query(address, postcode, matched)
    links = map_links(query)
    item["map_query"] = query
    item["map_naver"] = links["naver"]
    item["map_kakao"] = links["kakao"]
    item["matched_address"] = matched["address"] if matched else ""
    item["matched_label"] = matched["label"] if matched else ""
    return item


def enrich_pickups(c, items):
    return [enrich_pickup(c, dict(item)) for item in items]
