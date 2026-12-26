"""Shop desk: expense categories, owner debts, cash and bank, sale details, warranty.

Everything here belongs to the separate shop account. Nothing is written to customer sales,
export batches or the Korea export profit.
"""

import base64
import io
import json
import re
import unicodedata
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path

import core
import export_sales
import release
import shop_credit

CATEGORIES = (
    "Ijara",
    "Ish haqi",
    "Kommunal",
    "Reklama",
    "Kargo",
    "Bojxona",
    "Soliq",
    "Ta’mirlash",
    "Transport",
    "Boshqa",
)
SOURCES = {"kassa": "Kassa", "bank": "Bank", "personal": "Shaxsiy pul"}
CURRENCIES = ("USD", "UZS", "KRW")

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS shop_expense_details(
        expense INTEGER PRIMARY KEY REFERENCES shop_expenses(id),
        category TEXT NOT NULL DEFAULT 'Boshqa',
        person TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'kassa',
        currency TEXT NOT NULL DEFAULT 'KRW',
        amount_minor INTEGER NOT NULL DEFAULT 0,
        fx_krw TEXT NOT NULL DEFAULT '',
        fx_uzs TEXT NOT NULL DEFAULT '',
        photo TEXT NOT NULL DEFAULT '')""",
    """CREATE TABLE IF NOT EXISTS shop_owner_repayments(
        id INTEGER PRIMARY KEY,
        expense INTEGER NOT NULL REFERENCES shop_expenses(id),
        amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
        dt TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'kassa')""",
    """CREATE TABLE IF NOT EXISTS shop_sale_details(
        sale INTEGER PRIMARY KEY REFERENCES shop_sales(id),
        currency TEXT NOT NULL DEFAULT 'USD',
        fx_krw TEXT NOT NULL DEFAULT '',
        fx_uzs TEXT NOT NULL DEFAULT '',
        destination TEXT NOT NULL DEFAULT 'kassa',
        buyer TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        seller TEXT NOT NULL DEFAULT '',
        warranty_months INTEGER NOT NULL DEFAULT 0,
        serials TEXT NOT NULL DEFAULT '')""",
    """CREATE TABLE IF NOT EXISTS shop_credit_payment_details(
        payment INTEGER PRIMARY KEY REFERENCES shop_credit_payments(id),
        destination TEXT NOT NULL DEFAULT 'kassa')""",
    """CREATE TABLE IF NOT EXISTS shop_cash_counts(
        id INTEGER PRIMARY KEY,
        dt TEXT NOT NULL,
        place TEXT NOT NULL,
        currency TEXT NOT NULL,
        counted INTEGER NOT NULL,
        expected INTEGER NOT NULL,
        diff INTEGER NOT NULL)""",
)


def init(c):
    """Create desk tables on writes. Read-only views must not write, so they only check."""
    if c.execute("PRAGMA query_only").fetchone()[0]:
        return
    core.ensure_schema(c)
    release.init(c)
    for statement in SCHEMA:
        c.execute(statement)


def ready(c):
    return release.has(c, "shop_expense_details")


def _dec(value, label, allow_zero=True):
    text = str(value or "").strip().replace(",", ".").replace(" ", "")
    if not text:
        if allow_zero:
            return Decimal(0)
        raise ValueError(label + " kiriting.")
    try:
        d = Decimal(text)
    except InvalidOperation:
        raise ValueError(label + " noto‘g‘ri.") from None
    if not d.is_finite() or d < 0 or (not allow_zero and d == 0) or d > Decimal("100000000000"):
        raise ValueError(label + " noto‘g‘ri.")
    return d


def _minor(amount, currency):
    if currency == "USD":
        return int((amount * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    return int(amount.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def _major(minor, currency):
    return Decimal(minor) / 100 if currency == "USD" else Decimal(minor)


def _currency(value, default="KRW"):
    cur = str(value or default).strip().upper()
    if cur not in CURRENCIES:
        raise ValueError("Valyuta noto‘g‘ri.")
    return cur


def _source(value, allow_personal=True):
    src = str(value or "kassa").strip().lower()
    if src not in SOURCES or (src == "personal" and not allow_personal):
        raise ValueError("Pul manbasi noto‘g‘ri.")
    return src


def to_krw(amount_minor, currency, fx_krw, fx_uzs):
    """KRW value of an amount, using only the rates stored on that operation. None if not derivable."""
    amount = _major(amount_minor, currency)
    if currency == "KRW":
        return int(amount)
    krw = _dec(fx_krw, "Kurs")
    if currency == "USD":
        if krw <= 0:
            return None
        return int((amount * krw).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    uzs = _dec(fx_uzs, "Kurs")
    if krw <= 0 or uzs <= 0:
        return None
    return int((amount / uzs * krw).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def _photo(value):
    text = str(value or "").strip()
    if not text:
        return ""
    if not text.startswith("data:image/") or ";base64," not in text or len(text) > 28000:
        raise ValueError("Chek rasmi noto‘g‘ri yoki juda katta.")
    try:
        base64.b64decode(text.split(";base64,", 1)[1], validate=True)
    except Exception:
        raise ValueError("Chek rasmi noto‘g‘ri.") from None
    return text


def expense(c, args):
    """[amount, date, note, category, person, source, currency, fx 1 USD = KRW, fx 1 USD = UZS, photo]"""
    amount, dt, note, category, person, source, currency, fx_krw, fx_uzs, photo = args
    init(c)
    currency = _currency(currency)
    source = _source(source)
    category = str(category or "Boshqa").strip() or "Boshqa"
    if category not in CATEGORIES:
        raise ValueError("Kategoriya noto‘g‘ri.")
    person = str(person or "").strip()[:80]
    if source == "personal" and not person:
        raise ValueError("Pul egasini yozing.")
    minor = _minor(_dec(amount, "Summa", allow_zero=False), currency)
    if minor <= 0:
        raise ValueError("Summa noto‘g‘ri.")
    krw = to_krw(minor, currency, fx_krw, fx_uzs)
    if krw is None or krw <= 0:
        raise ValueError("Kurslarni kiriting.")
    dt = export_sales.valid_date(dt)
    eid = core.insert(
        c,
        "INSERT INTO shop_expenses(amount,dt,note) VALUES(?,?,?)",
        (krw, dt, core.val(note) if str(note or "").strip() else category),
    )
    rate_krw = _dec(fx_krw, "Kurs")
    rate_uzs = _dec(fx_uzs, "Kurs")
    c.execute(
        "INSERT INTO shop_expense_details(expense,category,person,source,currency,amount_minor,fx_krw,fx_uzs,photo)"
        " VALUES(?,?,?,?,?,?,?,?,?)",
        (
            eid,
            category,
            person,
            source,
            currency,
            minor,
            str(rate_krw) if rate_krw > 0 else "",
            str(rate_uzs) if rate_uzs > 0 else "",
            _photo(photo),
        ),
    )
    return eid


def _repaid(c, eid):
    return c.execute(
        "SELECT COALESCE(SUM(amount_minor),0) FROM shop_owner_repayments WHERE expense=?", (eid,)
    ).fetchone()[0]


def repay(c, args):
    """[expense, amount in the expense currency, date, source kassa/bank]. Does not create a new expense.

    expense may list several ids separated by commas: one payment of the same money owner, in one currency.
    The amount is spread over the selected debts from the oldest, and each debt gets its own repayment row.
    """
    raw_ids, amount, dt, source = args
    init(c)
    ids = []
    for part in str(raw_ids or "").split(","):
        if not part.strip():
            continue
        eid = core.num(part.strip())
        if eid not in ids:
            ids.append(eid)
    if not ids:
        raise ValueError("Qaytariladigan qarzni tanlang.")
    source = _source(source, allow_personal=False)
    dt = export_sales.valid_date(dt)
    debts = []
    for eid in ids:
        row = c.execute("SELECT * FROM shop_expense_details WHERE expense=?", (eid,)).fetchone()
        if not row or row["source"] != "personal":
            raise ValueError("Bu xarajat bo‘yicha qaytariladigan qarz yo‘q.")
        exp = core.one(c, "SELECT * FROM shop_expenses WHERE id=?", (eid,))
        if dt < exp["dt"]:
            raise ValueError("Sana xarajat sanasidan oldin.")
        due = int(row["amount_minor"]) - _repaid(c, eid)
        if due <= 0:
            raise ValueError("Bu qarz allaqachon qaytarilgan.")
        debts.append({"id": eid, "dt": exp["dt"], "row": row, "due": due})
    owners = {" ".join(str(d["row"]["person"] or "").split()).casefold() for d in debts}
    if len(owners) > 1:
        raise ValueError("Bitta to‘lovda faqat bitta pul egasining qarzlari qaytariladi.")
    currencies = {d["row"]["currency"] for d in debts}
    if len(currencies) > 1:
        raise ValueError("Bitta to‘lovda faqat bitta valyutadagi qarzlar qaytariladi.")
    currency = debts[0]["row"]["currency"]
    minor = _minor(_dec(amount, "Summa", allow_zero=False), currency)
    if minor <= 0 or minor > sum(d["due"] for d in debts):
        raise ValueError("Qoldiqni tekshiring.")
    debts.sort(key=lambda d: (d["dt"], d["id"]))
    left = minor
    first = None
    for d in debts:
        if left <= 0:
            break
        part = min(left, d["due"])
        rid = core.insert(
            c,
            "INSERT INTO shop_owner_repayments(expense,amount_minor,dt,source) VALUES(?,?,?,?)",
            (d["id"], part, dt, source),
        )
        first = rid if first is None else first
        left -= part
    return first


def _serials(value):
    parts = [p.strip() for p in str(value or "").replace(",", "\n").splitlines()]
    parts = [p for p in parts if p]
    if len(parts) != len({p.casefold() for p in parts}):
        raise ValueError("Serial takrorlangan.")
    for p in parts:
        if len(p) > 48:
            raise ValueError("Serial juda uzun.")
    return parts


def sale_details(c, args, credit):
    """Cash: [stock, qty, price USD, rate, date, currency, fx UZS, destination, buyer, phone, seller, months, serials].
    Credit: the same with the customer name inserted after date."""
    if credit:
        stock, qty, price, rate, dt, name, currency, fx_uzs, destination, buyer, phone, seller, months, serials = args
    else:
        stock, qty, price, rate, dt, currency, fx_uzs, destination, buyer, phone, seller, months, serials = args
        name = ""
    init(c)
    currency = _currency(currency, "USD")
    destination = _source(destination, allow_personal=False)
    serial_list = _serials(serials)
    q = core.num(qty)
    if serial_list and len(serial_list) != q:
        raise ValueError("Har sotiladigan dona uchun bittadan serial kerak.")
    if serial_list:
        sold = set()
        for r in c.execute("SELECT serials FROM shop_sale_details WHERE serials<>''"):
            sold.update(s.casefold() for s in str(r[0]).split("\n") if s)
        for sn in serial_list:
            if sn.casefold() in sold:
                raise ValueError("Bu serial avval sotilgan.")
    months_n = core.num(months) if str(months or "").strip() else 0
    if months_n < 0 or months_n > 120:
        raise ValueError("Kafolat muddati noto‘g‘ri.")
    rate_uzs = _dec(fx_uzs, "Kurs")
    if credit:
        sid = shop_credit.sell(c, [stock, qty, price, dt, name])
    else:
        sid = release.shop_sell(c, [stock, qty, price, rate, dt])
    buyer = str(buyer or "").strip()[:80] or (str(name or "").strip() if credit else "")
    rate_text = str(rate or "").strip()
    c.execute(
        "INSERT INTO shop_sale_details(sale,currency,fx_krw,fx_uzs,destination,buyer,phone,seller,warranty_months,serials)"
        " VALUES(?,?,?,?,?,?,?,?,?,?)",
        (
            sid,
            currency,
            rate_text if rate_text not in ("", "0") else "",
            str(rate_uzs) if rate_uzs > 0 else "",
            destination,
            buyer,
            str(phone or "").strip()[:40],
            str(seller or "").strip()[:60],
            months_n,
            "\n".join(serial_list),
        ),
    )
    return sid


def credit_pay(c, args):
    """[sale, amount USD, won, date, destination]"""
    sid, amount, won, dt, destination = args
    destination = _source(destination, allow_personal=False)
    init(c)
    shop_credit.pay(c, [sid, amount, won, dt])
    pid = c.execute("SELECT MAX(id) FROM shop_credit_payments").fetchone()[0]
    c.execute("INSERT OR REPLACE INTO shop_credit_payment_details(payment,destination) VALUES(?,?)", (pid, destination))
    return pid


def _add(bal, place, currency, minor):
    if place in bal and currency in bal[place]:
        bal[place][currency] += int(minor)


def balances(c):
    init(c)
    bal = {p: {cur: 0 for cur in CURRENCIES} for p in ("kassa", "bank")}
    credit_ids = set()
    if release.has(c, "shop_credit_sales"):
        credit_ids = {r[0] for r in c.execute("SELECT sale FROM shop_credit_sales")}
    details = {r["sale"]: dict(r) for r in c.execute("SELECT * FROM shop_sale_details")} if ready(c) else {}
    for s in core.rows(c, "SELECT * FROM shop_sales"):
        if s["id"] in credit_ids:
            continue
        d = details.get(s["id"])
        if d:
            place = d["destination"]
            cur = d["currency"]
            usd_cents = s["qty"] * s["price"]
            if cur == "USD":
                _add(bal, place, "USD", usd_cents)
            elif cur == "KRW":
                if s["won"] is not None:
                    _add(bal, place, "KRW", s["won"])
                elif d["fx_krw"]:
                    krw = Decimal(usd_cents) / 100 * _dec(d["fx_krw"], "Kurs")
                    _add(bal, place, "KRW", int(krw.quantize(Decimal(1), rounding=ROUND_HALF_UP)))
            elif d["fx_uzs"]:
                uzs = Decimal(usd_cents) / 100 * _dec(d["fx_uzs"], "Kurs")
                _add(bal, place, "UZS", int(uzs.quantize(Decimal(1), rounding=ROUND_HALF_UP)))
        elif s["won"] is not None:
            _add(bal, "kassa", "KRW", s["won"])
        else:
            _add(bal, "kassa", "USD", s["qty"] * s["price"])
    if release.has(c, "shop_credit_payments"):
        pay_dest = (
            {r[0]: r[1] for r in c.execute("SELECT payment,destination FROM shop_credit_payment_details")}
            if ready(c)
            else {}
        )
        for p in core.rows(c, "SELECT * FROM shop_credit_payments"):
            _add(bal, pay_dest.get(p["id"], "kassa"), "KRW", p["won"])
    exp_details = {r["expense"]: dict(r) for r in c.execute("SELECT * FROM shop_expense_details")} if ready(c) else {}
    for e in core.rows(c, "SELECT * FROM shop_expenses"):
        d = exp_details.get(e["id"])
        if not d:
            _add(bal, "kassa", "KRW", -e["amount"])
        elif d["source"] != "personal":
            _add(bal, d["source"], d["currency"], -d["amount_minor"])
    for r in core.rows(c, "SELECT * FROM shop_owner_repayments") if ready(c) else []:
        d = exp_details.get(r["expense"])
        if d:
            _add(bal, r["source"], d["currency"], -r["amount_minor"])
    return bal


def cash_count(c, args):
    """[place, currency, counted, date]. Records the difference and does not change the balance."""
    place, currency, counted, dt = args
    init(c)
    place = _source(place, allow_personal=False)
    currency = _currency(currency)
    dt = export_sales.valid_date(dt)
    value = _minor(_dec(counted, "Summa"), currency)
    expected = balances(c)[place][currency]
    return core.insert(
        c,
        "INSERT INTO shop_cash_counts(dt,place,currency,counted,expected,diff) VALUES(?,?,?,?,?,?)",
        (dt, place, currency, value, expected, value - expected),
    )


def _add_months(dt, months):
    if not months:
        return ""
    y, m, d = (int(x) for x in dt[:10].split("-"))
    m0 = m - 1 + months
    y += m0 // 12
    m = m0 % 12 + 1
    leap = y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)
    last = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    return date(y, m, min(d, last)).isoformat()


def desk_view(c, admin=True):
    init(c)
    today = core.today()
    exp_details = {r["expense"]: dict(r) for r in c.execute("SELECT * FROM shop_expense_details")} if ready(c) else {}
    expenses = []
    for e in core.rows(c, "SELECT * FROM shop_expenses ORDER BY dt DESC, id DESC"):
        d = exp_details.get(e["id"], {})
        repaid = (
            c.execute(
                "SELECT COALESCE(SUM(amount_minor),0) FROM shop_owner_repayments WHERE expense=?", (e["id"],)
            ).fetchone()[0]
            if ready(c)
            else 0
        )
        minor = d.get("amount_minor") if d else e["amount"]
        item = {
            "id": e["id"],
            "dt": e["dt"],
            "note": e["note"],
            "amount": e["amount"],
            "category": d.get("category") or "Boshqa",
            "person": d.get("person") or "",
            "source": d.get("source") or "kassa",
            "currency": d.get("currency") or "KRW",
            "amount_minor": minor,
            "fx_krw": d.get("fx_krw") or "",
            "fx_uzs": d.get("fx_uzs") or "",
            "photo": d.get("photo") or "",
            "repaid_minor": repaid,
        }
        if item["source"] == "personal":
            item["owner_due_minor"] = max(0, int(minor) - repaid)
        expenses.append(item)
    sale_details_map = {r["sale"]: dict(r) for r in c.execute("SELECT * FROM shop_sale_details")} if ready(c) else {}
    shop = release.shop_view(c)
    sales = []
    for s in shop["sales"]:
        d = sale_details_map.get(s["id"], {})
        months = int(d.get("warranty_months") or 0)
        row = {
            "id": s["id"],
            "no": "DK-" + str(s["id"]),
            "dt": s["dt"],
            "model": s["model"],
            "qty": s["qty"],
            "price": s["price"],
            "won": s["won"],
            "currency": d.get("currency") or "",
            "fx_krw": d.get("fx_krw") or "",
            "fx_uzs": d.get("fx_uzs") or "",
            "destination": d.get("destination") or "",
            "buyer": d.get("buyer") or "",
            "phone": d.get("phone") or "",
            "seller": d.get("seller") or "",
            "warranty_months": months,
            "warranty_end": _add_months(s["dt"], months),
            "serials": [x for x in str(d.get("serials") or "").split("\n") if x],
        }
        if admin:
            row.update(cost=s.get("cost"), profit=s.get("profit"), cargo_krw=s.get("cargo_krw"))
        sales.append(row)
    sales.sort(key=lambda x: (x["dt"], x["id"]), reverse=True)
    counts = [dict(r) for r in core.rows(c, "SELECT * FROM shop_cash_counts ORDER BY id DESC")] if ready(c) else []
    repayments = (
        [
            dict(r)
            for r in core.rows(
                c,
                "SELECT r.*, d.person, d.currency FROM shop_owner_repayments r"
                " LEFT JOIN shop_expense_details d ON d.expense=r.expense ORDER BY r.id DESC",
            )
        ]
        if ready(c)
        else []
    )
    sales_today = [s for s in sales if s["dt"] == today]
    exp_today = [e for e in expenses if e["dt"] == today]
    result = {
        "today": today,
        "categories": list(CATEGORIES),
        "expenses": expenses if admin else [],
        "sales": sales,
        "counts": counts if admin else [],
        "repayments": repayments if admin else [],
        "sales_today_usd": sum(s["qty"] * s["price"] for s in sales_today),
        "expenses_today_krw": sum(e["amount"] for e in exp_today) if admin else None,
    }
    if admin:
        result["balances"] = balances(c)
        profit_today = None
        if all(s["won"] is not None for s in sales_today):
            profit_today = sum((s.get("profit") or 0) for s in sales_today) - sum(e["amount"] for e in exp_today)
        result["profit_today_krw"] = profit_today
    return result


def receipt_pdf(c, sale_id):
    """Receipt and warranty PDF with a QR code, built from the stored shop sale."""
    import segno
    from PIL import Image, ImageDraw
    from sale_receipt import font

    init(c)
    sid = core.num(sale_id)
    desk = desk_view(c, admin=False)
    sale = next((s for s in desk["sales"] if s["id"] == sid), None)
    if not sale:
        raise ValueError("Sotuv topilmadi.")
    img = Image.new("RGB", (800, 1100), "white")
    dr = ImageDraw.Draw(img)
    dr.rectangle((0, 0, 800, 150), fill="#122c5b")
    dr.text((40, 36), "DODA TECH", font=font(40, True), fill="white")
    dr.text((40, 92), "Sotuv cheki va kafolat taloni", font=font(26), fill="#94c4ff")
    y = 190

    def money(cents):
        return "$" + format(cents / 100, ",.2f")

    rows = [
        ("Chek", sale["no"]),
        ("Sana", sale["dt"]),
        ("Mahsulot", sale["model"] + " × " + str(sale["qty"])),
        ("Dona narxi", money(sale["price"])),
        ("Jami", money(sale["qty"] * sale["price"])),
        ("Mijoz", sale["buyer"] or "—"),
        ("Telefon", sale["phone"] or "—"),
        ("Sotuvchi", sale["seller"] or "—"),
    ]
    if sale["warranty_months"]:
        rows.append(("Kafolat", str(sale["warranty_months"]) + " oy / " + sale["warranty_end"]))
    else:
        rows.append(("Kafolat", "Kafolatsiz"))
    if sale["serials"]:
        rows.append(("Serial", ", ".join(sale["serials"])))
    for label, value in rows:
        dr.text((40, y), label, font=font(22), fill="#5b6b86")
        dr.text((250, y), str(value)[:60], font=font(24, True), fill="#122c5b")
        y += 52
    qr = segno.make("DODA TECH " + sale["no"] + " " + sale["dt"] + " " + sale["model"], error="m")
    buf = io.BytesIO()
    qr.save(buf, kind="png", scale=6, border=2)
    buf.seek(0)
    qimg = Image.open(buf).convert("RGB")
    img.paste(qimg, (40, y + 20))
    dr.text((40 + qimg.width + 30, y + 40), "Murojaat uchun mahsulot va", font=font(20), fill="#5b6b86")
    dr.text((40 + qimg.width + 30, y + 70), "ushbu chekni olib keling.", font=font(20), fill="#5b6b86")
    out = io.BytesIO()
    img.save(out, "PDF", resolution=100)
    return out.getvalue(), sale["no"]


def _norm_model(text):
    return re.sub(r"[^\w]", "", unicodedata.normalize("NFKC", str(text or "")).casefold())


def _catalog_prices():
    catalog = {}
    bot_dir = Path(__file__).resolve().parents[1] / "bot"
    for fname in ("legacy_prices.json", "bekzod_sheet2_prices.json"):
        try:
            rows = json.loads((bot_dir / fname).read_text(encoding="utf-8"))
        except (FileNotFoundError, OSError, json.JSONDecodeError):
            continue
        for row in rows if isinstance(rows, list) else []:
            try:
                val = round(float(row.get("sell_usd")), 2)
            except (TypeError, ValueError):
                continue
            if val <= 0:
                continue
            for key_name in (row.get("model"), row.get("raw_model")):
                nk = _norm_model(key_name)
                if nk:
                    catalog[nk] = val
    return catalog


def sale_prices(c):
    """Stored USD unit sale price per normalized model: the latest recorded sale, else Bekzod's price catalog."""
    latest = {}

    def take(model, cents, dt, order):
        key = _norm_model(model)
        if not key or not cents or int(cents) <= 0:
            return
        stamp = (str(dt or ""), order)
        if key not in latest or stamp > latest[key][0]:
            latest[key] = (stamp, round(int(cents) / 100, 2))

    for r in core.rows(c, "SELECT id,model,usd_cents,dt FROM sales WHERE usd_cents>0"):
        take(r["model"], r["usd_cents"], r["dt"], r["id"])
    if release.has(c, "shop_sales"):
        for r in core.rows(
            c,
            "SELECT s.id,s.price,s.dt,l.model FROM shop_sales s JOIN shop_stock t ON t.id=s.stock"
            " JOIN lots l ON l.id=t.lot WHERE s.price>0",
        ):
            take(r["model"], r["price"], r["dt"], r["id"])
    catalog = _catalog_prices()
    prices = {key: value for key, value in catalog.items()}
    prices.update({key: item[1] for key, item in latest.items()})
    return prices


def _share(total, qty, start, count):
    """Part of an integer total that belongs to units [start, start+count), same split as shop sales."""
    base, rem = divmod(int(total), qty)
    return base * count + max(0, min(start + count, rem) - min(start, rem))


def stock_dollars(c, stock, with_cost=True):
    """Add the stored sale price, and for cost viewers the USD unit cost and remaining USD cost, to shop stock rows."""
    prices = sale_prices(c)
    for item in stock:
        sale = prices.get(_norm_model(item.get("model")))
        item["sale_price_usd"] = sale
        if not with_cost or "cost" not in item:
            continue
        qty = int(item.get("qty") or 0)
        available = int(item.get("available") or 0)
        try:
            rate = _dec(item.get("fx_rate"), "Kurs")
        except ValueError:
            rate = Decimal(0)
        item["unit_cost_usd"] = None
        item["left_cost_usd"] = None
        if qty <= 0 or rate <= 0:
            continue
        cargo_krw = int(item.get("cargo_krw") or 0)
        cargo_usd = int(item.get("cargo_usd_cents") or 0)

        def usd_of(cost_krw, cargo_krw_part, cargo_usd_part):
            dollars = Decimal(int(cost_krw)) / rate
            if cargo_usd > 0:
                dollars += Decimal(cargo_usd_part) / 100
            elif cargo_krw_part:
                dollars += Decimal(cargo_krw_part) / rate
            return dollars

        unit = usd_of(item["cost"], cargo_krw, cargo_usd) / qty
        item["unit_cost_usd"] = float(unit.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
        sold = qty - available
        left = usd_of(
            _share(item["cost"], qty, sold, available),
            _share(cargo_krw, qty, sold, available),
            _share(cargo_usd, qty, sold, available),
        )
        item["left_cost_usd"] = float(left.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    return stock
