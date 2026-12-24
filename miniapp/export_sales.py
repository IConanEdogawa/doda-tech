"""Admin export ledger. Existing sales/allocations remain the stock source of truth."""

import json
from decimal import Decimal, InvalidOperation

import core


def init(c):
    core.ensure_schema(c)


def exists(c):
    return c.execute("SELECT 1 FROM sqlite_master WHERE name='export_batches' AND type='table'").fetchone() is not None


def dec_scaled(x, scale, maxval, label, zero=False):
    try:
        d = Decimal(str(x).strip()) * scale
    except (InvalidOperation, ValueError):
        raise ValueError(label + " noto‘g‘ri.") from None
    if not d.is_finite() or d != d.to_integral_value() or d < 0 or (not zero and d == 0) or d > maxval:
        raise ValueError(label + " noto‘g‘ri.")
    return int(d)


def won(x, zero=False):
    return dec_scaled(x, 1, 10**13, "KRW summa", zero)


def cents(x):
    return dec_scaled(x, 100, 10**10, "USD summa")


def valid_date(x):
    if len(x) != 10 or core.day(x) != x or x > core.today():
        raise ValueError("Sana noto‘g‘ri yoki kelajakda.")
    return x


def allocate(total, weights):
    """Exact integer allocation; deterministic remainder order."""
    if not weights:
        return []
    s = sum(weights)
    if s <= 0:
        raise ValueError("Taqsimlash uchun asos yo‘q.")
    result = [total * w // s for w in weights]
    for i in sorted(range(len(weights)), key=lambda i: (-(total * weights[i] % s), i))[: total - sum(result)]:
        result[i] += 1
    return result


def create(c, args):
    name, dt, payload = args
    dt = valid_date(dt)
    items = json.loads(payload)
    if not isinstance(items, list) or not 1 <= len(items) <= 50:
        raise ValueError("1–50 ta mahsulot tanlang.")
    stock = {r["id"]: r for r in core.inventory(c)}
    lines = []
    used = set()
    for x in items:
        if not isinstance(x, list) or len(x) != 6 or any(not isinstance(v, str) or len(v) > 60 for v in x):
            raise ValueError("Mahsulot maydonlari noto‘g‘ri.")
        lot, q, weight, tariff, offer, price = x
        lot = core.num(lot)
        q = core.num(q)
        r = stock.get(lot)
        if lot in used or not r or q > r["available"] or r["dt"][:10] > dt:
            raise ValueError("Ombor qoldig‘i yoki mahsulot tanlovini tekshiring.")
        used.add(lot)
        wg = dec_scaled(weight, 1000, 10000000, "Vazn")
        tc = cents(tariff)
        oc = cents(offer)
        pc = cents(price)
        if q * pc > 10**12:
            raise ValueError("Sotuv summasi juda katta.")
        # The lot cost is total KRW. Allocate indivisible won by unit index; no rounding drift.
        consumed = r["picked"] - r["available"]
        base = r["cost"] // r["qty"]
        rem = r["cost"] % r["qty"]
        cost = base * q + max(0, min(consumed + q, rem) - min(consumed, rem))
        lines.append((r, q, wg, tc, oc, pc, cost))
    init(c)
    customer = core.customer(c, name)
    batch = core.insert(c, "INSERT INTO export_batches(customer,dt) VALUES(?,?)", (customer, dt))
    for r, q, wg, tc, oc, pc, cost in lines:
        sid = core.sale(c, name, r["model"], q, str(Decimal(pc) / 100), dt, [r["id"]])
        c.execute("INSERT INTO export_lines VALUES(?,?,?,?,?,?,?,?)", (sid, batch, r["id"], q, cost, wg, tc, oc))
    return batch


def batch_view(c, b):
    lines = [
        dict(r)
        for r in core.rows(
            c,
            """SELECT e.*,s.model,s.usd_cents,s.dt, l.cpu,l.gpu,l.ram,l.ssd,l.display,l.os,l.color,b.company,co.name company_name,a.qty-a.returned active_qty FROM export_lines e JOIN sales s ON s.id=e.sale JOIN lots l ON l.id=e.lot JOIN allocations a ON a.sale=s.id AND a.lot=l.id JOIN orders o ON o.id=l.order_id JOIN cards k ON k.id=o.card JOIN banks b ON b.id=k.bank_id JOIN companies co ON co.id=b.company WHERE e.batch=? ORDER BY e.sale""",
            (b["id"],),
        )
    ]
    approved = bool(c.execute("SELECT 1 FROM sqlite_master WHERE name='approved_returns'").fetchone())
    changed = False
    for l in lines:
        returned = l["qty"] - l["active_qty"]
        ok = (
            c.execute("SELECT COALESCE(SUM(qty),0) FROM approved_returns WHERE sale=?", (l["sale"],)).fetchone()[0]
            if approved
            else 0
        )
        if returned != ok:
            changed = True
        if returned and returned == ok:
            base, rem = divmod(l["unit_cost"], l["qty"])
            l["unit_cost"] = base * l["active_qty"] + min(l["active_qty"], rem)

    receipts = [
        dict(r)
        for r in core.rows(
            c,
            "SELECT e.*,p.amount,p.dt FROM export_receipts e JOIN customer_payments p ON p.id=e.payment WHERE e.batch=? ORDER BY p.id",
            (b["id"],),
        )
    ]
    details = {}
    if c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sale_line_details'").fetchone():
        ids = [l["sale"] for l in lines]
        if ids:
            details = {
                r["sale"]: dict(r)
                for r in c.execute(
                    "SELECT d.*, s.qty qty_sale FROM sale_line_details d JOIN sales s ON s.id=d.sale WHERE d.sale IN ("
                    + ",".join("?" for _ in ids)
                    + ")",
                    ids,
                )
            }
    for l in lines:
        l["total"] = core.line_amount(c, l["sale"], l["active_qty"], l["active_qty"], l["usd_cents"])
        d = details.get(l["sale"])
        if d:
            cargo = int(d["cargo_krw"] or 0)
            if d["qty_sale"] and l["active_qty"] < d["qty_sale"]:
                cargo = int(round(cargo * l["active_qty"] / d["qty_sale"]))
            l["line_cargo_krw"] = cargo
            l["line_fx_rate"] = d["fx_rate"]
            l["weight_g"] = d["weight_g"]
        l["estimated_freight_milli_cents"] = l["active_qty"] * l["weight_g"] * l["tariff_cents"]
    total = sum(l["total"] for l in lines)
    paid = sum(p["amount"] for p in receipts)
    krw = sum(p["won"] or 0 for p in receipts)
    pending = sum(p["amount"] for p in receipts if p["won"] is None)
    cargo_krw = settled_cargo_krw(b, paid, krw)
    # No result until actual cash, exchange and actual freight/other expenses are all known.
    ready = (
        total > 0
        and not changed
        and total == paid
        and pending == 0
        and cargo_krw is not None
        and b["other_krw"] is not None
    )
    result = []
    if ready:
        lines_active = [l for l in lines if l["active_qty"] > 0]
        revenue = allocate(krw, [l["total"] for l in lines_active])
        freight = allocate_cargo(cargo_krw, lines_active)
        if any("line_cargo_krw" in l for l in lines_active):
            freight = [int(l.get("line_cargo_krw") or 0) for l in lines_active]
        other = (
            allocate(b["other_krw"], [l["total"] for l in lines_active]) if b["other_krw"] else [0] * len(lines_active)
        )
        groups = {}
        for i, l in enumerate(lines_active):
            g = groups.setdefault(
                l["company"], dict(company=l["company_name"], revenue=0, cost=0, cargo=0, other=0, profit=0)
            )
            g["revenue"] += revenue[i]
            g["cost"] += l["unit_cost"]
            g["cargo"] += freight[i]
            g["other"] += other[i]
            g["profit"] += revenue[i] - l["unit_cost"] - freight[i] - other[i]
        result = list(groups.values())
    payload = dict(b)
    payload["cargo_krw"] = cargo_krw if cargo_krw is not None else b["cargo_krw"]
    return {
        **payload,
        "lines": lines,
        "receipts": receipts,
        "total": total,
        "paid": paid,
        "balance": total - paid,
        "krw": krw,
        "unconverted": pending,
        "changed": changed,
        "ready": ready,
        "results": result,
        "profit": sum(r["profit"] for r in result) if ready else None,
        "cargo_settled_krw": cargo_krw,
    }


def settled_cargo_krw(batch, paid, krw):
    """KRW cargo is known immediately. USD cargo converts at the payment settlement rate."""
    usd_cents = int(batch["cargo_usd_cents"] or 0) if "cargo_usd_cents" in batch.keys() else 0
    currency = (batch["cargo_currency"] if "cargo_currency" in batch.keys() else "KRW") or "KRW"
    if currency == "USD" or usd_cents:
        if paid > 0 and krw > 0:
            return int(round(usd_cents * krw / paid))
        return None
    return batch["cargo_krw"]


def allocate_cargo(cargo_krw, lines_active):
    if not cargo_krw:
        return [0] * len(lines_active)
    weights = [l["estimated_freight_milli_cents"] for l in lines_active]
    if sum(weights) <= 0:
        weights = [l["total"] for l in lines_active]
    return allocate(cargo_krw, weights)


def get_batch(c, i):
    return batch_view(
        c,
        core.one(
            c,
            "SELECT b.*,k.name FROM export_batches b JOIN customers k ON k.id=b.customer WHERE b.id=?",
            (core.num(i),),
        ),
    )


def receipt(c, args):
    i, amount, dt, actual, exchange_dt = args
    dt = valid_date(dt)
    b = get_batch(c, i)
    a = cents(amount)
    if b["changed"] or a > b["balance"] or dt < b["dt"]:
        raise ValueError("To‘lov qoldig‘i yoki sotuv sanasini tekshiring.")
    w = None if actual == "0" else won(actual)
    ex = None if w is None else valid_date(exchange_dt)
    if ex and ex < dt:
        raise ValueError("Almashtirish sanasi to‘lovdan oldin.")
    p = core.customer_pay(c, b["name"], str(Decimal(a) / 100), dt)
    c.execute("INSERT INTO export_receipts VALUES(?,?,?,?)", (p, b["id"], w, ex))
    return p


def exchange(c, args):
    i, actual, dt = args
    dt = valid_date(dt)
    p = core.one(
        c,
        "SELECT e.*,p.dt FROM export_receipts e JOIN customer_payments p ON p.id=e.payment WHERE payment=?",
        (core.num(i),),
    )
    if p["won"] is not None or dt < p["dt"]:
        raise ValueError("Kurs oldin kiritilgan yoki sana noto‘g‘ri.")
    c.execute("UPDATE export_receipts SET won=?,exchange_dt=? WHERE payment=?", (won(actual), dt, p["payment"]))
    return p["payment"]


def costs(c, args):
    i, cargo, other, note = args
    b = get_batch(c, i)
    if b["changed"]:
        raise ValueError("Sotuv qaytarilgan; hisobni tekshiring.")
    if (
        c.execute("SELECT 1 FROM sqlite_master WHERE name='partner_closed'").fetchone()
        and c.execute("SELECT 1 FROM partner_closed WHERE batch=?", (b["id"],)).fetchone()
    ):
        raise ValueError("Sheriklar ulushi tasdiqlangan. Xarajatni o‘zgartirish yopiq.")
    c.execute(
        "UPDATE export_batches SET cargo_krw=?,other_krw=?,cost_note=? WHERE id=?",
        (won(cargo, True), won(other, True), core.val(note), b["id"]),
    )
    return b["id"]


def view(c):
    batches = (
        [
            batch_view(c, b)
            for b in core.rows(
                c, "SELECT b.*,k.name FROM export_batches b JOIN customers k ON k.id=b.customer ORDER BY b.id DESC"
            )
        ]
        if exists(c)
        else []
    )
    stock = [dict(r) for r in core.inventory(c) if r["available"] > 0]
    names = {r["id"]: r["name"] for r in core.rows(c, "SELECT * FROM companies")}
    for r in stock:
        r["company_name"] = names[r["company"]]
        specs = " ".join(str(r.get(k) or "") for k in ("cpu", "gpu", "ram", "ssd", "display", "os", "color"))
        r["device_type"] = core.infer_device_type(r.get("model"), specs, r.get("device_type"))
        r["unit_cost"] = round(r["cost"] / r["qty"]) if r.get("qty") else 0
    customers = [
        {"id": r["id"], "name": r["name"], "balance": core.customer_balance(c, r["id"])}
        for r in core.rows(c, "SELECT * FROM customers ORDER BY name")
    ]
    legacy = [
        dict(r)
        for r in core.rows(
            c,
            "SELECT s.id,s.model,s.dt,s.usd_cents,k.name customer,COALESCE(SUM(a.qty-a.returned),0) qty FROM sales s JOIN customers k ON k.id=s.customer LEFT JOIN allocations a ON a.sale=s.id "
            + ("WHERE NOT EXISTS (SELECT 1 FROM export_lines e WHERE e.sale=s.id) " if exists(c) else "")
            + "GROUP BY s.id ORDER BY s.id DESC",
        )
    ]
    return {"batches": batches, "stock": stock, "customers": customers, "legacy": legacy}
