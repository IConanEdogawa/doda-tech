"""Sale receipt image (DODA TECH / SOTUV CHEKI). Public customer figures only: no cost or profit."""

import io
from pathlib import Path

import core
import customer_v2
from PIL import Image, ImageDraw, ImageFont

FONTS = [
    Path("/usr/share/fonts/truetype/liberation"),
    Path("/usr/share/fonts/truetype/dejavu"),
]
NAMES = [("LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf"), ("DejaVuSans.ttf", "DejaVuSans-Bold.ttf")]

NAVY = "#0F172A"
BLUE = "#2F6BFF"
INK = "#16213A"
MUTED = "#8A94A6"
LINE = "#E3E8F0"
PAGE = "#EEF2F7"
ROW = "#F6F8FB"
BOX = "#F2F7FF"
BOX_LINE = "#CFE0FF"


def font(n, bold=False):
    for folder, (regular, heavy) in zip(FONTS, NAMES):
        path = folder / (heavy if bold else regular)
        if path.is_file():
            return ImageFont.truetype(str(path), n)
    try:
        return ImageFont.load_default(n)
    except TypeError:
        return ImageFont.load_default()


def money(cents):
    cents = int(cents or 0)
    return ("-" if cents < 0 else "") + f"${abs(cents) // 100:,}.{abs(cents) % 100:02d}"


def date_text(dt):
    s = str(dt or "")
    if len(s) >= 10 and s[4] == "-" and s[7] == "-":
        return f"{s[8:10]}.{s[5:7]}.{s[0:4]}" + (" · " + s[11:16] if len(s) >= 16 else "")
    return s


def purchase_info(c, sid):
    """Purchase facts behind one sale line: Coupang account, delivery address, order, store, date, company."""
    rows = c.execute(
        """SELECT a.qty-a.returned qty, o.number, o.store, o.dt purchase_dt, p.account, p.recipient, p.address,
        p.phone, p.postcode, co.name company, l.cpu, l.ram, l.ssd, l.display
        FROM allocations a JOIN lots l ON l.id=a.lot JOIN orders o ON o.id=l.order_id
        JOIN profiles p ON p.id=o.profile JOIN cards k ON k.id=o.card JOIN banks b ON b.id=k.bank_id
        JOIN companies co ON co.id=b.company WHERE a.sale=? ORDER BY a.id""",
        (sid,),
    ).fetchall()

    def joined(key):
        seen = []
        for r in rows:
            value = str(r[key] or "").strip()
            if value and value not in seen:
                seen.append(value)
        return "; ".join(seen)

    specs = []
    for r in rows:
        text = " · ".join(str(r[k]).strip() for k in ("cpu", "ram", "ssd", "display") if str(r[k] or "").strip())
        if text and text not in specs:
            specs.append(text)
    return {
        # profiles.account is no longer filled (legacy login ignored); the stored buyer/ID owner is recipient.
        "account": joined("account") or joined("recipient"),
        "recipient": joined("recipient"),
        "address": joined("address"),
        "phone": joined("phone"),
        "postcode": joined("postcode"),
        "order_number": joined("number"),
        "store": joined("store"),
        "purchase_dt": joined("purchase_dt")[:10] if len(rows) == 1 else joined("purchase_dt"),
        "company": joined("company"),
        "specs": "; ".join(specs),
    }


def _int(value, label):
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise ValueError(label + " topilmadi.") from None
    if n <= 0:
        raise ValueError(label + " topilmadi.")
    return n


def receipt_data(c, batch=None, sale=None):
    """Build receipt figures for one cart sale (batch) or one sale row."""
    if batch not in (None, ""):
        batch = _int(batch, "Sotuv")
        row = c.execute(
            "SELECT b.id,b.dt,k.id customer,k.name FROM export_batches b JOIN customers k ON k.id=b.customer WHERE b.id=?",
            (batch,),
        ).fetchone()
        if not row:
            raise ValueError("Sotuv topilmadi.")
        sale_ids = [r[0] for r in c.execute("SELECT sale FROM export_lines WHERE batch=? ORDER BY sale", (batch,))]
        number = batch
    else:
        sale = _int(sale, "Sotuv")
        linked = c.execute("SELECT batch FROM export_lines WHERE sale=?", (sale,)).fetchone()
        if linked:
            return receipt_data(c, batch=linked[0])
        row = c.execute(
            "SELECT s.id,s.dt,k.id customer,k.name FROM sales s JOIN customers k ON k.id=s.customer WHERE s.id=?",
            (sale,),
        ).fetchone()
        if not row:
            raise ValueError("Sotuv topilmadi.")
        sale_ids = [sale]
        number = sale
    if not sale_ids:
        raise ValueError("Sotuv topilmadi.")
    schedule = {x["sale_id"]: x for x in customer_v2.item_debt_schedule(c, row["customer"])}
    items = []
    for sid in sale_ids:
        s = c.execute("SELECT id,model,qty,usd_cents,dt FROM sales WHERE id=?", (sid,)).fetchone()
        if not s:
            continue
        qty = int(s["qty"])
        price = int(s["usd_cents"])
        line_total = core.line_amount(c, sid, qty, qty, price)
        paid = int(schedule[sid]["paid_usd_cents"]) if sid in schedule else 0
        items.append(
            {
                "sale": sid,
                "model": core.english_product("model", s["model"]),
                "qty": qty,
                "price": price,
                "total": line_total,
                "paid": min(paid, line_total),
                **purchase_info(c, sid),
            }
        )
    total = sum(x["total"] for x in items)
    paid = sum(x["paid"] for x in items)
    dt = str(row["dt"] or "")
    return {
        "number": f"{dt[0:4]}-{dt[5:7]}{dt[8:10]}-{int(number):02d}",
        "dt": dt,
        "name": row["name"],
        "items": items,
        "total": total,
        "paid": paid,
        "debt": max(0, total - paid),
    }


def render(d):
    W = 860
    pad = 36
    left = 76
    right = W - 76
    items = d["items"]
    row_h = 92
    top = 30
    header_h = 190
    body_top = top + header_h
    y_items = body_top + 190
    box_top = y_items + row_h * len(items) + 40
    box_h = 200
    foot_top = box_top + box_h + 34
    card_bottom = foot_top + 96
    H = card_bottom + 30

    im = Image.new("RGB", (W, H), PAGE)
    dr = ImageDraw.Draw(im)
    dr.rounded_rectangle((pad, top, W - pad, card_bottom), radius=34, fill="white")
    dr.rounded_rectangle((pad, top, W - pad, body_top + 34), radius=34, fill=NAVY)
    dr.rectangle((pad, body_top, W - pad, body_top + 34), fill=NAVY)
    dr.rectangle((pad, body_top + 28, W - pad, body_top + 34), fill=BLUE)

    def txt(x, y, t, f, fill=INK, anchor="la"):
        dr.text((x, y), str(t), font=f, fill=fill, anchor=anchor)

    def fit(t, f, width):
        t = str(t)
        while t and f.getlength(t) > width:
            t = t[:-2].rstrip() + "…" if len(t) > 2 else ""
        return t

    dr.rounded_rectangle((left, top + 50, left + 70, top + 120), radius=20, fill=BLUE)
    txt(left + 35, top + 85, "DT", font(30, True), "white", "mm")
    txt(left + 92, top + 48, "DODA TECH", font(40, True), "white")
    txt(left + 92, top + 100, "SOTUV CHEKI", font(22, True), "#7FA6FF")
    txt(right, top + 56, "Chek #" + d["number"], font(24, True), "white", "ra")
    txt(right, top + 100, date_text(d["dt"]), font(22), "#AEB9CC", "ra")

    y = body_top + 62
    txt(left, y, "MIJOZ", font(19, True), MUTED)
    txt(left, y + 30, fit(d["name"], font(38, True), 420), font(38, True))
    if d["debt"] <= 0:
        label, fg, bg = "To‘langan", "#15803D", "#DCFCE7"
    elif d["paid"] > 0:
        label, fg, bg = "Qisman to‘langan", "#B45309", "#FEF3C7"
    else:
        label, fg, bg = "To‘lanmagan", "#B91C1C", "#FEE2E2"
    bf = font(22, True)
    bw = bf.getlength(label) + 44
    dr.rounded_rectangle((right - bw, y + 22, right, y + 70), radius=24, fill=bg)
    txt(right - bw / 2, y + 46, label, bf, fg, "mm")

    y = y_items - 62
    dr.line((left, y + 36, right, y + 36), fill=LINE, width=2)
    txt(left, y, "MAHSULOT", font(19, True), MUTED)
    txt(right, y, "SUMMA", font(19, True), MUTED, "ra")

    y = y_items
    for i, it in enumerate(items):
        if i % 2 == 1:
            dr.rounded_rectangle((left - 18, y, right + 18, y + row_h - 6), radius=14, fill=ROW)
        txt(left, y + 16, fit(it["model"], font(27, True), right - left - 200), font(27, True))
        txt(left, y + 52, f"{it['qty']} dona × {money(it['price'])}", font(21), MUTED)
        txt(right, y + 30, money(it["total"]), font(28, True), INK, "ra")
        y += row_h

    for x in range(left, right, 16):
        dr.line((x, y + 8, min(x + 8, right), y + 8), fill="#C9D2DF", width=2)

    dr.rounded_rectangle(
        (left - 18, box_top, right + 18, box_top + box_h), radius=22, fill=BOX, outline=BOX_LINE, width=2
    )
    qty = sum(x["qty"] for x in items)
    txt(left, box_top + 24, f"Jami mahsulot ({qty} dona)", font(24), "#475569")
    txt(right, box_top + 20, money(d["total"]), font(30, True), INK, "ra")
    dr.line((left, box_top + 76, right, box_top + 76), fill=BOX_LINE, width=2)
    txt(left, box_top + 94, "To‘langan", font(24), "#475569")
    txt(right, box_top + 92, money(d["paid"]), font(28, True), "#16A34A", "ra")
    txt(left, box_top + 144, "Qoldiq qarz", font(24), "#475569")
    txt(right, box_top + 140, money(d["debt"]), font(32, True), BLUE, "ra")

    txt(W / 2, foot_top + 10, "Xaridingiz uchun rahmat! · DODA TECH", font(22, True), "#64748B", "ma")
    txt(W / 2, foot_top + 46, "Savollar bo‘lsa biz bilan bog‘laning", font(19), "#94A3B8", "ma")

    bio = io.BytesIO()
    im.save(bio, "PNG")
    return bio.getvalue()


def send_photo(token, uid, blob, caption):
    import json
    import urllib.request
    import uuid

    boundary = uuid.uuid4().hex
    parts = []
    for key, val in [("chat_id", str(uid)), ("caption", caption)]:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{val}\r\n'.encode())
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="photo"; filename="DODA-chek.png"\r\nContent-Type: image/png\r\n\r\n'.encode()
        + blob
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(
        "https://api.telegram.org/bot" + token + "/sendPhoto",
        data=b"".join(parts),
        headers={"Content-Type": "multipart/form-data; boundary=" + boundary},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            ok = json.load(resp).get("ok")
    except Exception:
        ok = False
    if not ok:
        raise ValueError("Chek botga yuborilmadi. Botni ochib, /start bosing va qayta urinib ko‘ring.")


def render_xlsx(d):
    """Excel sale receipt with the PNG figures plus purchase details. No cost or profit."""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    wb = Workbook()
    ws = wb.active
    ws.title = "Chek"
    bold = Font(bold=True)
    head_fill = PatternFill("solid", fgColor="DCE6F7")
    ws.append(["DODA TECH · SOTUV CHEKI"])
    ws["A1"].font = Font(bold=True, size=14)
    ws.append(["Chek №", d["number"]])
    ws.append(["Sana", date_text(d["dt"])])
    ws.append(["Mijoz", d["name"]])
    status = "To‘langan" if d["debt"] <= 0 else ("Qisman to‘langan" if d["paid"] > 0 else "To‘lanmagan")
    ws.append(["Holat", status])
    ws.append([])
    headers = [
        "№",
        "Mahsulot",
        "Xususiyatlari",
        "Soni",
        "Narxi ($)",
        "Summa ($)",
        "Do‘kon",
        "Coupang / akkaunt",
        "Buyurtma raqami",
        "Xarid sanasi",
        "Qabul qiluvchi",
        "Yetkazish manzili",
        "Pochta indeksi",
        "Telefon",
        "Kompaniya",
    ]
    ws.append(headers)
    for cell in ws[ws.max_row]:
        cell.font = bold
        cell.fill = head_fill
        cell.alignment = Alignment(wrap_text=True, vertical="center")
    for i, it in enumerate(d["items"], 1):
        unit = it["total"] / it["qty"] / 100 if it["qty"] else it["price"] / 100
        ws.append(
            [
                i,
                it["model"],
                it.get("specs", ""),
                it["qty"],
                round(unit, 2),
                it["total"] / 100,
                it.get("store", ""),
                it.get("account", ""),
                it.get("order_number", ""),
                it.get("purchase_dt", ""),
                it.get("recipient", ""),
                it.get("address", ""),
                it.get("postcode", ""),
                it.get("phone", ""),
                it.get("company", ""),
            ]
        )
    ws.append([])
    qty = sum(x["qty"] for x in d["items"])
    for label, value in (
        (f"Jami mahsulot ({qty} dona)", d["total"]),
        ("To‘langan", d["paid"]),
        ("Qoldiq qarz", d["debt"]),
    ):
        ws.append(["", label, "", "", "", value / 100])
        ws.cell(ws.max_row, 2).font = bold
        ws.cell(ws.max_row, 6).font = bold
    for row in ws.iter_rows(min_row=8):
        for cell in row[4:6]:
            if isinstance(cell.value, float):
                cell.number_format = "$#,##0.00"
    widths = [5, 34, 26, 7, 11, 12, 12, 22, 20, 13, 18, 44, 12, 16, 16]
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[ws.cell(1, i).column_letter].width = w
    ws.freeze_panes = "A8"
    bio = io.BytesIO()
    wb.save(bio)
    return bio.getvalue()


def send_document(token, uid, blob, filename, caption):
    import json
    import urllib.request
    import uuid

    boundary = uuid.uuid4().hex
    parts = []
    for key, val in [("chat_id", str(uid)), ("caption", caption)]:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{val}\r\n'.encode())
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="{filename}"\r\n'
        "Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n".encode()
        + blob
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(
        "https://api.telegram.org/bot" + token + "/sendDocument",
        data=b"".join(parts),
        headers={"Content-Type": "multipart/form-data; boundary=" + boundary},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            ok = json.load(resp).get("ok")
    except Exception:
        ok = False
    if not ok:
        raise ValueError("Chek botga yuborilmadi. Botni ochib, /start bosing va qayta urinib ko‘ring.")
