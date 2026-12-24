"""Customer-wide payment allocation and immutable public receipt snapshots."""

import json
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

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
    if a > opening:
        raise ValueError("To‘lov joriy qarzdan oshib ketdi.")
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
    legacy = opening - sum(b["balance"] for b in bs)
    if legacy < 0:
        raise ValueError("Eski umumiy to‘lovlar eksportga bog‘lanmagan. Avval eski hisobni tekshiring.")
    # The legacy balance is an aggregate, not reconstructed per-invoice. Treat it as an opening debt.
    parts = []
    left = a
    if legacy:
        last = c.execute(
            "SELECT MAX(s.dt) FROM sales s WHERE customer=? AND NOT EXISTS(SELECT 1 FROM export_lines e WHERE e.sale=s.id)",
            (k,),
        ).fetchone()[0]
        if not last or last[:10] > dt:
            raise ValueError("Eski sotuv sanasini tekshiring.")
        n = min(left, legacy)
        parts.append((None, n))
        left -= n
    for b in bs:
        if not left:
            break
        if b["dt"] > dt:
            continue
        n = min(left, b["balance"])
        if n:
            parts.append((b["id"], n))
            left -= n
    if left:
        raise ValueError("To‘lov sanasida yetarli qarz yo‘q.")
    # One logical receipt, split existing customer_payments only for allocation compatibility.
    g = core.insert(
        c,
        "INSERT INTO customer_v2_payments(customer,dt,amount,won,rate,exchange_dt) VALUES(?,?,?,?,?,?)",
        (k, dt, a, w, str(r), ex),
    )
    for (b, n), kw in zip(parts, export_sales.allocate(w, [n for b, n in parts])):
        p = core.customer_pay(c, name, str(Decimal(n) / 100), dt)
        c.execute("INSERT INTO customer_v2_parts VALUES(?,?,?)", (p, g, kw))
        if b is not None:
            c.execute("INSERT INTO export_receipts VALUES(?,?,?,?)", (p, b, kw, ex))
    if core.customer_balance(c, k) != opening - a:
        raise ValueError("Hisob mos kelmadi.")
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
        )
        for b in d["batches"]:
            if b["customer"] == x["id"] and exists(c):
                rr = c.execute("SELECT rate FROM customer_v2_sale_rates WHERE batch=?", (b["id"],)).fetchone()
                b["quote_rate"] = rr[0] if rr else None
    return d
