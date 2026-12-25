"""Customer-wide payment allocation and immutable public receipt snapshots."""

import json
import re
import unicodedata
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path

import core
import export_sales


def init(c):
    core.ensure_schema(c)


def exists(c):
    return (
        c.execute("SELECT 1 FROM sqlite_master WHERE name='customer_v2_checks' AND type='table'").fetchone() is not None
    )


def rate(v):
    try:
        d = Decimal(v)
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError("Dollar kursini to‘g‘ri kiriting.") from None
    if not d.is_finite() or d <= 0 or d > 10000000 or d.as_tuple().exponent < -4:
        raise ValueError("Dollar kursini to‘g‘ri kiriting.")
    return d


def public_line(r):
    return {
        "model": r["model"],
        "specs": " · ".join(str(r[k]) for k in ("cpu", "gpu", "ram", "ssd", "display", "os", "color") if r.get(k)),
        "qty": r["active_qty"],
        "price": r["usd_cents"],
        "total": r["total"],
    }


def snapshot(c, k, kind, source, dt, opening, goods, payments):
    name = core.one(c, "SELECT name FROM customers WHERE id=?", (k,))[0]
    s = {
        "name": name,
        "dt": dt,
        "kind": kind,
        "source": source,
        "opening": opening,
        "goods": goods,
        "payments": payments,
        "paid_recorded": True,
        "closing": opening + sum(x["total"] for x in goods) - sum(x["amount"] for x in payments),
    }
    return core.insert(
        c,
        "INSERT INTO customer_v2_checks(customer,kind,source,dt,snapshot) VALUES(?,?,?,?,?)",
        (k, kind, source, dt, json.dumps(s, ensure_ascii=False)),
    )


def create(c, args):
    name, dt, payload, fx = args
    r = rate(fx)
    name = core.val(name)
    k = core.customer(c, name)
    opening = core.customer_balance(c, k)
    items = json.loads(payload)
    stock = {x["id"]: x for x in core.inventory(c)}
    if not isinstance(items, list):
        raise ValueError("Mahsulot tanlang.")
    for x in items:
        if not isinstance(x, list) or len(x) != 6:
            raise ValueError("Mahsulot maydonlari noto‘g‘ri.")
        lot = stock.get(core.num(x[0]))
        if not lot:
            raise ValueError("Mahsulot topilmadi.")
        wg = export_sales.dec_scaled(x[2], 1000, 10000000, "Vazn")
        tc = export_sales.cents(x[3])
        base = Decimal(lot["cost"]) / lot["qty"] / r + Decimal(wg) * tc / 100000
        x[4] = str(base.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    b = export_sales.create(c, [name, dt, json.dumps(items)])
    init(c)
    c.execute("INSERT INTO customer_v2_sale_rates VALUES(?,?)", (b, str(r)))
    v = export_sales.get_batch(c, b)
    snapshot(c, k, "sale", b, dt, opening, [{**public_line(x), "dt": dt} for x in v["lines"]], [])
    return b


def payment(c, args):
    k, a, dt, fx, ex, actual = args
    k = core.num(k)
    a = export_sales.cents(a)
    dt = export_sales.valid_date(dt)
    ex = export_sales.valid_date(ex)
    r = rate(fx)
    if ex < dt:
        raise ValueError("Almashtirish sanasi to‘lovdan oldin.")
    w = (
        export_sales.won(actual)
        if actual != "0"
        else export_sales.won(str((Decimal(a) * r / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)))
    )
    name = core.one(c, "SELECT name FROM customers WHERE id=?", (k,))[0]
    opening = core.customer_balance(c, k)
    init(c)
    bs = [
        export_sales.batch_view(c, b)
        for b in core.rows(
            c,
            "SELECT b.*,k.name FROM export_batches b JOIN customers k ON k.id=b.customer WHERE customer=? ORDER BY b.dt,b.id",
            (k,),
        )
    ]
    if any(b["changed"] or b["balance"] < 0 for b in bs):
        raise ValueError("Qaytarilgan yoki ortiqcha to‘langan sotuv bor. Avval hisobni tekshiring.")
    # Only the part that covers the current debt is allocated to sales; anything above it becomes an advance.
    debt = max(0, opening)
    legacy = opening - sum(b["balance"] for b in bs)
    # A negative legacy figure is an earlier advance (a payment not tied to a batch), not an unlinked old payment.
    advance_credit = max(0, -legacy)
    legacy_debt = max(0, legacy)
    if legacy_debt and debt and legacy_debt > debt + advance_credit:
        raise ValueError("Eski umumiy to‘lovlar eksportga bog‘lanmagan. Avval eski hisobni tekshiring.")
    parts = []
    left = min(a, debt)
    if legacy_debt and left:
        last = c.execute(
            "SELECT MAX(s.dt) FROM sales s WHERE customer=? AND NOT EXISTS(SELECT 1 FROM export_lines e WHERE e.sale=s.id)",
            (k,),
        ).fetchone()[0]
        if not last or last[:10] > dt:
            raise ValueError("Eski sotuv sanasini tekshiring.")
        n = min(left, legacy_debt)
        parts.append((None, n))
        left -= n
    for b in bs:
        if not left:
            break
        if b["dt"] > dt:
            continue
        n = min(left, max(0, b["balance"]))
        if n:
            parts.append((b["id"], n))
            left -= n
    if left:
        raise ValueError("To‘lov sanasida yetarli qarz yo‘q.")
    advance = a - min(a, debt)
    if advance:
        parts.append(("advance", advance))
    # One logical receipt, split existing customer_payments only for allocation compatibility.
    g = core.insert(
        c,
        "INSERT INTO customer_v2_payments(customer,dt,amount,won,rate,exchange_dt) VALUES(?,?,?,?,?,?)",
        (k, dt, a, w, str(r), ex),
    )
    for (b, n), kw in zip(parts, export_sales.allocate(w, [n for b, n in parts])):
        p = core.customer_pay(c, name, str(Decimal(n) / 100), dt)
        c.execute("INSERT INTO customer_v2_parts VALUES(?,?,?)", (p, g, kw))
        if b is not None and b != "advance":
            c.execute("INSERT INTO export_receipts VALUES(?,?,?,?)", (p, b, kw, ex))
    if core.customer_balance(c, k) != opening - a:
        raise ValueError("Hisob mos kelmadi.")
    _record_fifo_allocations(c, g, k, a, w, float(r), dt)
    _save_last_fx_rate(c, str(r))
    snapshot(c, k, "payment", g, dt, opening, [], [{"dt": dt, "amount": a}])
    return g


def history(c, k):
    """Read only; older sales and payments retained. Current outstanding quantities."""
    goods = []
    approved = bool(c.execute("SELECT 1 FROM sqlite_master WHERE name='approved_returns'").fetchone())
    extra = (
        ",COALESCE((SELECT SUM(qty) FROM approved_returns r WHERE r.sale=s.id),0) approved_qty"
        if approved
        else ",0 approved_qty"
    )
    for r in core.rows(
        c,
        """SELECT s.id,s.dt,s.model,s.usd_cents,l.cpu,l.gpu,l.ram,l.ssd,l.display,l.os,l.color,a.qty-a.returned active_qty"""
        + extra
        + """ FROM sales s JOIN allocations a ON a.sale=s.id JOIN lots l ON l.id=a.lot WHERE s.customer=? ORDER BY s.dt,s.id,a.id""",
        (k,),
    ):
        x = dict(r)
        x["active_qty"] += x["approved_qty"]
        if x["active_qty"]:
            x["total"] = core.line_amount(c, x["id"], x["active_qty"], x["active_qty"], x["usd_cents"])
            goods.append({**public_line(x), "dt": x["dt"], "sale": x["id"]})
        if x["approved_qty"]:
            for z in core.rows(c, "SELECT qty,dt FROM approved_returns WHERE sale=? ORDER BY dt,id", (x["id"],)):
                y = {
                    **x,
                    "model": "Qaytarildi: " + x["model"],
                    "active_qty": -z["qty"],
                    "total": -core.line_amount(c, x["id"], z["qty"], z["qty"], x["usd_cents"]),
                }
                goods.append({**public_line(y), "dt": z["dt"], "sale": x["id"]})
    goods.sort(key=lambda x: (x["dt"], x["sale"]))
    payments = []
    v2 = exists(c)
    exp = export_sales.exists(c)
    if v2:
        for r in core.rows(c, "SELECT * FROM customer_v2_payments WHERE customer=? ORDER BY dt,id", (k,)):
            x = dict(r)
            payments.append(
                {
                    "dt": x["dt"],
                    "amount": x["amount"],
                    "won": x["won"],
                    "rate": x["rate"],
                    "exchange_dt": x["exchange_dt"],
                    "currency": x.get("currency") or "USD",
                    "original_amount": x.get("original_amount") or x["amount"],
                    "group": x["id"],
                }
            )
    q = (
        "SELECT p.*"
        + (",e.won,e.exchange_dt" if exp else "")
        + " FROM customer_payments p "
        + ("LEFT JOIN export_receipts e ON e.payment=p.id " if exp else "")
        + "WHERE p.customer=? "
        + ("AND NOT EXISTS(SELECT 1 FROM customer_v2_parts z WHERE z.payment=p.id) " if v2 else "")
        + "ORDER BY p.dt,p.id"
    )
    for r in core.rows(c, q, (k,)):
        x = dict(r)
        w = x.get("won")
        payments.append(
            {
                "dt": x["dt"],
                "amount": x["amount"],
                "won": w,
                "rate": str(Decimal(w) * 100 / Decimal(x["amount"])) if w is not None else None,
                "exchange_dt": x.get("exchange_dt"),
                "payment": x["id"],
            }
        )
    payments.sort(key=lambda p: (p["dt"], p.get("payment", 0), p.get("group", 0)))
    return goods, payments


def statement(c, k, start=None):
    k = core.num(k)
    name = core.one(c, "SELECT name FROM customers WHERE id=?", (k,))[0]
    goods, payments = history(c, k)
    if start is None:
        start = max((x["dt"][:10] for x in goods), default=core.today())
    start = export_sales.valid_date(start)
    selected = [x for x in goods if x["dt"][:10] >= start]
    ps = [x for x in payments if x["dt"] >= start]
    balance = core.customer_balance(c, k)
    return {
        "name": name,
        "kind": "statement",
        "dt": core.today(),
        "start": start,
        "opening": balance - sum(x["total"] for x in selected) + sum(x["amount"] for x in ps),
        "goods": [{k: x[k] for k in ("model", "specs", "qty", "price", "total", "dt")} for x in selected],
        "payments": [{k: x[k] for k in ("dt", "amount")} for x in ps],
        "closing": balance,
    }


def get_check(c, k, check):
    k = core.num(k)
    check = core.num(check)
    if not exists(c):
        raise ValueError("Chek topilmadi.")
    return json.loads(core.one(c, "SELECT snapshot FROM customer_v2_checks WHERE customer=? AND id=?", (k, check))[0])


def view(c):
    d = export_sales.view(c)
    for x in d["customers"]:
        goods, payments = history(c, x["id"])
        x.update(
            goods=goods,
            payments=payments,
            spent=sum(p["total"] for p in goods),
            paid=sum(p["amount"] for p in payments),
            last_sale=max((p["dt"] for p in goods), default=None),
            last_payment=max((p["dt"] for p in payments), default=None),
            checks=[
                dict(r)
                for r in core.rows(
                    c, "SELECT id,kind,dt,source FROM customer_v2_checks WHERE customer=? ORDER BY id DESC", (x["id"],)
                )
            ]
            if exists(c)
            else [],
            fifo_items=item_debt_schedule(c, x["id"]),
        )
        for b in d["batches"]:
            if b["customer"] == x["id"] and exists(c):
                rr = c.execute("SELECT rate FROM customer_v2_sale_rates WHERE batch=?", (b["id"],)).fetchone()
                b["quote_rate"] = rr[0] if rr else None
    d["last_fx_rate"] = last_fx_rate(c)
    return d


def last_fx_rate(c):
    row = c.execute("SELECT value FROM meta WHERE key='last_fx_rate'").fetchone()
    if row and row[0]:
        return row[0]
    if exists(c):
        row = c.execute("SELECT rate FROM customer_v2_sale_rates ORDER BY batch DESC LIMIT 1").fetchone()
        if row and row[0]:
            return row[0]
        row = c.execute("SELECT rate FROM customer_v2_payments ORDER BY id DESC LIMIT 1").fetchone()
        if row and row[0]:
            return row[0]
    return ""


def _save_last_fx_rate(c, rate_str):
    c.execute(
        "INSERT INTO meta(key,value) VALUES('last_fx_rate',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (str(rate_str),),
    )


def _has_table(c, name):
    return c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone() is not None


def _has_col(c, table, col):
    return col in {r[1] for r in c.execute(f"PRAGMA table_info({table})")}


def item_debt_schedule(c, k, exclude_payment_usd_cents=0):
    """Return active sale items for customer k in strict FIFO order with paid/remaining amounts."""
    has_exp = export_sales.exists(c)
    has_rates = _has_table(c, "customer_v2_sale_rates")
    has_sip = _has_table(c, "sale_item_payments")
    has_sale_fx = _has_col(c, "sales", "fx_rate")
    has_sale_cost = _has_col(c, "sales", "cost_krw")
    has_lot_dtype = _has_col(c, "lots", "device_type")

    fx_expr = "s.fx_rate" if has_sale_fx else "NULL"
    cost_expr = "s.cost_krw" if has_sale_cost else "NULL"
    dtype_expr = "l.device_type" if has_lot_dtype else "''"
    exp_join = "LEFT JOIN export_lines e ON e.sale=s.id" if has_exp else ""
    exp_cost_expr = "e.unit_cost" if has_exp else "NULL"
    rate_join = "LEFT JOIN customer_v2_sale_rates sr ON sr.batch=e.batch" if (has_exp and has_rates) else ""
    batch_rate_expr = "sr.rate" if (has_exp and has_rates) else "NULL"

    rows_data = core.rows(
        c,
        f"""
        SELECT
            s.id AS sale_id,
            s.dt AS dt,
            s.model AS model,
            s.usd_cents AS unit_price_usd_cents,
            {fx_expr} AS sale_fx_rate,
            {cost_expr} AS sale_cost_krw,
            {exp_cost_expr} AS export_cost_krw,
            {batch_rate_expr} AS batch_fx_rate,
            MIN(a.lot) AS lot_id,
            SUM(a.qty - a.returned) AS active_qty,
            l.qty AS lot_qty,
            l.cost AS lot_cost,
            l.cpu, l.gpu, l.ram, l.ssd, l.display, l.os, l.color,
            {dtype_expr} AS raw_device_type
        FROM sales s
        JOIN allocations a ON a.sale=s.id
        JOIN lots l ON l.id=a.lot
        {exp_join}
        {rate_join}
        WHERE s.customer=?
        GROUP BY s.id
        HAVING SUM(a.qty - a.returned) > 0
        ORDER BY s.dt ASC, s.id ASC
        """,
        (k,),
    )

    explicit_by_sale = {}
    if has_sip:
        for r in core.rows(
            c,
            """
            SELECT sp.sale, COALESCE(SUM(sp.amount_usd_cents), 0) AS paid
            FROM sale_item_payments sp
            JOIN sales s ON s.id=sp.sale
            WHERE s.customer=?
            GROUP BY sp.sale
            """,
            (k,),
        ):
            explicit_by_sale[r["sale"]] = int(r["paid"])

    total_explicit = sum(explicit_by_sale.values())
    total_all_paid = c.execute(
        "SELECT COALESCE(SUM(amount), 0) FROM customer_payments WHERE customer=?", (k,)
    ).fetchone()[0]
    effective_paid = max(0, int(total_all_paid) - int(exclude_payment_usd_cents))
    legacy_unallocated = max(0, effective_paid - total_explicit)

    schedule = []
    line_amounts = _has_table(c, "sale_line_amounts")
    for r in rows_data:
        active_qty = int(r["active_qty"])
        unit_price = int(r["unit_price_usd_cents"])
        total_usd = active_qty * unit_price
        if line_amounts:
            total_usd = core.line_amount(c, r["sale_id"], active_qty, active_qty, unit_price)
        paid = min(total_usd, explicit_by_sale.get(r["sale_id"], 0))
        if legacy_unallocated > 0 and paid < total_usd:
            take = min(legacy_unallocated, total_usd - paid)
            paid += take
            legacy_unallocated -= take
        remaining = max(0, total_usd - paid)
        status = "paid" if remaining == 0 else ("partial" if paid > 0 else "unpaid")
        fx_val = r["sale_fx_rate"]
        if fx_val is None and r["batch_fx_rate"]:
            try:
                fx_val = float(r["batch_fx_rate"])
            except (ValueError, TypeError):
                fx_val = None
        cost_krw = r["sale_cost_krw"]
        if cost_krw is None:
            cost_krw = r["export_cost_krw"]
        if cost_krw is None and r["lot_qty"]:
            cost_krw = round(int(r["lot_cost"]) * active_qty / int(r["lot_qty"]))
        specs = " ".join(str(r[f] or "") for f in ("cpu", "gpu", "ram", "ssd", "display", "os", "color"))
        schedule.append(
            {
                "sale_id": r["sale_id"],
                "lot_id": r["lot_id"],
                "dt": r["dt"],
                "model": r["model"],
                "device_type": core.infer_device_type(r["model"], specs, r["raw_device_type"]),
                "qty": active_qty,
                "unit_price_usd_cents": unit_price,
                "total_usd_cents": total_usd,
                "paid_usd_cents": paid,
                "remaining_usd_cents": remaining,
                "status": status,
                "fx_rate": fx_val,
                "cost_krw": int(cost_krw) if cost_krw is not None else 0,
            }
        )
    return schedule


def _record_fifo_allocations(c, group_id, customer_id, amount_usd_cents, won_krw, fx_rate_float, dt):
    """Allocate a customer payment strictly FIFO across oldest unpaid sale items."""
    init(c)
    schedule = item_debt_schedule(c, customer_id, exclude_payment_usd_cents=amount_usd_cents)
    left = int(amount_usd_cents)
    allocs = []
    for item in schedule:
        if left <= 0:
            break
        rem = item["remaining_usd_cents"]
        if rem <= 0:
            continue
        take = min(left, rem)
        allocs.append((item["sale_id"], take))
        left -= take
    if not allocs:
        return
    krw_parts = export_sales.allocate(int(won_krw), [t for _, t in allocs]) if won_krw else [0] * len(allocs)
    for (sale_id, usd_part), krw_part in zip(allocs, krw_parts):
        c.execute(
            "INSERT INTO sale_item_payments(payment_group,sale,amount_usd_cents,amount_krw,fx_rate,dt) VALUES(?,?,?,?,?,?)",
            (group_id, sale_id, usd_part, krw_part, float(fx_rate_float), dt),
        )


def debt_pay(c, args):
    """Pay customer debt in USD or KRW with FX rate; allocates strictly FIFO across items."""
    customer_id, amount, currency, fx_rate, dt, _note = args
    k = core.num(customer_id)
    curr = str(currency or "USD").strip().upper()
    if curr not in ("USD", "KRW"):
        raise ValueError("Valyuta USD yoki KRW bo‘lishi kerak.")
    r = rate(fx_rate)
    dt = export_sales.valid_date(dt or core.today())
    opening = core.customer_balance(c, k)
    if curr == "KRW":
        w = export_sales.won(amount)
        usd_cents = int((Decimal(w) / r * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
        if usd_cents <= 0:
            raise ValueError("To‘lov summasi juda kichik.")
        # Allow exact KRW payoff of full debt even if +/-1 cent rounding occurs.
        exact_full_krw = int((Decimal(opening) * r / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
        if usd_cents == opening + 1 and w == exact_full_krw:
            usd_cents = opening
        orig_amount = w
    else:
        usd_cents = export_sales.cents(amount)
        w = export_sales.won(str((Decimal(usd_cents) * r / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)))
        orig_amount = usd_cents
    g = payment(c, [str(k), str(Decimal(usd_cents) / 100), dt, str(r), dt, str(w)])
    c.execute(
        "UPDATE customer_v2_payments SET currency=?, original_amount=? WHERE id=?",
        (curr, orig_amount, g),
    )
    return g


SHOP_CUSTOMER = "Do‘kon"


def is_shop_customer(name):
    """The shop is offered among sale customers, but its goods go to the separate shop stock."""
    text = unicodedata.normalize("NFKC", str(name or "")).casefold()
    for mark in ("‘", "’", "ʻ", "ʼ", "`", "'"):
        text = text.replace(mark, "")
    return text.replace(" ", "") in {"dokon", "дукон", "магазин"}


def shop_cart_transfer(c, dt, payload):
    """Move cart goods into the shop at base cost plus cargo, with the exchange rate used.

    No markup and no customer sale: rows go to shop_stock only, so shop sales, expenses and
    profit stay in the separate shop account. Returns None (no customer receipt batch).
    """
    if not isinstance(payload, dict) or payload.get("mode") != "priced":
        raise ValueError("Savatcha ma’lumoti noto‘g‘ri.")
    r = rate(payload.get("fx_rate"))
    cargo_mode = str(payload.get("cargo_mode") or "kg").strip().lower()
    if cargo_mode not in ("kg", "total"):
        raise ValueError("Kargo turi noto‘g‘ri.")
    cargo_raw = str(payload.get("cargo_value") or "0").strip().replace(",", ".")
    try:
        cargo_dec = Decimal(cargo_raw) if cargo_raw else Decimal("0")
    except InvalidOperation:
        raise ValueError("Kargo narxi noto‘g‘ri.") from None
    if not cargo_dec.is_finite() or cargo_dec < 0 or cargo_dec > Decimal("10000000"):
        raise ValueError("Kargo narxi noto‘g‘ri.")
    items = payload.get("items")
    if not isinstance(items, list) or not 1 <= len(items) <= 50:
        raise ValueError("1–50 ta mahsulot tanlang.")

    import release

    init(c)
    release.init(c)
    stock = {row["id"]: row for row in core.inventory(c)}
    used = set()
    rows_out = []
    total_weight_g = 0
    for entry in items:
        if not isinstance(entry, dict):
            raise ValueError("Mahsulot maydonlari noto‘g‘ri.")
        qty = core.num(entry.get("qty"))
        lots = entry.get("lots")
        if not isinstance(lots, list) or not lots:
            raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
        lot_ids = [core.num(x) for x in lots]
        for lot_id in lot_ids:
            lot = stock.get(lot_id)
            if lot_id in used or not lot or lot["available"] <= 0 or lot["dt"][:10] > dt:
                raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
            used.add(lot_id)
        if qty > sum(stock[lot_id]["available"] for lot_id in lot_ids):
            raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
        weight_raw = str(entry.get("weight_kg") or "0").strip().replace(",", ".")
        unit_weight_g = export_sales.dec_scaled(weight_raw, 1000, 10**7, "Vazn", True) if weight_raw else 0
        total_weight_g += unit_weight_g * qty

        left = qty
        for lot in (l for l in stock.values() if l["id"] in set(lot_ids)):
            if left <= 0:
                break
            take = min(left, lot["available"])
            consumed = lot["picked"] - lot["available"]
            base = lot["cost"] // lot["qty"]
            rem = lot["cost"] % lot["qty"]
            cost_krw = base * take + max(0, min(consumed + take, rem) - min(consumed, rem))
            rows_out.append(dict(lot=lot, qty=take, cost_krw=cost_krw, weight_g=unit_weight_g * take))
            left -= take

    if len(rows_out) > 200:
        raise ValueError("Juda ko‘p mahsulot.")

    if cargo_mode == "kg":
        total_cargo_usd = cargo_dec * Decimal(total_weight_g) / Decimal(1000)
    else:
        total_cargo_usd = cargo_dec
    total_cargo_usd_cents = int((total_cargo_usd * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    total_cargo_krw = int((total_cargo_usd * r).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    cargo_weights = [x["weight_g"] for x in rows_out] if total_weight_g > 0 else [x["qty"] for x in rows_out]
    line_cargos_krw = _split(total_cargo_krw, cargo_weights) if total_cargo_krw > 0 else [0] * len(rows_out)
    line_cargos_usd = _split(total_cargo_usd_cents, cargo_weights) if total_cargo_usd_cents > 0 else [0] * len(rows_out)

    for x, cg_krw, cg_usd in zip(rows_out, line_cargos_krw, line_cargos_usd):
        core.insert(
            c,
            "INSERT INTO shop_stock(lot,qty,cost,dt,cargo_krw,cargo_usd_cents,fx_rate,weight_g) VALUES(?,?,?,?,?,?,?,?)",
            (x["lot"]["id"], x["qty"], x["cost_krw"], dt, cg_krw, cg_usd, str(r), x["weight_g"]),
        )
    return None


def cart_sell(c, args):
    """Create a multi-item Ombor cart sale in USD with FX rate and optional full/partial nasiya payment."""
    if len(args) == 8:
        args = [*args, "", "KRW"]
    (
        name,
        dt,
        items_json,
        fx_rate,
        payment_mode,
        paid_amount,
        paid_currency,
        paid_fx_rate,
        cargo_amount,
        cargo_currency,
    ) = args
    name = core.val(name, "Mijoz")
    dt = export_sales.valid_date(dt or core.today())
    if is_shop_customer(name):
        try:
            shop_probe = json.loads(items_json)
        except json.JSONDecodeError:
            raise ValueError("Savatcha ma’lumoti noto‘g‘ri.") from None
        return shop_cart_transfer(c, dt, shop_probe)
    try:
        probe = json.loads(items_json)
    except json.JSONDecodeError:
        probe = None
    if isinstance(probe, dict) and probe.get("mode") == "priced":
        return priced_cart_sell(c, name, dt, probe, payment_mode, paid_amount, paid_currency, paid_fx_rate)
    if isinstance(probe, dict) and probe.get("mode") == "agreed":
        return agreed_cart_sell(c, name, dt, probe, payment_mode, paid_amount, paid_currency, paid_fx_rate)
    r = rate(fx_rate)
    mode = str(payment_mode or "full").strip().lower()
    if mode not in ("full", "nasiya"):
        raise ValueError("To‘lov turi noto‘g‘ri.")
    try:
        items = json.loads(items_json)
    except json.JSONDecodeError:
        raise ValueError("Savatcha ma’lumoti noto‘g‘ri.") from None
    if not isinstance(items, list) or not 1 <= len(items) <= 50:
        raise ValueError("1–50 ta mahsulot tanlang.")

    stock = {row["id"]: row for row in core.inventory(c)}
    used = set()
    prepared = []
    for entry in items:
        if not isinstance(entry, dict):
            raise ValueError("Mahsulot maydonlari noto‘g‘ri.")
        lot_id = core.num(entry.get("lot_id"))
        qty = core.num(entry.get("qty"))
        unit_price_cents = export_sales.cents(str(entry.get("unit_price_usd", "")))
        lot = stock.get(lot_id)
        if lot_id in used or not lot or qty > lot["available"] or lot["dt"][:10] > dt:
            raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
        if qty * unit_price_cents > 10**12:
            raise ValueError("Sotuv summasi juda katta.")
        used.add(lot_id)
        consumed = lot["picked"] - lot["available"]
        base = lot["cost"] // lot["qty"]
        rem = lot["cost"] % lot["qty"]
        cost_krw = base * qty + max(0, min(consumed + qty, rem) - min(consumed, rem))
        prepared.append((lot, qty, unit_price_cents, cost_krw))

    cargo_currency = str(cargo_currency or "KRW").strip().upper() or "KRW"
    if cargo_currency not in ("USD", "KRW"):
        raise ValueError("Kargo valyutasi USD yoki KRW bo‘lishi kerak.")
    cargo_raw = str(cargo_amount or "").strip()
    cargo_krw = 0
    cargo_usd_cents = 0
    if cargo_raw:
        if cargo_currency == "USD":
            cargo_usd_cents = export_sales.cents(cargo_raw)
            cargo_krw = None
        else:
            cargo_krw = export_sales.won(cargo_raw, True)

    init(c)
    k = core.customer(c, name)
    opening = core.customer_balance(c, k)
    batch = core.insert(
        c,
        "INSERT INTO export_batches(customer,dt,cargo_krw,other_krw,cost_note,cargo_usd_cents,cargo_currency) VALUES(?,?,?,0,'Ombor savatcha',?,?)",
        (k, dt, cargo_krw, cargo_usd_cents, cargo_currency),
    )
    c.execute("INSERT INTO customer_v2_sale_rates VALUES(?,?)", (batch, str(r)))
    _save_last_fx_rate(c, str(r))

    for lot, qty, unit_price_cents, cost_krw in prepared:
        sid = core.sale(c, name, lot["model"], qty, str(Decimal(unit_price_cents) / 100), dt, [lot["id"]])
        c.execute("UPDATE sales SET fx_rate=?, cost_krw=? WHERE id=?", (float(r), cost_krw, sid))
        c.execute(
            "INSERT INTO export_lines VALUES(?,?,?,?,?,?,?,?)",
            (sid, batch, lot["id"], qty, cost_krw, 0, 0, unit_price_cents),
        )

    batch_total = sum(qty * unit_price_cents for _, qty, unit_price_cents, _ in prepared)
    paid_now = _apply_sale_payment(
        c, k, dt, opening, batch_total, mode, paid_amount, paid_currency, paid_fx_rate, str(r)
    )
    v = export_sales.get_batch(c, batch)
    payments_snap = [{"dt": dt, "amount": paid_now}] if paid_now > 0 else []
    snapshot(c, k, "sale", batch, dt, opening, [{**public_line(x), "dt": dt} for x in v["lines"]], payments_snap)
    return batch


DETAILS_SCHEMA = (
    "CREATE TABLE IF NOT EXISTS sale_line_details(sale INTEGER PRIMARY KEY REFERENCES sales(id), "
    "weight_g INTEGER NOT NULL DEFAULT 0, cargo_amount REAL NOT NULL DEFAULT 0, "
    "cargo_currency TEXT NOT NULL DEFAULT 'KRW', cargo_krw INTEGER, fx_rate TEXT NOT NULL DEFAULT '')"
)


def _split(total, weights):
    return export_sales.allocate(int(total), [int(w) for w in weights])


def agreed_cart_sell(c, name, dt, payload, payment_mode, paid_amount, paid_currency, paid_fx_rate):
    """Warehouse sale with one agreed total (USD) and per-model weight, cargo and exchange rate.

    payload = {"mode": "agreed", "total_usd": "1234.50", "items": [
        {"lots": [ids], "qty": n, "weight_kg": "", "cargo": "", "cargo_currency": "KRW"|"USD", "fx_rate": "1380"}]}
    The agreed total is split across the sale rows by quantity and stored exactly in sale_line_amounts.
    """
    mode = str(payment_mode or "full").strip().lower()
    if mode not in ("full", "nasiya"):
        raise ValueError("To‘lov turi noto‘g‘ri.")
    total_cents = export_sales.cents(str(payload.get("total_usd", "")).strip())
    if total_cents <= 0:
        raise ValueError("Kelishilgan summani kiriting.")
    items = payload.get("items")
    if not isinstance(items, list) or not 1 <= len(items) <= 50:
        raise ValueError("1–50 ta mahsulot tanlang.")
    init(c)
    c.execute(DETAILS_SCHEMA)
    stock = {row["id"]: row for row in core.inventory(c)}
    used = set()
    rows_out = []  # one per lot: dict
    for entry in items:
        if not isinstance(entry, dict):
            raise ValueError("Mahsulot maydonlari noto‘g‘ri.")
        qty = core.num(entry.get("qty"))
        lots = entry.get("lots")
        if not isinstance(lots, list) or not lots:
            raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
        lot_ids = [core.num(x) for x in lots]
        chosen = []
        for lot_id in lot_ids:
            lot = stock.get(lot_id)
            if lot_id in used or not lot or lot["available"] <= 0 or lot["dt"][:10] > dt:
                raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
            used.add(lot_id)
            chosen.append(lot)
        if qty > sum(l["available"] for l in chosen):
            raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
        r = rate(entry.get("fx_rate"))
        weight_raw = str(entry.get("weight_kg") or "").strip().replace(",", ".")
        weight_g = export_sales.dec_scaled(weight_raw, 1000, 10**7, "Vazn", True) if weight_raw else 0
        cargo_currency = str(entry.get("cargo_currency") or "KRW").strip().upper() or "KRW"
        if cargo_currency not in ("USD", "KRW"):
            raise ValueError("Kargo valyutasi USD yoki KRW bo‘lishi kerak.")
        cargo_raw = str(entry.get("cargo") or "").strip().replace(",", ".")
        cargo_value = 0.0
        if cargo_raw:
            try:
                cargo_value = float(Decimal(cargo_raw))
            except InvalidOperation:
                raise ValueError("Kargo narxi noto‘g‘ri.") from None
            if cargo_value < 0 or cargo_value > 10**10:
                raise ValueError("Kargo narxi noto‘g‘ri.")
        if cargo_currency == "KRW":
            cargo_krw = int(Decimal(str(cargo_value)).quantize(Decimal(1), rounding=ROUND_HALF_UP))
        else:
            cargo_krw = int((Decimal(str(cargo_value)) * r).quantize(Decimal(1), rounding=ROUND_HALF_UP))
        # FIFO inside the chosen lots (inventory is ordered by purchase date).
        order = [l for l in stock.values() if l["id"] in set(lot_ids)]
        left = qty
        parts = []
        for lot in order:
            if left <= 0:
                break
            take = min(left, lot["available"])
            consumed = lot["picked"] - lot["available"]
            base = lot["cost"] // lot["qty"]
            rem = lot["cost"] % lot["qty"]
            cost_krw = base * take + max(0, min(consumed + take, rem) - min(consumed, rem))
            parts.append([lot, take, cost_krw])
            left -= take
        takes = [p[1] for p in parts]
        weights = _split(weight_g, takes) if weight_g else [0] * len(parts)
        cargos = _split(cargo_krw, takes) if cargo_krw else [0] * len(parts)
        for (lot, take, cost_krw), wg, cg in zip(parts, weights, cargos):
            rows_out.append(
                dict(
                    lot=lot,
                    qty=take,
                    cost_krw=cost_krw,
                    weight_g=wg,
                    cargo_krw=cg,
                    fx=r,
                    cargo_value=cargo_value,
                    cargo_currency=cargo_currency,
                )
            )
    if len(rows_out) > 200:
        raise ValueError("Juda ko‘p mahsulot.")
    line_totals = _split(total_cents, [x["qty"] for x in rows_out])

    k = core.customer(c, name)
    opening = core.customer_balance(c, k)
    batch = core.insert(
        c,
        "INSERT INTO export_batches(customer,dt,cargo_krw,other_krw,cost_note,cargo_usd_cents,cargo_currency) VALUES(?,?,0,0,'Ombor savatcha',0,'KRW')",
        (k, dt),
    )
    first_rate = rows_out[0]["fx"]
    c.execute("INSERT INTO customer_v2_sale_rates VALUES(?,?)", (batch, str(first_rate)))
    _save_last_fx_rate(c, str(first_rate))
    sale_cols = {r[1] for r in c.execute("PRAGMA table_info(sales)")}
    for x, line_total in zip(rows_out, line_totals):
        lot, qty = x["lot"], x["qty"]
        unit = max(1, int((Decimal(line_total) / qty).quantize(Decimal(1), rounding=ROUND_HALF_UP)))
        sid = core.sale(c, name, lot["model"], qty, str(Decimal(unit) / 100), dt, [lot["id"]])
        c.execute(
            "INSERT INTO export_lines VALUES(?,?,?,?,?,?,?,?)",
            (sid, batch, lot["id"], qty, x["cost_krw"], x["weight_g"], 0, unit),
        )
        c.execute("INSERT INTO sale_line_amounts(sale,line_usd_cents,qty) VALUES(?,?,?)", (sid, line_total, qty))
        c.execute(
            "INSERT INTO sale_line_details(sale,weight_g,cargo_amount,cargo_currency,cargo_krw,fx_rate) VALUES(?,?,?,?,?,?)",
            (sid, x["weight_g"], x["cargo_value"], x["cargo_currency"], x["cargo_krw"], str(x["fx"])),
        )
        if "fx_rate" in sale_cols:
            c.execute("UPDATE sales SET fx_rate=? WHERE id=?", (float(x["fx"]), sid))
        if "cost_krw" in sale_cols:
            c.execute("UPDATE sales SET cost_krw=? WHERE id=?", (x["cost_krw"], sid))

    paid_now = _apply_sale_payment(
        c, k, dt, opening, total_cents, mode, paid_amount, paid_currency, paid_fx_rate, str(first_rate)
    )
    v = export_sales.get_batch(c, batch)
    payments_snap = [{"dt": dt, "amount": paid_now}] if paid_now > 0 else []
    snapshot(c, k, "sale", batch, dt, opening, [{**public_line(x), "dt": dt} for x in v["lines"]], payments_snap)
    return batch


def _apply_sale_payment(c, k, dt, opening, total_cents, mode, paid_amount, paid_currency, paid_fx_rate, default_fx):
    """Apply upfront payment for a new sale. Returns paid USD cents (0 if covered by advance or on credit)."""
    p_curr = str(paid_currency or "USD").strip().upper()
    if p_curr not in ("USD", "KRW"):
        raise ValueError("Valyuta USD yoki KRW bo‘lishi kerak.")
    p_rate_str = str(paid_fx_rate).strip() if str(paid_fx_rate or "").strip() else str(default_fx)
    if mode in ("full", "all"):
        # "all" pays this sale plus any previous debt; "full" pays only this cargo (net of any existing advance).
        due_cents = max(0, opening + total_cents) if mode == "all" else max(0, total_cents + min(0, opening))
        if due_cents <= 0:
            return 0
        pr = rate(p_rate_str)
        if p_curr == "KRW":
            pay_krw = int((Decimal(due_cents) * pr / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
            g = debt_pay(c, [str(k), str(pay_krw), "KRW", str(pr), dt, "Savatcha to‘liq to‘lov"])
        else:
            g = debt_pay(c, [str(k), str(Decimal(due_cents) / 100), "USD", str(pr), dt, "Savatcha to‘liq to‘lov"])
        row = c.execute("SELECT amount FROM customer_v2_payments WHERE id=?", (g,)).fetchone()
        return int(row[0]) if row else due_cents
    raw_paid = str(paid_amount or "").strip()
    if not raw_paid:
        return 0
    try:
        parsed_paid = Decimal(raw_paid)
    except InvalidOperation:
        raise ValueError("Olingan summa noto‘g‘ri.") from None
    if parsed_paid < 0:
        raise ValueError("Olingan summa manfiy bo‘lmasin.")
    if parsed_paid == 0:
        return 0
    g = debt_pay(c, [str(k), raw_paid, p_curr, p_rate_str, dt, "Savatcha to‘lov"])
    row = c.execute("SELECT amount FROM customer_v2_payments WHERE id=?", (g,)).fetchone()
    return int(row[0]) if row else 0


def priced_cart_sell(c, name, dt, payload, payment_mode, paid_amount, paid_currency, paid_fx_rate):
    """Warehouse/Sales multi-item sale with per-model unit price (USD), weight (kg), cargo ($/kg or total $), and FIFO lots."""
    mode = str(payment_mode or "nasiya").strip().lower()
    if mode not in ("full", "all", "nasiya"):
        raise ValueError("To‘lov turi noto‘g‘ri.")
    r = rate(payload.get("fx_rate"))
    cargo_mode = str(payload.get("cargo_mode") or "kg").strip().lower()
    if cargo_mode not in ("kg", "total"):
        raise ValueError("Kargo turi noto‘g‘ri.")
    cargo_raw = str(payload.get("cargo_value") or "0").strip().replace(",", ".")
    try:
        cargo_dec = Decimal(cargo_raw) if cargo_raw else Decimal("0")
    except InvalidOperation:
        raise ValueError("Kargo narxi noto‘g‘ri.") from None
    if not cargo_dec.is_finite() or cargo_dec < 0 or cargo_dec > Decimal("10000000"):
        raise ValueError("Kargo narxi noto‘g‘ri.")

    items = payload.get("items")
    if not isinstance(items, list) or not 1 <= len(items) <= 50:
        raise ValueError("1–50 ta mahsulot tanlang.")

    init(c)
    c.execute(DETAILS_SCHEMA)
    stock = {row["id"]: row for row in core.inventory(c)}
    used = set()
    rows_out = []
    total_weight_g = 0

    for entry in items:
        if not isinstance(entry, dict):
            raise ValueError("Mahsulot maydonlari noto‘g‘ri.")
        qty = core.num(entry.get("qty"))
        unit_price_cents = export_sales.cents(str(entry.get("unit_price_usd", "")).strip().replace(",", "."))
        if qty * unit_price_cents > 10**12:
            raise ValueError("Sotuv summasi juda katta.")
        lots = entry.get("lots")
        if not isinstance(lots, list) or not lots:
            raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
        lot_ids = [core.num(x) for x in lots]
        chosen = []
        for lot_id in lot_ids:
            lot = stock.get(lot_id)
            if lot_id in used or not lot or lot["available"] <= 0 or lot["dt"][:10] > dt:
                raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
            used.add(lot_id)
            chosen.append(lot)
        if qty > sum(l["available"] for l in chosen):
            raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
        weight_raw = str(entry.get("weight_kg") or "0").strip().replace(",", ".")
        unit_weight_g = export_sales.dec_scaled(weight_raw, 1000, 10**7, "Vazn", True) if weight_raw else 0
        total_weight_g += unit_weight_g * qty

        order = [l for l in stock.values() if l["id"] in set(lot_ids)]
        left = qty
        for lot in order:
            if left <= 0:
                break
            take = min(left, lot["available"])
            consumed = lot["picked"] - lot["available"]
            base = lot["cost"] // lot["qty"]
            rem = lot["cost"] % lot["qty"]
            cost_krw = base * take + max(0, min(consumed + take, rem) - min(consumed, rem))
            rows_out.append(
                dict(
                    lot=lot,
                    qty=take,
                    unit_price_cents=unit_price_cents,
                    cost_krw=cost_krw,
                    unit_weight_g=unit_weight_g,
                    weight_g=unit_weight_g * take,
                )
            )
            left -= take

    if len(rows_out) > 200:
        raise ValueError("Juda ko‘p mahsulot.")

    if cargo_mode == "kg":
        tariff_usd = cargo_dec
        total_cargo_usd = tariff_usd * Decimal(total_weight_g) / Decimal(1000)
    else:
        total_cargo_usd = cargo_dec
        tariff_usd = (cargo_dec * Decimal(1000) / Decimal(total_weight_g)) if total_weight_g > 0 else Decimal("0")

    tariff_cents = int((tariff_usd * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    total_cargo_usd_cents = int((total_cargo_usd * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    total_cargo_krw = int((total_cargo_usd * r).quantize(Decimal(1), rounding=ROUND_HALF_UP))

    cargo_weights = [x["weight_g"] for x in rows_out] if total_weight_g > 0 else [x["qty"] for x in rows_out]
    line_cargos_krw = _split(total_cargo_krw, cargo_weights) if total_cargo_krw > 0 else [0] * len(rows_out)
    line_cargos_usd_cents = (
        _split(total_cargo_usd_cents, cargo_weights) if total_cargo_usd_cents > 0 else [0] * len(rows_out)
    )

    k = core.customer(c, name)
    opening = core.customer_balance(c, k)
    batch = core.insert(
        c,
        "INSERT INTO export_batches(customer,dt,cargo_krw,other_krw,cost_note,cargo_usd_cents,cargo_currency) VALUES(?,?,?,0,'Sotuv',?,'USD')",
        (k, dt, total_cargo_krw, total_cargo_usd_cents),
    )
    c.execute("INSERT INTO customer_v2_sale_rates VALUES(?,?)", (batch, str(r)))
    _save_last_fx_rate(c, str(r))

    sale_cols = {col[1] for col in c.execute("PRAGMA table_info(sales)")}
    total_cents = 0
    for x, cg_krw, cg_usd_c in zip(rows_out, line_cargos_krw, line_cargos_usd_cents):
        lot, qty, unit = x["lot"], x["qty"], x["unit_price_cents"]
        total_cents += qty * unit
        sid = core.sale(c, name, lot["model"], qty, str(Decimal(unit) / 100), dt, [lot["id"]])
        unit_cost_usd = Decimal(x["cost_krw"]) / qty / r + Decimal(cg_usd_c) / qty / 100
        offer_cents = max(0, int((unit_cost_usd * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)))
        c.execute(
            "INSERT INTO export_lines VALUES(?,?,?,?,?,?,?,?)",
            (sid, batch, lot["id"], qty, x["cost_krw"], x["weight_g"], tariff_cents, offer_cents),
        )
        c.execute(
            "INSERT INTO sale_line_details(sale,weight_g,cargo_amount,cargo_currency,cargo_krw,fx_rate) VALUES(?,?,?,?,?,?)",
            (sid, x["weight_g"], float(Decimal(cg_usd_c) / 100), "USD", cg_krw, str(r)),
        )
        if "fx_rate" in sale_cols:
            c.execute("UPDATE sales SET fx_rate=? WHERE id=?", (float(r), sid))
        if "cost_krw" in sale_cols:
            c.execute("UPDATE sales SET cost_krw=? WHERE id=?", (x["cost_krw"], sid))

    paid_now = _apply_sale_payment(
        c, k, dt, opening, total_cents, mode, paid_amount, paid_currency, paid_fx_rate, str(r)
    )
    v = export_sales.get_batch(c, batch)
    payments_snap = [{"dt": dt, "amount": paid_now}] if paid_now > 0 else []
    snapshot(c, k, "sale", batch, dt, opening, [{**public_line(x), "dt": dt} for x in v["lines"]], payments_snap)
    return batch


def _norm_model(text):
    return re.sub(r"[^\w]", "", unicodedata.normalize("NFKC", str(text or "")).casefold())


def suggested_prices(c):
    """Return suggested USD unit sale prices for in-stock models from recent sales and Bekzod's catalogs."""
    catalog = {}
    bot_dir = Path(__file__).resolve().parents[1] / "bot"
    for fname in ("legacy_prices.json", "bekzod_sheet2_prices.json"):
        path = bot_dir / fname
        try:
            rows = json.loads(path.read_text(encoding="utf-8"))
        except (FileNotFoundError, OSError, json.JSONDecodeError):
            continue
        for row in rows:
            sell = row.get("sell_usd")
            if sell is None:
                continue
            try:
                val = round(float(sell), 2)
            except (TypeError, ValueError):
                continue
            if val <= 0:
                continue
            for key_name in (row.get("model"), row.get("raw_model")):
                nk = _norm_model(key_name)
                if nk:
                    catalog[nk] = val

    prices = {}
    seen = set()
    for lot in core.inventory(c):
        if lot["available"] <= 0:
            continue
        model = str(lot["model"] or "").strip()
        if not model or model in seen:
            continue
        seen.add(model)
        recent = c.execute(
            "SELECT usd_cents FROM sales WHERE LOWER(model)=LOWER(?) AND usd_cents>0 ORDER BY dt DESC, id DESC LIMIT 1",
            (model,),
        ).fetchone()
        if recent and recent[0]:
            prices[model] = round(int(recent[0]) / 100, 2)
            continue
        nk = _norm_model(model)
        if nk in catalog:
            prices[model] = catalog[nk]
    return {"today": core.today(), "last_fx_rate": last_fx_rate(c), "prices": prices}


def add_customer(c, args):
    """Create a customer without a sale."""
    name = core.val(args[0], "Mijoz")
    if c.execute("SELECT 1 FROM customers WHERE name=? COLLATE NOCASE", (name,)).fetchone():
        raise ValueError("Bunday mijoz allaqachon bor.")
    return core.customer(c, name)
