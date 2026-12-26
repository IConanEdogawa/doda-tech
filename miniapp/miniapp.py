"""Telegram mini-app HTTP server. Reads the bot database and serves the static UI."""

import hashlib
import hmac
import json
import logging
import os
import re
import sqlite3
import time
from contextlib import closing
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import BoundedSemaphore
from urllib.parse import parse_qsl, unquote, urlsplit

import core
import customer_v2
import export_sales
import finance_admin
import operations
import receipt_png
import release
import sale_receipt
import sales_admin
import shop_credit
import shop_desk
import stock_addresses
import worker_access
from actions import SPEC, run

TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "")
ADMIN = int(os.environ.get("ADMIN_ID", "0"))
ROOT = Path(__file__).resolve().parent
ORIGIN = "https://app.mkhold.com"


def verify(raw, token, now=None):
    if not isinstance(raw, str) or not raw or len(raw) > 16000:
        raise PermissionError("Telegram bot ichidan oching.")
    try:
        pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=True, max_num_fields=40)
        d = dict(pairs)
        if len(d) != len(pairs):
            raise ValueError()
        given = d.pop("hash")
        key = hmac.digest(b"WebAppData", token.encode(), "sha256")
        check = "\n".join(f"{k}={v}" for k, v in sorted(d.items()))
        if not hmac.compare_digest(hmac.new(key, check.encode(), hashlib.sha256).hexdigest(), given):
            raise ValueError()
        age = (time.time() if now is None else now) - int(d["auth_date"])
        if not -60 <= age <= 3600:
            raise ValueError()
        u = json.loads(d["user"])
        if type(u["id"]) is not int or u["id"] <= 0:
            raise ValueError()
        return u
    except (ValueError, KeyError, TypeError):
        raise PermissionError("Kirish tasdiqlanmadi. Ilovani qayta oching.") from None


def reversal_exists(c):
    return (
        c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pickup_reversals'").fetchone() is not None
    )


def reversal_map(c, ids):
    if not ids or not reversal_exists(c):
        return {}
    return {
        r["pickup_id"]: dict(r)
        for r in c.execute(
            "SELECT * FROM pickup_reversals WHERE pickup_id IN (" + ",".join("?" for _ in ids) + ")", ids
        )
    }


def annotate_pickups(c, events):
    reversed_events = reversal_map(c, [e["id"] for e in events])
    for e in events:
        r = reversed_events.get(e["id"])
        e["reversed"] = bool(r)
        e["reversal"] = r
        lot = core.one(c, "SELECT picked FROM lots WHERE id=?", (e["lot"],))
        sold = c.execute("SELECT COALESCE(SUM(qty-returned),0) FROM allocations WHERE lot=?", (e["lot"],)).fetchone()[0]
        e["can_undo"] = not r and not sold and lot["picked"] >= e["qty"]
    return events


def purchase_period(start=None, end=None):
    today = core.today()
    if start is None and end is None:
        return today[:7] + "-01", today
    for value in (start, end):
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("Boshlanish va tugash sanasini kiriting.")
        try:
            date.fromisoformat(value)
        except ValueError:
            raise ValueError("Sana noto‘g‘ri.") from None
    if start > end:
        raise ValueError("Boshlanish sanasi tugash sanasidan keyin bo‘lmasin.")
    return start, end


def expense_version(r):
    return hashlib.sha256(
        json.dumps([r[k] for k in ("person", "description", "amount", "source", "dt")], ensure_ascii=False).encode()
    ).hexdigest()


def expense_center(c, start, end):
    start, end = purchase_period(start, end)
    companies = []
    for co in core.rows(c, "SELECT * FROM companies ORDER BY id"):
        i = co["id"]
        entries = [
            dict(r)
            for r in core.rows(
                c,
                "SELECT * FROM expenses WHERE company=? AND substr(dt,1,10) BETWEEN ? AND ? ORDER BY dt DESC,id DESC",
                (i, start, end),
            )
        ]
        for r in entries:
            r["version"] = expense_version(r)
        people = []
        for r in core.rows(
            c,
            "SELECT person FROM expenses WHERE company=? AND source='personal' UNION SELECT person FROM reimbursements WHERE company=? ORDER BY person",
            (i, i),
        ):
            person = r[0]
            balance = core.employee_balance(c, i, person)
            spent = c.execute(
                "SELECT COALESCE(SUM(amount),0) FROM expenses WHERE company=? AND person=? AND source='personal'",
                (i, person),
            ).fetchone()[0]
            returned = c.execute(
                "SELECT COALESCE(SUM(amount),0) FROM reimbursements WHERE company=? AND person=?", (i, person)
            ).fetchone()[0]
            people.append(
                {
                    "name": person,
                    "balance": balance,
                    "spent": spent,
                    "returned": returned,
                    **operations.expense_period_person(c, i, person, start, end),
                }
            )
        refunds = [
            dict(r)
            for r in core.rows(
                c,
                "SELECT * FROM reimbursements WHERE company=? AND substr(dt,1,10) BETWEEN ? AND ? ORDER BY dt DESC,id DESC",
                (i, start, end),
            )
        ]
        companies.append(
            {
                "id": i,
                "name": co["name"],
                "total": sum(r["amount"] for r in entries),
                "debt": sum(max(0, r["balance"]) for r in people),
                "period_personal": sum(r["period_spent"] for r in people),
                "opening": sum(r["opening"] for r in people),
                "period_closing": sum(r["closing"] for r in people),
                "people": people,
                "entries": entries,
                "reimbursements": refunds,
            }
        )
    return {"start": start, "end": end, "today": core.today(), "companies": companies}


def company_center(c):
    start, end = purchase_period()
    result = []
    inventory = core.inventory(c)

    def total(q, args):
        return c.execute(q, args).fetchone()[0]

    join = " FROM orders o JOIN cards k ON k.id=o.card JOIN banks b ON b.id=k.bank_id WHERE b.company=?"
    for co in core.rows(c, "SELECT * FROM companies ORDER BY id"):
        i = co["id"]
        gross = total("SELECT COALESCE(SUM(o.charge),0)" + join + " AND historical=0", (i,))
        refund = total(
            "SELECT COALESCE(SUM(e.amount),0) FROM bank_events e JOIN banks b ON b.id=e.bank_id WHERE b.company=? AND e.kind='refund'",
            (i,),
        )
        paid = total("SELECT COALESCE(SUM(amount),0) FROM company_payments WHERE company=?", (i,))
        result.append(
            {
                "id": i,
                "name": co["name"],
                "monthly": total(
                    "SELECT COALESCE(SUM(o.charge),0)" + join + " AND substr(o.dt,1,10) BETWEEN ? AND ?",
                    (i, start, end),
                ),
                "gross": gross,
                "refund": refund,
                "paid": paid,
                "debt": gross - refund - paid,
                "stock": sum(x["available"] for x in inventory if x["company"] == i),
                "pending": total(
                    "SELECT COALESCE(SUM(l.qty-l.picked-l.canceled),0) FROM lots l JOIN orders o ON o.id=l.order_id JOIN cards k ON k.id=o.card JOIN banks b ON b.id=k.bank_id WHERE b.company=?",
                    (i,),
                ),
                "payments": [
                    dict(r)
                    for r in core.rows(
                        c, "SELECT id,amount,dt FROM company_payments WHERE company=? ORDER BY dt DESC,id DESC", (i,)
                    )
                ],
            }
        )
    return {"start": start, "end": end, "companies": result}


def excel_url(c):
    r = c.execute("SELECT value FROM meta WHERE key='mini_excel_url'").fetchone()
    return r[0] if r else ""


def set_excel_url(c, value):
    try:
        u = urlsplit(value)
    except ValueError:
        raise ValueError("OneDrive havolasi noto‘g‘ri.") from None
    if (
        u.scheme != "https"
        or u.netloc.lower() not in ("onedrive.live.com", "1drv.ms")
        or not u.path
        and not u.query
        or any(ord(x) < 33 for x in value)
    ):
        raise ValueError("Faqat HTTPS OneDrive havolasini kiriting.")
    c.execute(
        "INSERT INTO meta(key,value) VALUES('mini_excel_url',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (value,),
    )
    return 1


def edit_expense(c, args):
    rid, version, person, description, amount, source, dt = args
    r = core.one(c, "SELECT * FROM expenses WHERE id=?", (core.num(rid),))
    i = r["company"]
    if version != expense_version(r):
        raise ValueError("Xarajat boshqa joyda o‘zgargan. Yangilab qayta oching.")
    person = core.val(person)
    description = core.val(description)
    amount = core.num(amount)
    dt = purchase_period(dt, dt)[0]
    if source not in ("personal", "company"):
        raise ValueError("Manba noto‘g‘ri.")
    keys = ("person", "description", "amount", "source", "dt")
    before = {k: r[k] for k in keys}
    after = dict(zip(keys, (person, description, amount, source, dt)))
    c.execute(
        "UPDATE expenses SET person=?,description=?,amount=?,source=?,dt=? WHERE id=?",
        (person, description, amount, source, dt, r["id"]),
    )
    for name in {r["person"], person}:
        if core.employee_balance(c, i, name) < 0:
            raise ValueError("Avval qaytarilgan pul xarajatdan oshib ketadi. Tahrir saqlanmadi.")
    return r["id"], {"before": before, "after": after}


def profit_report(c, start=None, end=None):
    start, end = purchase_period(start, end)
    companies = [dict(r) for r in core.rows(c, "SELECT id,name FROM companies ORDER BY id")]
    groups = {x["name"]: {**x, "profit": None, "settled": 0, "pending": 0, "results": []} for x in companies}
    if export_sales.exists(c):
        for r in core.rows(
            c, "SELECT id FROM export_batches WHERE substr(dt,1,10) BETWEEN ? AND ? ORDER BY id DESC", (start, end)
        ):
            b = export_sales.get_batch(c, r[0])
            active = {l["company_name"] for l in b["lines"] if l["active_qty"] > 0}
            for name in active:
                g = groups[name]
                if not b["ready"]:
                    g["pending"] += 1
                    g["results"].append({"batch": b["id"], "dt": b["dt"], "name": b["name"], "ready": False})
            for z in b["results"]:
                g = groups[z["company"]]
                g["settled"] += 1
                g["profit"] = (g["profit"] or 0) + z["profit"]
                g["results"].append({**z, "batch": b["id"], "dt": b["dt"], "name": b["name"], "ready": True})
    fx_summary = _fx_profit_summary(c, start, end)
    return {
        "start": start,
        "end": end,
        "today": core.today(),
        "companies": list(groups.values()),
        "profit": sum(g["profit"] or 0 for g in groups.values())
        if any(g["settled"] for g in groups.values())
        else None,
        "fx_summary": fx_summary,
    }


def _fx_profit_summary(c, start, end):
    """FX-aware sales, cost basis, gross profit, collected vs receivable (nasiya) for [start, end]."""
    has_exp = export_sales.exists(c)
    has_rates = bool(
        c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='customer_v2_sale_rates'").fetchone()
    )
    has_sip = bool(c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sale_item_payments'").fetchone())
    sale_cols = {r[1] for r in c.execute("PRAGMA table_info(sales)")}
    fx_expr = "s.fx_rate" if "fx_rate" in sale_cols else "NULL"
    cost_expr = "s.cost_krw" if "cost_krw" in sale_cols else "NULL"
    exp_join = "LEFT JOIN export_lines e ON e.sale=s.id" if has_exp else ""
    exp_cost_expr = "e.unit_cost" if has_exp else "NULL"
    rate_join = "LEFT JOIN customer_v2_sale_rates sr ON sr.batch=e.batch" if (has_exp and has_rates) else ""
    batch_rate_expr = "sr.rate" if (has_exp and has_rates) else "NULL"

    rows_data = core.rows(
        c,
        f"""
        SELECT
            s.id AS sale_id,
            s.usd_cents AS unit_price_usd_cents,
            {fx_expr} AS sale_fx_rate,
            {cost_expr} AS sale_cost_krw,
            {exp_cost_expr} AS export_cost_krw,
            {batch_rate_expr} AS batch_fx_rate,
            SUM(a.qty - a.returned) AS active_qty,
            l.qty AS lot_qty,
            l.cost AS lot_cost,
            co.name AS company_name
        FROM sales s
        JOIN allocations a ON a.sale=s.id
        JOIN lots l ON l.id=a.lot
        JOIN orders o ON o.id=l.order_id
        JOIN cards k ON k.id=o.card
        JOIN banks bnk ON bnk.id=k.bank_id
        JOIN companies co ON co.id=bnk.company
        {exp_join}
        {rate_join}
        WHERE substr(s.dt,1,10) BETWEEN ? AND ?
        GROUP BY s.id
        HAVING SUM(a.qty - a.returned) > 0
        """,
        (start, end),
    )

    paid_by_sale = {}
    if has_sip and rows_data:
        sale_ids = [r["sale_id"] for r in rows_data]
        for offset in range(0, len(sale_ids), 200):
            chunk = sale_ids[offset : offset + 200]
            for pr in c.execute(
                "SELECT sale, COALESCE(SUM(amount_usd_cents),0) u, COALESCE(SUM(amount_krw),0) k "
                "FROM sale_item_payments WHERE sale IN (" + ",".join("?" for _ in chunk) + ") GROUP BY sale",
                chunk,
            ):
                paid_by_sale[pr[0]] = (int(pr[1]), int(pr[2]))

    line_amounts = bool(
        c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sale_line_amounts'").fetchone()
    )
    total_sales_usd = 0
    rated_sales_usd = 0
    total_sales_krw = 0
    total_cost_krw = 0
    paid_usd = 0
    paid_krw = 0
    receivable_usd = 0
    receivable_krw = 0
    legacy_unrated_usd = 0

    for r in rows_data:
        qty = int(r["active_qty"])
        usd_total = qty * int(r["unit_price_usd_cents"])
        if line_amounts:
            usd_total = core.line_amount(c, r["sale_id"], qty, qty, int(r["unit_price_usd_cents"]))
        total_sales_usd += usd_total
        fx = r["sale_fx_rate"]
        if fx is None and r["batch_fx_rate"]:
            try:
                fx = float(r["batch_fx_rate"])
            except (ValueError, TypeError):
                fx = None
        cost = r["sale_cost_krw"]
        if cost is None:
            cost = r["export_cost_krw"]
        if cost is None and r["lot_qty"]:
            cost = round(int(r["lot_cost"]) * qty / int(r["lot_qty"]))
        cost = int(cost or 0)

        p_usd, p_krw = paid_by_sale.get(r["sale_id"], (0, 0))
        p_usd = min(usd_total, p_usd)
        rem_usd = max(0, usd_total - p_usd)

        if fx is not None and fx > 0:
            rated_sales_usd += usd_total
            total_cost_krw += cost
            rem_krw = round(rem_usd * fx / 100)
            sale_krw = (p_krw if p_usd > 0 else 0) + rem_krw
            total_sales_krw += sale_krw
            paid_usd += p_usd
            paid_krw += p_krw
            receivable_usd += rem_usd
            receivable_krw += rem_krw
        else:
            legacy_unrated_usd += usd_total

    avg_fx = round(total_sales_krw * 100 / rated_sales_usd, 2) if rated_sales_usd > 0 else None
    companies = {}
    cargo_by_company = {}
    if has_exp:
        for row in core.rows(c, "SELECT id FROM export_batches WHERE substr(dt,1,10) BETWEEN ? AND ?", (start, end)):
            batch = export_sales.get_batch(c, row[0])
            if not batch["ready"]:
                continue
            for item in batch["results"]:
                cargo_by_company[item["company"]] = cargo_by_company.get(item["company"], 0) + int(
                    item.get("cargo") or 0
                )
    for r in rows_data:
        name = r["company_name"] or "Noma’lum"
        bucket = companies.setdefault(
            name, {"company": name, "sales_krw": 0, "cost_krw": 0, "cargo_krw": 0, "profit_krw": 0}
        )
        qty = int(r["active_qty"])
        usd_total = qty * int(r["unit_price_usd_cents"])
        if line_amounts:
            usd_total = core.line_amount(c, r["sale_id"], qty, qty, int(r["unit_price_usd_cents"]))
        fx = r["sale_fx_rate"]
        if fx is None and r["batch_fx_rate"]:
            try:
                fx = float(r["batch_fx_rate"])
            except (ValueError, TypeError):
                fx = None
        cost = r["sale_cost_krw"]
        if cost is None:
            cost = r["export_cost_krw"]
        if cost is None and r["lot_qty"]:
            cost = round(int(r["lot_cost"]) * qty / int(r["lot_qty"]))
        cost = int(cost or 0)
        p_usd, p_krw = paid_by_sale.get(r["sale_id"], (0, 0))
        p_usd = min(usd_total, p_usd)
        rem_usd = max(0, usd_total - p_usd)
        if fx is not None and fx > 0:
            rem_krw = round(rem_usd * fx / 100)
            sale_krw = (p_krw if p_usd > 0 else 0) + rem_krw
            bucket["sales_krw"] += sale_krw
            bucket["cost_krw"] += cost
    for name, bucket in companies.items():
        bucket["cargo_krw"] = cargo_by_company.get(name, 0)
        bucket["profit_krw"] = bucket["sales_krw"] - bucket["cost_krw"] - bucket["cargo_krw"]
    cargo_total = sum(cargo_by_company.values())
    return {
        "total_sales_usd_cents": total_sales_usd,
        "total_sales_krw": total_sales_krw,
        "total_cost_krw": total_cost_krw,
        "total_cargo_krw": cargo_total,
        "gross_profit_krw": total_sales_krw - total_cost_krw - cargo_total,
        "paid_usd_cents": paid_usd,
        "paid_krw": paid_krw,
        "receivable_usd_cents": receivable_usd,
        "receivable_krw": receivable_krw,
        "legacy_unrated_usd_cents": legacy_unrated_usd,
        "avg_fx_rate": avg_fx,
        "last_fx_rate": customer_v2.last_fx_rate(c),
        "companies": list(companies.values()),
    }


def _manager_shop(connection):
    """Manager shop view: stored sale prices, but no cost."""
    result = release.manager_view(connection)
    shop_desk.stock_dollars(connection, result["stock"], with_cost=False)
    return {
        **result,
        "credit_customers": shop_credit.view(connection, False),
        "desk": shop_desk.desk_view(connection, admin=False),
    }


def data(c, view, start=None, end=None, light=False):
    def query(q, p=()):
        return [dict(x) for x in c.execute(q, p)]

    if view == "profit":
        return profit_report(c, start, end)
    if view == "partners":
        return release.partners(c)
    if view == "shop":
        shop = release.shop_view(c)
        shop_desk.stock_dollars(c, shop["stock"])
        return {
            **shop,
            "company_debts": operations.shop_debts(c),
            "credit_customers": shop_credit.view(c),
            "desk": shop_desk.desk_view(c),
        }
    if view == "sale_returns":
        return release.returns(c)
    if view == "export_sales":
        return sales_admin.view(c)
    if view == "sale_prices":
        return customer_v2.suggested_prices(c)
    if view == "expense_center":
        return expense_center(c, start, end)
    if view == "company_center":
        return company_center(c)
    if view == "excel":
        return {"url": excel_url(c)}
    if view == "home":
        start, end = purchase_period(start, end)
        # Each order is counted once; amounts represent gross recorded card charges.
        total, count = c.execute(
            "SELECT COALESCE(SUM(charge),0),COUNT(*) FROM orders WHERE substr(dt,1,10) BETWEEN ? AND ?", (start, end)
        ).fetchone()
        return {
            "month": core.today()[:7],
            "today": core.today(),
            "start": start,
            "end": end,
            "purchases": total,
            "order_count": count,
            "stock": sum(x["available"] for x in core.inventory(c)),
            "pending": c.execute("SELECT COALESCE(SUM(qty-picked-canceled),0) FROM lots").fetchone()[0],
            "companies": query("SELECT * FROM companies ORDER BY id"),
        }
    if view == "banks":
        bs = query(
            "SELECT b.*,c.name company_name FROM banks b JOIN companies c ON c.id=b.company ORDER BY c.name,b.bank"
        )
        for b in bs:
            b["balance"] = core.status(c, b["id"])["balance"]
            b["available"] = b["limit_krw"] - b["balance"] if b["kind"] == "credit" else b["balance"]
            cards = query("SELECT id,holder,prefix,suffix FROM cards WHERE bank_id=?", (b["id"],))
            for card in cards:
                card["limit_krw"] = b["limit_krw"]
                card["available"] = b["available"]
                card["balance"] = b["balance"]
                card["kind"] = b["kind"]
                card["bank"] = b["bank"]
                card["company_name"] = b["company_name"]
            b["cards"] = cards
            b["company_id"] = b["company"]
        return bs
    if view == "company_list":
        return query("SELECT id,name FROM companies ORDER BY id")
    if view == "pickup":
        return stock_addresses.enrich_pickups(
            c,
            query(
                "SELECT l.id,l.model,l.qty-l.picked-l.canceled remaining,p.recipient,p.address,p.phone,p.postcode,o.number,o.store,c.name company_name FROM lots l JOIN orders o ON o.id=l.order_id JOIN profiles p ON p.id=o.profile JOIN cards k ON k.id=o.card JOIN banks b ON b.id=k.bank_id JOIN companies c ON c.id=b.company WHERE l.qty>l.picked+l.canceled ORDER BY p.address,o.dt,l.id LIMIT 500"
            ),
        )
    if view == "stock_addresses":
        return stock_addresses.list_addresses(c)
    if view == "stock":
        stock = [dict(x) for x in core.inventory(c) if x["available"] > 0]
        names = {x["id"]: x["name"] for x in query("SELECT id,name FROM companies")}
        for x in stock:
            x["company_name"] = names.get(x["company"], "Noma’lum")
            x["version"] = product_version(x)
            specs = " ".join(str(x.get(k) or "") for k in ("cpu", "gpu", "ram", "ssd", "display", "os", "color"))
            x["device_type"] = core.infer_device_type(x.get("model"), specs, x.get("device_type"))
            x["unit_cost"] = round(x["cost"] / x["qty"]) if x.get("qty") else 0
        if stock:
            ids = [x["id"] for x in stock]
            events = []
            for offset in range(0, len(ids), 200):
                batch = ids[offset : offset + 200]
                rows = query(
                    "SELECT id,lot,qty,worker,dt FROM pickup_events WHERE lot IN ("
                    + ",".join("?" for _ in batch)
                    + ") ORDER BY id",
                    batch,
                )
                for i in range(0, len(rows), 200):
                    events.extend(annotate_pickups(c, rows[i : i + 200]))
            by_lot = {i: [] for i in ids}
            for e in events:
                if not e["reversed"]:
                    by_lot[e["lot"]].append(e)
            for x in stock:
                x["pickups"] = by_lot[x["id"]]
                x["unknown_pickup_qty"] = max(0, x["picked"] - sum(e["qty"] for e in x["pickups"]))
        return stock
    if view == "pickup_history":
        return annotate_pickups(
            c,
            query("""SELECT e.id,e.lot,e.qty,e.worker,e.dt,l.model,o.number,o.store,
            p.recipient,p.address,p.phone,p.postcode,c.name company_name
            FROM pickup_events e JOIN lots l ON l.id=e.lot
            JOIN orders o ON o.id=l.order_id JOIN profiles p ON p.id=o.profile
            JOIN cards k ON k.id=o.card JOIN banks b ON b.id=k.bank_id
            JOIN companies c ON c.id=b.company ORDER BY e.dt DESC,e.id DESC LIMIT 500"""),
        )
    if view == "orders":
        records = query(
            "SELECT l.id,l.model,l.cpu,l.gpu,l.ram,l.ssd,l.display,l.os,l.color,l.device_type,l.qty,l.cost,l.canceled,o.id order_id,o.dt,o.number,o.store,b.company,c.name company_name,p.recipient FROM lots l JOIN orders o ON o.id=l.order_id JOIN cards k ON k.id=o.card JOIN banks b ON b.id=k.bank_id JOIN companies c ON c.id=b.company JOIN profiles p ON p.id=o.profile ORDER BY o.dt DESC,l.id DESC"
        )
        financial = {}
        for r in records:
            r["version"] = product_version(r)
            specs = " ".join(str(r.get(k) or "") for k in ("cpu", "gpu", "ram", "ssd", "display", "os", "color"))
            r["device_type"] = core.infer_device_type(r.get("model"), specs, r.get("device_type"))
            if not light:
                if r["order_id"] not in financial:
                    financial[r["order_id"]] = finance_admin.view(c, r["order_id"])
                r["finance"] = financial[r["order_id"]]
        return records
    if view == "expenses":
        return query(
            "SELECT e.id,c.name company_name,e.person,e.description,e.amount,e.source,e.dt FROM expenses e JOIN companies c ON c.id=e.company ORDER BY e.dt DESC,e.id DESC LIMIT 300"
        )
    if view == "customers":
        return [
            {"name": x["name"], "balance": core.customer_balance(c, x["id"])}
            for x in core.rows(c, "SELECT * FROM customers ORDER BY name")
        ]
    if view == "sales":
        return query(
            "SELECT s.id,c.name customer,s.model,s.qty,s.usd_cents,s.dt FROM sales s JOIN customers c ON c.id=s.customer ORDER BY s.dt DESC,s.id DESC LIMIT 300"
        )
    raise ValueError("Bo‘lim topilmadi.")


def undo_pick(c, pickup_id, actor, worker):
    e = core.one(c, "SELECT * FROM pickup_events WHERE id=?", (core.num(pickup_id),))
    if reversal_exists(c) and c.execute("SELECT 1 FROM pickup_reversals WHERE pickup_id=?", (e["id"],)).fetchone():
        raise ValueError("Bu olish amali avval qaytarilgan.")
    if c.execute("SELECT 1 FROM allocations WHERE lot=? AND qty>returned", (e["lot"],)).fetchone():
        raise ValueError("Bu buyurtmadan sotuv mavjud. Avval sotuvni qaytaring.")
    l = core.one(c, "SELECT * FROM lots WHERE id=?", (e["lot"],))
    if l["picked"] < e["qty"]:
        raise ValueError("Omborda yetarli mahsulot yo‘q.")
    c.execute(
        "CREATE TABLE IF NOT EXISTS pickup_reversals(pickup_id INTEGER PRIMARY KEY REFERENCES pickup_events(id),actor TEXT NOT NULL,worker TEXT NOT NULL,dt TEXT NOT NULL)"
    )
    c.execute("INSERT INTO pickup_reversals VALUES(?,?,?,?)", (e["id"], str(actor), worker, core.now()))
    # Arrival is retained: undoing a pickup does not prove that delivery did not occur.
    c.execute("UPDATE lots SET picked=picked-? WHERE id=?", (e["qty"], e["lot"]))
    return e["id"]


def edit_bank(c, args):
    g, name, limit, opening = args
    g = core.num(g)
    b = core.status(c, g)
    name = core.bank(name)
    limit = core.num(limit, True)
    opening = core.num(opening, True)
    if b["kind"] == "credit" and limit <= 0 or b["kind"] == "debit" and limit != 0:
        raise ValueError("Bank turiga mos limit kiriting.")
    if name != b["bank"] and (
        c.execute("SELECT 1 FROM cards WHERE bank_id=?", (g,)).fetchone()
        or c.execute("SELECT 1 FROM bank_events WHERE bank_id=?", (g,)).fetchone()
    ):
        raise ValueError("Karta yoki operatsiyasi bor bankning nomini almashtirib bo‘lmaydi.")
    before = {k: b[k] for k in ("bank", "limit_krw", "opening")}
    after = {"bank": name, "limit_krw": limit, "opening": opening}
    c.execute("UPDATE banks SET bank=?,limit_krw=?,opening=? WHERE id=?", (name, limit, opening, g))
    return g, {"before": before, "after": after}


def _referenced(c, table, column, value):
    return c.execute(f"SELECT 1 FROM {table} WHERE {column}=? LIMIT 1", (value,)).fetchone() is not None


def delete_card(c, args):
    k = core.num(args[0])
    r = core.one(c, "SELECT k.*,b.bank FROM cards k JOIN banks b ON b.id=k.bank_id WHERE k.id=?", (k,))
    if _referenced(c, "orders", "card", k) or _referenced(c, "bank_events", "card", k):
        raise ValueError(
            "Bu karta o‘chirilmadi: u bilan buyurtma yoki bank operatsiyalari saqlangan. "
            "Tarix buzilmasligi uchun ishlatilgan kartani o‘chirib bo‘lmaydi."
        )
    c.execute("DELETE FROM cards WHERE id=?", (k,))
    return k, {"deleted": {"bank": r["bank"], "holder": r["holder"], "prefix": r["prefix"], "suffix": r["suffix"]}}


def delete_bank(c, args):
    g = core.num(args[0])
    b = core.one(c, "SELECT * FROM banks WHERE id=?", (g,))
    if _referenced(c, "cards", "bank_id", g):
        raise ValueError("Bu bank o‘chirilmadi: unda kartalar bor. Avval shu bankning kartalarini o‘chiring.")
    if _referenced(c, "bank_events", "bank_id", g):
        raise ValueError("Bu bank o‘chirilmadi: unda to‘lov yoki boshqa operatsiyalar saqlangan.")
    c.execute("DELETE FROM banks WHERE id=?", (g,))
    return g, {"deleted": {"bank": b["bank"], "company": b["company"], "kind": b["kind"]}}


_COMPANY_LINKS = {
    ("banks", "company"): "banklar",
    ("expenses", "company"): "xarajatlar",
    ("reimbursements", "company"): "xodimlarga qaytarilgan pullar",
    ("company_payments", "company"): "kompaniyaga to‘lovlar",
    ("shop_company_payments", "company"): "do‘kon orqali kompaniyaga to‘lovlar",
    ("partner_rules", "company"): "hamkorlik ulushlari",
    ("partner_closed", "company"): "yopilgan hamkorlik hisoblari",
    ("partner_paid", "company"): "hamkorlarga to‘lovlar",
}


def _company_links(c, co):
    """Human Uzbek names of record kinds still linked to a company (any table with a company column)."""
    found = []
    tables = [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")]
    for table in tables:
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", table) or table == "companies":
            continue
        for col in c.execute(f"PRAGMA table_info({table})").fetchall():
            name = col[1]
            if name not in ("company", "company_id") or not re.fullmatch(r"[a-z_]+", name):
                continue
            if c.execute(f"SELECT 1 FROM {table} WHERE {name}=? LIMIT 1", (co,)).fetchone():
                found.append(_COMPANY_LINKS.get((table, name), "boshqa yozuvlar"))
    if "operations_staff" in tables:
        for row in c.execute("SELECT companies FROM operations_staff").fetchall():
            try:
                ids = json.loads(row[0])
            except (TypeError, ValueError):
                ids = []
            if isinstance(ids, list) and co in [core.num(x) for x in ids if str(x).isdigit()]:
                found.append("xodimlarga biriktirilgan")
                break
    return list(dict.fromkeys(found))


def edit_company(c, args):
    co = core.num(args[0])
    r = core.one(c, "SELECT * FROM companies WHERE id=?", (co,))
    name = core.val(args[1], "Nomi")
    if c.execute("SELECT 1 FROM companies WHERE name=? COLLATE NOCASE AND id<>?", (name, co)).fetchone():
        raise ValueError("Bunday nomli kompaniya allaqachon bor.")
    c.execute("UPDATE companies SET name=? WHERE id=?", (name, co))
    return co, {"before": {"name": r["name"]}, "after": {"name": name}}


def delete_company(c, args):
    co = core.num(args[0])
    r = core.one(c, "SELECT * FROM companies WHERE id=?", (co,))
    links = _company_links(c, co)
    if links:
        raise ValueError(
            f"«{r['name']}» kompaniyasi o‘chirilmadi, chunki u bilan bog‘liq yozuvlar bor: "
            + ", ".join(links)
            + ". Faqat hech qanday yozuvi yo‘q kompaniyani o‘chirish mumkin."
        )
    c.execute("DELETE FROM companies WHERE id=?", (co,))
    return co, {"deleted": {"name": r["name"]}}


def edit_card(c, args):
    k, h, p, s = args
    k = core.num(k)
    r = core.one(c, "SELECT k.*,b.bank FROM cards k JOIN banks b ON b.id=k.bank_id WHERE k.id=?", (k,))
    h = core.val(h)
    if not re.fullmatch(r"[0-9]{8}", p) or not re.fullmatch(r"[0-9]{4}", s):
        raise ValueError("Faqat birinchi 8 va oxirgi 4 raqamni yozing.")
    if c.execute(
        "SELECT 1 FROM cards k JOIN banks b ON b.id=k.bank_id WHERE b.bank=? AND k.prefix=? AND k.suffix=? AND k.id<>?",
        (r["bank"], p, s, k),
    ).fetchone():
        raise ValueError("Karta takrorlangan.")
    before = {key: r[key] for key in ("holder", "prefix", "suffix")}
    after = {"holder": h, "prefix": p, "suffix": s}
    c.execute("UPDATE cards SET holder=?,prefix=?,suffix=? WHERE id=?", (h, p, s, k))
    return k, {"before": before, "after": after}


PRODUCT_FIELDS = ("model", "cpu", "gpu", "ram", "ssd", "display", "os", "color")


def product_version(r):
    return hashlib.sha256(json.dumps([r[k] for k in PRODUCT_FIELDS], ensure_ascii=False).encode()).hexdigest()


def edit_product(c, args):
    lot, version, *values = args
    lot = core.num(lot)
    r = core.one(c, "SELECT * FROM lots WHERE id=?", (lot,))
    if version != product_version(r):
        raise ValueError("Mahsulot o‘zgargan. Yangilab qayta oching.")
    before = {k: r[k] for k in PRODUCT_FIELDS}
    after = {k: core.english_product(k, v) for k, v in zip(PRODUCT_FIELDS, values)}
    after["model"] = core.val(after["model"], "Model")
    if any(re.search(r"[가-힣]", v) for v in after.values()):
        raise ValueError("Model va parametrlarni inglizchada yozing.")
    # Do not rename mixed allocations: old sales may cover several distinct lots.
    sales = core.rows(c, "SELECT DISTINCT sale FROM allocations WHERE lot=?", (lot,))
    if before["model"] != after["model"]:
        for sale in sales:
            if c.execute("SELECT COUNT(DISTINCT lot) FROM allocations WHERE sale=?", (sale[0],)).fetchone()[0] != 1:
                raise ValueError("Bu sotuv bir nechta lotga bog‘langan. Modelni alohida tuzatish kerak.")
        for sale in sales:
            c.execute("UPDATE sales SET model=? WHERE id=?", (after["model"], sale[0]))
    c.execute("UPDATE lots SET " + ",".join(k + "=?" for k in PRODUCT_FIELDS) + " WHERE id=?", (*after.values(), lot))
    return lot, {"before": before, "after": after}


def merge_employee(c, args):
    co, old, new = args
    co = core.company(c, co)
    if old == new or old.casefold() != new.casefold():
        raise ValueError("Faqat bir xil ismning katta-kichik harflari birlashtiriladi.")
    if not c.execute("SELECT 1 FROM expenses WHERE company=? AND person=? AND source='personal'", (co, old)).fetchone():
        raise ValueError("Xodim topilmadi.")
    if not c.execute("SELECT 1 FROM expenses WHERE company=? AND person=? AND source='personal'", (co, new)).fetchone():
        raise ValueError("Asosiy xodim topilmadi.")
    c.execute("UPDATE expenses SET person=? WHERE company=? AND person=? AND source='personal'", (new, co, old))
    c.execute("UPDATE reimbursements SET person=? WHERE company=? AND person=?", (new, co, old))
    return co


ALLOWED = {
    "expense",
    "pick",
    "bank",
    "card",
    "pay",
    "deposit",
    "company",
    "undo_pick",
    "edit_bank",
    "edit_card",
    "delete_card",
    "delete_bank",
    "edit_company",
    "delete_company",
    "edit_expense",
    "reimburse",
    "companypay",
    "set_excel_url",
    "edit_product",
    "customer_v2_create",
    "customer_v2_pay",
    "ombor_cart_sell",
    "customer_add",
    "stock_address_add",
    "stock_address_edit",
    "stock_address_delete",
    "customer_debt_pay",
    "export_create",
    "export_receipt",
    "export_exchange",
    "export_costs",
    "merge_employee",
    "finance_edit_order",
    "finance_cancel_order",
    "finance_refund_order",
    "sales_edit_line",
    "sales_edit_payment",
}
# shop_exchange is the shop-credit wrapper; it still calls the cash-sale exchange when needed.
RELEASE = {
    "shop_transfer": (3, release.transfer),
    "shop_sell": (5, release.shop_sell),
    "shop_expense": (3, release.expense),
    "shop_manager": (3, release.manager),
    "sale_return_safe": (4, release.return_sale),
    "shop_company_pay": (4, operations.shop_pay),
    "shop_credit_sell": (5, shop_credit.sell),
    "shop_credit_pay": (4, shop_credit.pay),
    "shop_exchange": (3, shop_credit.exchange),
    "shop_expense_full": (10, shop_desk.expense),
    "shop_owner_repay": (4, shop_desk.repay),
    "shop_sell_full": (13, lambda c, a: shop_desk.sale_details(c, a, False)),
    "shop_credit_sell_full": (14, lambda c, a: shop_desk.sale_details(c, a, True)),
    "shop_credit_pay_full": (5, shop_desk.credit_pay),
    "shop_cash_count": (4, shop_desk.cash_count),
}
ALLOWED.update(RELEASE)
EXTRA = {
    "customer_v2_create": 4,
    "customer_v2_pay": 6,
    "ombor_cart_sell": 10,
    "customer_add": 1,
    "stock_address_add": 4,
    "stock_address_edit": 5,
    "stock_address_delete": 1,
    "customer_debt_pay": 6,
    "export_create": 3,
    "export_receipt": 5,
    "export_exchange": 3,
    "export_costs": 4,
    "merge_employee": 3,
    "undo_pick": 1,
    "edit_bank": 4,
    "edit_card": 4,
    "delete_card": 1,
    "delete_bank": 1,
    "edit_company": 2,
    "delete_company": 1,
    "edit_expense": 7,
    "set_excel_url": 1,
    "edit_product": 10,
    "finance_edit_order": 5,
    "finance_cancel_order": 3,
    "finance_refund_order": 5,
    "sales_edit_line": 5,
    "sales_edit_payment": 7,
    **{command: arity for command, (arity, _runner) in RELEASE.items()},
}

# Commands that return (id, audit details). Everything else returns an id only.
_DETAIL_COMMANDS = {
    "sales_edit_line": lambda connection, _user, args, _worker: sales_admin.edit_sale(connection, args),
    "sales_edit_payment": lambda connection, _user, args, _worker: sales_admin.edit_payment(connection, args),
    "finance_edit_order": lambda connection, _user, args, _worker: finance_admin.edit(connection, args),
    "finance_cancel_order": lambda connection, _user, args, _worker: finance_admin.cancel(connection, args),
    "finance_refund_order": lambda connection, _user, args, _worker: finance_admin.refund(connection, args),
    "edit_product": lambda connection, _user, args, _worker: edit_product(connection, args),
    "edit_bank": lambda connection, _user, args, _worker: edit_bank(connection, args),
    "edit_card": lambda connection, _user, args, _worker: edit_card(connection, args),
    "delete_card": lambda connection, _user, args, _worker: delete_card(connection, args),
    "delete_bank": lambda connection, _user, args, _worker: delete_bank(connection, args),
    "edit_company": lambda connection, _user, args, _worker: edit_company(connection, args),
    "delete_company": lambda connection, _user, args, _worker: delete_company(connection, args),
    "edit_expense": lambda connection, _user, args, _worker: edit_expense(connection, args),
    "merge_employee": lambda connection, _user, args, _worker: (
        merge_employee(connection, args),
        {"from": args[1], "to": args[2]},
    ),
}
_PLAIN_COMMANDS = {
    "customer_v2_create": lambda connection, _user, args, _worker: customer_v2.create(connection, args),
    "customer_v2_pay": lambda connection, _user, args, _worker: customer_v2.payment(connection, args),
    "ombor_cart_sell": lambda connection, _user, args, _worker: customer_v2.cart_sell(connection, args),
    "customer_add": lambda connection, _user, args, _worker: customer_v2.add_customer(connection, args),
    "stock_address_add": lambda connection, _user, args, _worker: stock_addresses.add(connection, args),
    "stock_address_edit": lambda connection, _user, args, _worker: stock_addresses.edit(connection, args),
    "stock_address_delete": lambda connection, _user, args, _worker: stock_addresses.delete(connection, args),
    "customer_debt_pay": lambda connection, _user, args, _worker: customer_v2.debt_pay(connection, args),
    "export_create": lambda connection, _user, args, _worker: export_sales.create(connection, args),
    "export_receipt": lambda connection, _user, args, _worker: export_sales.receipt(connection, args),
    "export_exchange": lambda connection, _user, args, _worker: export_sales.exchange(connection, args),
    "export_costs": lambda connection, _user, args, _worker: export_sales.costs(connection, args),
    "undo_pick": lambda connection, user, args, worker: undo_pick(connection, args[0], user["id"], worker),
    "set_excel_url": lambda connection, _user, args, _worker: set_excel_url(connection, args[0]),
}


def _invoke_action(connection, user, command, args, worker):
    if command in RELEASE:
        return RELEASE[command][1](connection, args), {"args": args}
    if command in _DETAIL_COMMANDS:
        return _DETAIL_COMMANDS[command](connection, user, args, worker)
    if command in _PLAIN_COMMANDS:
        return _PLAIN_COMMANDS[command](connection, user, args, worker), None
    return run(connection, command, args, actor=str(user["id"]), worker=worker), None


def action(connection, user, command, args, request_id):
    if (
        command not in ALLOWED
        or not isinstance(args, list)
        or len(args) != (EXTRA[command] if command in EXTRA else len(SPEC[command][2]))
        or any(
            not isinstance(value, str)
            or len(value)
            > (
                28000
                if command == "shop_expense_full" and index == 9
                else 24000
                if command in ("export_create", "customer_v2_create", "ombor_cart_sell") and index == 2
                else 500
            )
            for index, value in enumerate(args)
        )
    ):
        raise ValueError("Ma’lumot noto‘g‘ri.")
    if not isinstance(request_id, str) or not re.fullmatch("[a-f0-9-]{36}", request_id):
        raise ValueError("Amal ID noto‘g‘ri.")
    ref = f"mini:{user['id']}:{request_id}"
    digest = hashlib.sha256(json.dumps([command, args], ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
    existing = connection.execute("SELECT digest FROM miniapp_requests WHERE ref=?", (ref,)).fetchone()
    if existing:
        if existing["digest"] != digest:
            raise ValueError("Amal ID boshqa ma’lumot bilan ishlatilgan. Yangi ID yarating.")
        return {"saved": True, "duplicate": True}
    if connection.execute("SELECT 1 FROM audit WHERE ref=?", (ref,)).fetchone():
        raise ValueError("Amal ID avval ishlatilgan. Yangi ID yarating.")
    registered = connection.execute("SELECT name FROM staff WHERE uid=?", (user["id"],)).fetchone()
    delegated = operations.get(connection, user["id"]) if user["id"] != ADMIN else None
    worker = (
        (delegated["name"] if delegated else None)
        or (registered["name"] if registered else None)
        or " ".join(str(user.get(key, "")) for key in ("first_name", "last_name")).strip()
        or "Administrator"
    )
    saved_id, details = _invoke_action(connection, user, command, args, worker)
    audit_text = command + ":" + str(saved_id)
    if details:
        audit_text += " " + json.dumps(details, ensure_ascii=False)
    core.audit(connection, user["id"], audit_text, ref)
    connection.execute("INSERT INTO miniapp_requests(ref,digest) VALUES(?,?)", (ref, digest))
    return {"saved": True, "id": saved_id}


# Limit concurrency on the small VPS. Slow report/PNG requests no longer block all other requests.
class MiniServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 32

    def __init__(self, *a, **k):
        # API writes/reads share a small slot pool. Static GET must not wait on it,
        # otherwise the Mini App freezes while fonts and scripts queue behind reports.
        self.slots = BoundedSemaphore(12)
        super().__init__(*a, **k)


# Business-wide delegation excludes owner/permission administration, even for all companies.
OWNER_ONLY = {"company", "edit_company", "delete_company", "shop_manager", "set_excel_url"}

# Built by miniapp-v2. Missing until `npm run build`; the old app does not use it.
V2_DIST = ROOT.parent / "miniapp-v2" / "dist"
_V2_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".png": "image/png",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ico": "image/x-icon",
    ".txt": "text/plain; charset=utf-8",
}


def _loopback_name(value: str) -> bool:
    text = value.strip().lower()
    if not text:
        return False
    if text.startswith("["):
        end = text.find("]")
        host = text[1:end] if end > 1 else ""
    else:
        host = text.split(":", 1)[0]
    return host in {"localhost", "127.0.0.1", "::1"}


def _forwarded_blocks_dev(headers) -> bool:
    proto = (headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
    if proto and proto != "http":
        return True
    forwarded_host = headers.get("X-Forwarded-Host")
    if forwarded_host and not _loopback_name(forwarded_host.split(",")[0]):
        return True
    forwarded_for = headers.get("X-Forwarded-For")
    if forwarded_for and any(not _loopback_name(item) for item in forwarded_for.split(",")):
        return True
    return bool(headers.get("Forwarded"))


def _v2_target(url_path: str):
    root = V2_DIST.resolve()
    if not root.is_dir():
        return None
    relative = "index.html" if url_path == "/v2/" else unquote(url_path.removeprefix("/v2/")).strip("/")
    if not relative:
        relative = "index.html"
    if relative.startswith(("/", "\\")) or "\\" in relative or "\x00" in relative:
        return None
    candidate = (root / relative).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    if candidate.is_file():
        return candidate
    # Client routes have no file suffix. A missing asset stays 404.
    if Path(relative).suffix:
        return None
    index = root / "index.html"
    return index if index.is_file() else None


def _v2_cache(path: Path) -> str:
    if path.name == "index.html":
        return "no-cache"
    if "assets" in path.parts:
        return "public, max-age=31536000, immutable"
    return "no-cache"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def reply(self, status, obj, typ="application/json; charset=utf-8", cache_control="no-store"):
        b = json.dumps(obj, ensure_ascii=False).encode() if typ.startswith("application/json") else obj
        self.send_response(status)
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", cache_control)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path == "/":
            return self.reply(200, (ROOT / "index.html").read_bytes(), "text/html; charset=utf-8", "no-cache")
        if self.path == "/app.js":
            return self.reply(
                200,
                (ROOT / "app.js").read_bytes(),
                "application/javascript; charset=utf-8",
                "public, max-age=300",
            )
        if self.path == "/style.css":
            return self.reply(200, (ROOT / "style.css").read_bytes(), "text/css; charset=utf-8", "public, max-age=300")
        if self.path == "/health":
            return self.reply(200, {"ok": True})
        url_path = urlsplit(self.path).path
        if url_path == "/v2" or url_path.startswith("/v2/"):
            return self._serve_v2(url_path)
        self.reply(404, {"error": "Topilmadi"})

    def _redirect(self, location):
        self.send_response(302)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def _serve_v2(self, url_path):
        if url_path == "/v2":
            return self._redirect("/v2/")
        target = _v2_target(url_path)
        if target is None:
            return self.reply(404, {"error": "Topilmadi"})
        typ = _V2_TYPES.get(target.suffix.lower(), "application/octet-stream")
        return self.reply(200, target.read_bytes(), typ, _v2_cache(target))

    def _dev_browser(self):
        """Localhost browser login. Off unless DODA_MINIAPP_DEV=1, and never for the public origin."""
        if os.environ.get("DODA_MINIAPP_DEV") != "1":
            return False
        if self.client_address[0] not in {"127.0.0.1", "::1"}:
            return False
        if not _loopback_name(self.headers.get("Host") or ""):
            return False
        origin = urlsplit(self.headers.get("Origin") or "")
        if origin.scheme != "http" or not _loopback_name(origin.hostname or ""):
            return False
        return not _forwarded_blocks_dev(self.headers)

    def _readonly(self):
        connection = core.conn()
        connection.execute("PRAGMA query_only=ON")
        connection.execute("BEGIN")
        return closing(connection)

    def _order_finance(self, payload, user):
        with self._readonly() as connection:
            order_id = core.num(payload.get("order"))
            role = worker_access.role(connection, user["id"], ADMIN)
            if role != "admin" and not (role == "operations" and operations.all_business(connection, user["id"])):
                if role != "operations":
                    raise PermissionError("Faqat do‘kon sotuvlari.")
                operations.require_scope(
                    connection, user["id"], "order_finance", operations.order_scope(connection, order_id)
                )
            return finance_admin.view(connection, order_id)

    def _full_view(self, payload, user):
        if payload.get("view") == "excel":
            raise PermissionError("Faqat administrator.")
        with self._readonly() as connection:
            if not operations.all_business(connection, user["id"]):
                raise PermissionError("Ruxsat o‘zgargan. Ilovani qayta oching.")
            result = data(connection, payload.get("view"), payload.get("start"), payload.get("end"), light=True)
            if payload.get("view") == "shop":
                result.pop("managers", None)
            return result

    def _full_action(self, payload, user):
        if payload.get("cmd") in OWNER_ONLY:
            raise PermissionError("Faqat administrator.")
        with core.tx() as connection:
            if not operations.all_business(connection, user["id"]):
                raise PermissionError("Ruxsat o‘zgargan.")
            return action(connection, user, payload.get("cmd"), payload.get("args"), payload.get("requestId"))

    def _route_full_business(self, payload, user):
        allowed = (
            "/api/view",
            "/api/action",
            "/api/analytics",
            "/api/customer_check",
            "/api/customer_check_send",
            "/api/shop_receipt",
        )
        if self.path not in allowed:
            raise PermissionError("Faqat administrator.")
        routes = {"/api/view": self._full_view, "/api/action": self._full_action}
        handler = routes.get(self.path)
        if handler is None:
            return None
        return handler(payload, user)

    def _operations_sales_view(self, connection, user, view_name):
        profile = operations.global_right(connection, user["id"], "sales_read")
        if view_name == "sale_returns" and "sales_manage" not in profile["rights"]:
            raise PermissionError("Tahrirlashga ruxsat yo‘q.")
        result = data(connection, view_name, light=True)
        if isinstance(result, dict):
            result["can_manage"] = "sales_manage" in profile["rights"]
            if not result["can_manage"]:
                result["stock"] = []
        return result

    def _operations_shop_view(self, connection, user):
        profile = operations.global_right(connection, user["id"], "shop_read")
        result = data(connection, "shop", light=True)
        result.pop("managers", None)
        result["can_manage"] = "shop_manage" in profile["rights"]
        if not result["can_manage"]:
            result["available"] = []
            # Read-only shop access: no cost, profit or cost settlements leave the server.
            for item in result.get("stock") or []:
                item.pop("cost", None)
                item.pop("unit_cost_usd", None)
                item.pop("left_cost_usd", None)
            for sale in result.get("sales") or []:
                sale.pop("cost", None)
                sale.pop("profit", None)
            result.pop("profit", None)
            result.pop("company_debts", None)
            desk = result.get("desk")
            if isinstance(desk, dict):
                desk.pop("profit_today_krw", None)
                desk.pop("balances", None)
                for sale in desk.get("sales") or []:
                    sale.pop("cost", None)
                    sale.pop("profit", None)
                    sale.pop("cargo_krw", None)
        return result

    def _operations_profit_view(self, connection, user, payload):
        profile = operations.checked(connection, user["id"], "profit_read")
        report = profit_report(connection, payload.get("start"), payload.get("end"))
        groups = [group for group in report["companies"] if group["id"] in profile["companies"]]
        # No customer names in a scoped profit report.
        for group in groups:
            for item in group["results"]:
                item.pop("name", None)
        return {
            "start": report["start"],
            "end": report["end"],
            "today": report["today"],
            "companies": groups,
            "profit": sum(group["profit"] or 0 for group in groups)
            if any(group["settled"] for group in groups)
            else None,
        }

    def _operations_view(self, connection, user, payload):
        view_name = payload.get("view")
        if view_name in ("export_sales", "sale_returns"):
            return self._operations_sales_view(connection, user, view_name)
        if view_name == "sale_prices":
            profile = operations.get(connection, user["id"])
            rights = set(profile["rights"]) if profile and profile["enabled"] else set()
            if not rights & {"sales_read", "sales_manage", "stock"}:
                raise PermissionError("Bu bo‘limga ruxsat yo‘q.")
            return customer_v2.suggested_prices(connection)
        if view_name == "shop":
            return self._operations_shop_view(connection, user)
        if view_name == "profit":
            return self._operations_profit_view(connection, user, payload)
        if view_name == "stock_addresses":
            profile = operations.get(connection, user["id"])
            rights = set(profile["rights"]) if profile and profile["enabled"] else set()
            if not rights & {"pickup", "stock", "pick"}:
                raise PermissionError("Bu bo‘limga ruxsat yo‘q.")
            return stock_addresses.list_addresses(connection)
        result = operations.view(connection, user["id"], view_name)
        if view_name == "pickup" and isinstance(result, list):
            return stock_addresses.enrich_pickups(connection, result)
        return result

    def _operations_action(self, connection, user, payload):
        command = payload.get("cmd")
        if command in ("pick", "staff_expense"):
            runner = operations.pick if command == "pick" else operations.staff_expense
            return runner(connection, user["id"], payload.get("args"), payload.get("requestId"))
        operations.authorize_action(connection, user["id"], command, payload.get("args"))
        return action(connection, user, command, payload.get("args"), payload.get("requestId"))

    def _route_operations(self, payload, user):
        if self.path == "/api/analytics":
            with self._readonly() as connection:
                return worker_access.search(connection, user["id"], ADMIN, payload.get("filters"))
        if self.path == "/api/view":
            with self._readonly() as connection:
                if worker_access.role(connection, user["id"], ADMIN) != "operations":
                    raise PermissionError("Ruxsat yopilgan.")
                return self._operations_view(connection, user, payload)
        if self.path == "/api/action":
            with core.tx() as connection:
                if worker_access.role(connection, user["id"], ADMIN) != "operations":
                    raise PermissionError("Ruxsat yopilgan.")
                return self._operations_action(connection, user, payload)
        raise PermissionError("Bu amalga ruxsat yo‘q.")

    def _shop_receipt(self, payload, user, role):
        import base64

        with self._readonly() as connection:
            if role == "manager":
                if worker_access.role(connection, user["id"], ADMIN) != "manager":
                    raise PermissionError("Ruxsat yopilgan.")
            elif role == "operations":
                operations.global_right(connection, user["id"], "shop_read")
            elif role == "business" and not operations.all_business(connection, user["id"]):
                raise PermissionError("Ruxsat o‘zgargan.")
            elif role not in ("admin", "business"):
                raise PermissionError("Bu bo‘limga ruxsat yo‘q.")
            blob, number = shop_desk.receipt_pdf(connection, payload.get("sale"))
        return {"pdf": base64.b64encode(blob).decode(), "number": number}

    def _route_manager(self, payload, user):
        if self.path == "/api/view" and payload.get("view") == "shop":
            with self._readonly() as connection:
                if worker_access.role(connection, user["id"], ADMIN) != "manager":
                    raise PermissionError("Ruxsat yopilgan.")
                return {
                    **_manager_shop(connection),
                }
        if self.path == "/api/action" and payload.get("cmd") in (
            "shop_sell",
            "shop_credit_sell",
            "shop_sell_full",
            "shop_credit_sell_full",
        ):
            args = payload.get("args")
            expected = {"shop_sell": 5, "shop_credit_sell": 5, "shop_sell_full": 13, "shop_credit_sell_full": 14}
            if not isinstance(args, list) or len(args) != expected[payload["cmd"]]:
                raise ValueError("Ma’lumot noto‘g‘ri.")
            args = list(args)
            if payload["cmd"] in ("shop_sell", "shop_sell_full"):
                args[3] = "0"
            with core.tx() as connection:
                if worker_access.role(connection, user["id"], ADMIN) != "manager":
                    raise PermissionError("Ruxsat yopilgan.")
                return action(connection, user, payload["cmd"], args, payload.get("requestId"))
        raise PermissionError("Faqat do‘kon sotuvlari.")

    def _require_staff_area(self, role):
        analytics_ok = role == "analytics" and self.path == "/api/analytics"
        check_paths = ("/api/customer_check", "/api/customer_check_send")
        check_ok = role in ("business", "sales_delegate") and self.path in check_paths
        if role != "admin" and not analytics_ok and not check_ok:
            raise PermissionError("Bu bo‘limga ruxsat yo‘q.")

    def _operations_staff(self, payload, user, role):
        if role != "admin":
            raise PermissionError("Faqat administrator.")
        if payload.get("op") == "list":
            with closing(core.conn()) as connection:
                return {
                    "staff": operations.list_staff(connection),
                    "companies": [dict(row) for row in core.rows(connection, "SELECT id,name FROM companies")],
                }
        if payload.get("op") == "save":
            with core.tx() as connection:
                return operations.grant(connection, user["id"], ADMIN, payload)
        raise ValueError("Amal noma’lum.")

    def _analytics_staff(self, payload, user, role):
        if payload.get("op") == "list":
            with closing(core.conn()) as connection:
                return worker_access.list_staff(connection)
        if payload.get("op") == "save":
            with core.tx() as connection:
                return worker_access.change(connection, user["id"], payload, ADMIN)
        raise ValueError("Amal noma’lum.")

    def _customer_check(self, payload, user, role):
        with self._readonly() as connection:
            if role == "business" and not operations.all_business(connection, user["id"]):
                raise PermissionError("Ruxsat o‘zgargan.")
            if role == "sales_delegate":
                operations.global_right(connection, user["id"], "sales_manage")
            statement = (
                customer_v2.get_check(connection, payload.get("customer"), payload["check"])
                if payload.get("check")
                else customer_v2.statement(connection, payload.get("customer"), payload.get("start"))
            )
        statement = receipt_png.public_view(statement)
        digest = hashlib.sha256(json.dumps(statement, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        if self.path.endswith("_send"):
            if payload.get("digest") != digest:
                raise ValueError("Hisob o‘zgargan. Chekni qayta oching.")
            return {"pages": receipt_png.send_to_admin(TOKEN, user["id"], statement)}
        return {**statement, "digest": digest}

    def _sale_receipt(self, payload, user, role):
        import base64

        with self._readonly() as connection:
            if role == "business" and not operations.all_business(connection, user["id"]):
                raise PermissionError("Ruxsat o‘zgargan.")
            if role == "sales_delegate":
                operations.global_right(connection, user["id"], "sales_manage")
            receipt = sale_receipt.receipt_data(connection, payload.get("batch"), payload.get("sale"))
        if payload.get("format") == "xlsx":
            blob = sale_receipt.render_xlsx(receipt)
            if self.path.endswith("_send"):
                if not TOKEN:
                    raise ValueError("Bot sozlanmagan.")
                sale_receipt.send_document(
                    TOKEN,
                    user["id"],
                    blob,
                    "DODA-chek-" + receipt["number"] + ".xlsx",
                    "DODA TECH · Chek #" + receipt["number"],
                )
                return {"sent": True}
            return {"xlsx": base64.b64encode(blob).decode(), "number": receipt["number"]}
        blob = sale_receipt.render(receipt)
        if self.path.endswith("_send"):
            if not TOKEN:
                raise ValueError("Bot sozlanmagan.")
            sale_receipt.send_photo(TOKEN, user["id"], blob, "DODA TECH · Chek #" + receipt["number"])
            return {"sent": True}
        return {"png": base64.b64encode(blob).decode(), "number": receipt["number"]}

    def _analytics_search(self, payload, user, role):
        with self._readonly() as connection:
            return worker_access.search(connection, user["id"], ADMIN, payload.get("filters"))

    def _admin_view(self, payload, user, role):
        with self._readonly() as connection:
            return data(connection, payload.get("view"), payload.get("start"), payload.get("end"), light=True)

    def _bootstrap(self, user, role, full):
        effective_role = "business" if full else role
        initial_view = {
            "admin": "home",
            "business": "home",
            "operations": "staff_home",
            "manager": "shop",
        }.get(effective_role)
        result = {"role": effective_role, "uid": user["id"], "initial_view": initial_view}
        if initial_view is None:
            return result
        with self._readonly() as connection:
            if effective_role in ("admin", "business"):
                result["initial"] = data(connection, "home", light=True)
            elif effective_role == "operations":
                result["initial"] = self._operations_view(connection, user, {"view": initial_view})
            elif effective_role == "manager":
                if worker_access.role(connection, user["id"], ADMIN) != "manager":
                    raise PermissionError("Ruxsat yopilgan.")
                result["initial"] = {
                    **_manager_shop(connection),
                }
        return result

    def _admin_action(self, payload, user, role):
        with core.tx() as connection:
            return action(connection, user, payload.get("cmd"), payload.get("args"), payload.get("requestId"))

    def _route_post(self, payload, user, role, full):
        path = self.path
        check_paths = ("/api/customer_check", "/api/customer_check_send")
        if path in ("/api/sale_receipt", "/api/sale_receipt_send"):
            check_paths = check_paths + (path,)
        if path == "/api/access":
            return {"role": "business" if full else role, "uid": user["id"]}
        if path == "/api/bootstrap":
            return self._bootstrap(user, role, full)
        if path == "/api/order_finance":
            return self._order_finance(payload, user)
        if full:
            routed = self._route_full_business(payload, user)
            if path in ("/api/view", "/api/action"):
                return routed
            if path in check_paths:
                role = "business"
        if role == "operations" and path in check_paths:
            with closing(core.conn()) as connection:
                connection.execute("PRAGMA query_only=ON")
                operations.global_right(connection, user["id"], "sales_manage")
            role = "sales_delegate"
        if path == "/api/shop_receipt":
            return self._shop_receipt(payload, user, role)
        if role == "operations":
            return self._route_operations(payload, user)
        if role == "manager":
            return self._route_manager(payload, user)
        self._require_staff_area(role)
        routes = {
            "/api/operations_staff": self._operations_staff,
            "/api/analytics_staff": self._analytics_staff,
            "/api/customer_check": self._customer_check,
            "/api/customer_check_send": self._customer_check,
            "/api/sale_receipt": self._sale_receipt,
            "/api/sale_receipt_send": self._sale_receipt,
            "/api/analytics": self._analytics_search,
            "/api/view": self._admin_view,
        }
        return routes.get(path, self._admin_action)(payload, user, role)

    def do_POST(self):
        acquired = self.server.slots.acquire(timeout=8)
        if not acquired:
            return self.reply(503, {"error": "Server band. Qayta urinib ko‘ring."})
        try:
            self._do_POST()
        finally:
            self.server.slots.release()

    def _do_POST(self):
        try:
            if self.path not in (
                "/api/view",
                "/api/action",
                "/api/customer_check",
                "/api/customer_check_send",
                "/api/sale_receipt",
                "/api/sale_receipt_send",
                "/api/analytics",
                "/api/access",
                "/api/bootstrap",
                "/api/analytics_staff",
                "/api/operations_staff",
                "/api/order_finance",
                "/api/shop_receipt",
            ):
                return self.reply(404, {"error": "Topilmadi"})
            dev_browser = self._dev_browser()
            if not dev_browser and self.headers.get("Origin") != ORIGIN:
                raise PermissionError("Ilovani Telegramdan oching.")
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 64000:
                raise ValueError("So‘rov hajmi noto‘g‘ri.")
            self.connection.settimeout(10)
            payload = json.loads(self.rfile.read(length))
            user = _dev_user(payload) if dev_browser else None
            if user is None:
                if self.headers.get("Origin") != ORIGIN:
                    raise PermissionError("Ilovani Telegramdan oching.")
                user = verify(payload.get("initData"), TOKEN)
            with closing(core.conn()) as connection:
                connection.execute("PRAGMA query_only=ON")
                role = worker_access.role(connection, user["id"], ADMIN)
                full = role == "operations" and operations.all_business(connection, user["id"])
            self.reply(200, {"data": self._route_post(payload, user, role, full)})
        except PermissionError as error:
            self.reply(403, {"error": str(error)})
        except (ValueError, TypeError, KeyError, AttributeError, sqlite3.IntegrityError) as error:
            if isinstance(error, sqlite3.IntegrityError):
                raw = str(error)
                if "orders.store" in raw and "orders.number" in raw:
                    message = "Bu buyurtma allaqachon saqlangan. Bir xil do‘kon va buyurtma raqami qayta yozilmaydi."
                else:
                    message = "Ma’lumotni tekshiring."
            elif isinstance(error, ValueError):
                message = str(error)
                if "UNIQUE constraint" in message or "constraint failed" in message.lower():
                    message = "Ma’lumotni tekshiring."
            else:
                message = "Ma’lumotni tekshiring."
            self.reply(400, {"error": message})
        except Exception as error:
            logging.error("Mini App error: %s", type(error).__name__)
            self.reply(500, {"error": "Server xatosi. Keyinroq qayta urinib ko‘ring."})


def _dev_user(payload):
    if not isinstance(payload, dict) or "initData" in payload or "devUser" not in payload:
        return None
    dev_user = payload.get("devUser")
    if type(dev_user) is not int or dev_user <= 0:
        raise PermissionError("Kirish tasdiqlanmadi. Ilovani qayta oching.")
    return {"id": dev_user, "first_name": "Dev"}


if __name__ == "__main__":
    if os.environ.get("DODA_MINIAPP_DEV") == "1":
        logging.warning("DODA_MINIAPP_DEV=1: localhost browser login is enabled. Never set this on a server.")
    if not TOKEN or not ADMIN or not core.DB.is_file():
        raise SystemExit("Bot konfiguratsiyasi yoki baza topilmadi.")
    with closing(core.conn()) as connection:
        core.ensure_schema(connection)
        connection.commit()
        connection.execute("SELECT id FROM companies LIMIT 1").fetchone()
    MiniServer(("127.0.0.1", 8765), Handler).serve_forever()
