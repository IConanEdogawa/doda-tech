"""Separate shop receivables. USD cents, exact actual KRW receipts, no export ledger mutations."""

import core
import export_sales
import release


def init(c):
    core.ensure_schema(c)


def linked(c, sid):
    return release.has(c, "shop_credit_sales") and bool(
        c.execute("SELECT 1 FROM shop_credit_sales WHERE sale=?", (sid,)).fetchone()
    )


def sell(c, args):
    stock, qty, price, dt, name = args
    name = core.val(name.strip(), "Mijoz")
    key = " ".join(name.split()).casefold()
    init(c)
    c.execute(
        "INSERT INTO shop_credit_customers(name,name_key) VALUES(?,?) ON CONFLICT(name_key) DO NOTHING", (name, key)
    )
    customer = core.one(c, "SELECT id FROM shop_credit_customers WHERE name_key=?", (key,))[0]
    sid = release.shop_sell(c, [stock, qty, price, "0", dt])
    c.execute("INSERT INTO shop_credit_sales VALUES(?,?)", (sid, customer))
    return sid


def view(c, admin=True):
    if not release.has(c, "shop_credit_sales"):
        return []
    out = []
    for u in core.rows(c, "SELECT * FROM shop_credit_customers ORDER BY name"):
        lines = []
        for s in core.rows(
            c,
            """SELECT s.id,s.qty,s.price,s.dt,l.model FROM shop_credit_sales z JOIN shop_sales s ON s.id=z.sale JOIN shop_stock t ON t.id=s.stock JOIN lots l ON l.id=t.lot WHERE z.customer=? ORDER BY s.dt,s.id""",
            (u["id"],),
        ):
            p = [
                dict(x)
                for x in core.rows(
                    c, "SELECT id,amount,won,dt FROM shop_credit_payments WHERE sale=? ORDER BY dt,id", (s["id"],)
                )
            ]
            paid = sum(x["amount"] for x in p)
            total = s["qty"] * s["price"]
            row = {**dict(s), "total": total, "paid": paid, "balance": total - paid, "payments": p}
            if not admin:
                row["payments"] = [{k: v for k, v in x.items() if k != "won"} for x in p]
            lines.append(row)
        out.append(
            {
                "id": u["id"],
                "name": u["name"],
                "total": sum(x["total"] for x in lines),
                "paid": sum(x["paid"] for x in lines),
                "balance": sum(x["balance"] for x in lines),
                "sales": lines,
            }
        )
    return out


def pay(c, args):
    sid, amount, won, dt = args
    sid = core.num(sid)
    a = export_sales.cents(amount)
    w = export_sales.won(won)
    dt = export_sales.valid_date(dt)
    if not linked(c, sid):
        raise ValueError("Do‘konning qarz savdosi topilmadi.")
    s = core.one(c, "SELECT * FROM shop_sales WHERE id=?", (sid,))
    paid, actual, last = c.execute(
        "SELECT COALESCE(SUM(amount),0),COALESCE(SUM(won),0),MAX(dt) FROM shop_credit_payments WHERE sale=?", (sid,)
    ).fetchone()
    if s["won"] is not None or paid + a > s["qty"] * s["price"] or dt < s["dt"] or (last and dt < last):
        raise ValueError("To‘lov summasi yoki sanasi mos emas.")
    p = core.insert(c, "INSERT INTO shop_credit_payments(sale,amount,won,dt) VALUES(?,?,?,?)", (sid, a, w, dt))
    if paid + a == s["qty"] * s["price"]:
        c.execute("UPDATE shop_sales SET won=?,exchange_dt=? WHERE id=?", (actual + w, dt, sid))
    return p


def exchange(c, args):
    if linked(c, core.num(args[0])):
        raise ValueError("Qarz savdosining tushumini Mijozlar bo‘limidan kiriting.")
    return release.shop_exchange(c, args)
