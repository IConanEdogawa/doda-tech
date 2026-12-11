"""Shared command validation for the bot and the Excel input sheets."""

import json

import core

# Commands and workbook input share the exact same validation and database transaction.
SPEC = {
    "company": ("admin", "Kompaniya", ["Nomi"]),
    "bank": (
        "admin",
        "Bank hisobi",
        ["Kompaniya", "Bank", "Turi credit/debit", "Limit KRW (debit 0)", "Boshlang‘ich qarz yoki balans"],
    ),
    "card": ("admin", "Karta", ["Bank ID", "Egasi", "Birinchi 8", "Oxirgi 4"]),
    "accountowner": ("buyers", "Akkaunt egasi", ["Platforma", "Akkaunt ID", "Egasi"]),
    "profile": ("buyers", "Xarid akkaunti", ["Platforma", "Akkaunt (ixtiyoriy)", "Oluvchi", "Manzil"]),
    "purchase": (
        "purchase",
        "Xarid (bitta model)",
        [
            "Platforma",
            "Buyurtma raqami",
            "Sana",
            "Karta ID",
            "Akkaunt (ixtiyoriy)",
            "Oluvchi",
            "Manzil",
            "Model",
            "CPU",
            "RAM",
            "SSD",
            "Display",
            "Soni",
            "Haqiqiy karta summasi KRW",
            "Tarixiy 0/1",
            "GPU",
            "Operatsion tizim",
            "Rang",
        ],
    ),
    "pick": ("pickup", "Yuk olish", ["Lot ID", "Soni"]),
    "arrive": ("pickup", "Yetib kelgan", ["Lot ID", "Soni"]),
    "cancel": ("returns", "Bekor qilish", ["Lot ID", "Soni"]),
    "cardrefund": ("returns", "Karta refund", ["Buyurtma ID", "Summa KRW", "Sana"]),
    "pay": ("payments", "Kredit to‘lovi", ["Bank ID", "Summa KRW", "Sana"]),
    "deposit": ("payments", "Debit pul tashlash", ["Bank ID", "Summa KRW", "Sana"]),
    "sale": ("sale", "Sotuv", ["Mijoz", "Model", "Soni", "Bir dona USD", "Sana"]),
    "salelot": (
        "sale",
        "Lot bo‘yicha sotuv",
        ["Mijoz", "Model", "Soni", "Bir dona USD", "Sana", "Lot ID lar (vergul)"],
    ),
    "salereturn": ("returns", "Mijoz qaytardi", ["Sotuv ID", "Soni"]),
    " transfer": ("returns", "Mijozga o‘tkazish", ["Sotuv ID", "Soni", "Yangi mijoz", "Bir dona USD", "Sana"]),
    "customerpay": ("customers", "Mijoz to‘lovi", ["Mijoz", "Summa USD", "Sana"]),
    "expense": (
        "expenses",
        "Xarajat",
        ["Kompaniya", "Kim to‘ladi", "Izoh", "Summa KRW", "Manba personal/company", "Sana"],
    ),
    "reimburse": ("expenses", "Xodimga qaytarish", ["Kompaniya", "Kimga", "Summa KRW", "Sana"]),
    "companypay": ("payments", "Kompaniyaga to‘lov", ["Kompaniya", "Summa KRW", "Sana"]),
    "serial": ("stock", "Seriya raqam", ["Lot ID", "Seriya"]),
    "staff": ("admin", "Xodim ruxsati", ["Telegram ID", "Ism", "Ruxsatlar vergul bilan"]),
}
SPEC["transfer"] = SPEC.pop(" transfer")


def run(c, cmd, p, actor="excel-admin", worker=None):
    if cmd == "purchase" and len(p) in (14, 15):
        p = list(p) + ["", "", ""]
    if cmd in ("profile", "purchase") and len(p) == len(SPEC[cmd][2]) - 1:
        p = list(p)
        p.insert(1 if cmd == "profile" else 4, "")
    if cmd not in SPEC or len(p) != len(SPEC[cmd][2]):
        raise ValueError("Ustunlar soni noto‘g‘ri.")
    if cmd == "company":
        return core.add_company(c, *p)
    if cmd == "bank":
        return core.group(c, *p)
    if cmd == "card":
        return core.add_card(c, *p)
    if cmd == "profile":
        return core.profile(c, core.store(p[0]), *p[1:])
    if cmd == "purchase":
        st, o, dt, k, a, r, ad, m, cpu, ram, ssd, disp, q, charge, h, gpu, os, color = p
        if str(h) not in ("0", "1", ""):
            raise ValueError("Tarixiy 0/1.")
        return core.purchase(
            c,
            dict(
                store=st,
                order_id=o,
                date=dt,
                card_id=k,
                account=a,
                recipient=r,
                address=ad,
                card_amount=charge,
                historical=str(h) == "1",
                items=[dict(model=m, cpu=cpu, ram=ram, ssd=ssd, display=disp, gpu=gpu, os=os, color=color, qty=q)],
            ),
        )
    if cmd == "pick":
        return core.pick(c, *p, actor=actor, worker=worker or "Excel administrator")
    if cmd == "accountowner":
        st, ac, name = core.store(p[0]), core.val(p[1]), core.val(p[2])
        c.execute(
            "INSERT INTO account_owners VALUES(?,?,?) ON CONFLICT(store,account) DO UPDATE SET owner=excluded.owner",
            (st, ac, name),
        )
        return ac
    if cmd == "arrive":
        l, q = map(core.num, p)
        r = core.one(c, "SELECT * FROM lots WHERE id=?", (l,))
        q += r["arrived"]
        if q > r["qty"] - r["canceled"]:
            raise ValueError("Yetib kelgan soni ortiqcha.")
        c.execute("UPDATE lots SET arrived=? WHERE id=?", (q, l))
        return l
    if cmd == "cancel":
        return core.cancel(c, *p)
    if cmd == "cardrefund":
        return core.refund(c, *p)
    if cmd in ("pay", "deposit"):
        return core.event(c, core.num(p[0]), "payment" if cmd == "pay" else "deposit", p[1], p[2])
    if cmd == "sale":
        return core.sale(c, *p)
    if cmd == "salelot":
        return core.sale(c, *p[:5], lot_ids=[core.num(x.strip()) for x in str(p[5]).split(",")])
    if cmd in ("salereturn", "transfer"):
        if (
            c.execute("SELECT 1 FROM sqlite_master WHERE name='export_lines'").fetchone()
            and c.execute("SELECT 1 FROM export_lines WHERE sale=?", (core.num(p[0]),)).fetchone()
        ):
            raise ValueError("Eksport sotuvini Mini App → Sotuvni qaytarish bo‘limidan boshqaring.")
        return core.sale_return(c, *p) if cmd == "salereturn" else core.transfer(c, *p)
    if cmd == "customerpay":
        return core.customer_pay(c, *p)
    if cmd == "expense":
        return core.expense(c, *p)
    if cmd == "reimburse":
        return core.reimburse(c, *p)
    if cmd == "companypay":
        return core.company_pay(c, *p)
    if cmd == "serial":
        l = core.num(p[0])
        r = core.one(c, "SELECT qty FROM lots WHERE id=?", (l,))
        n = core.one(c, "SELECT COUNT(*) FROM serials WHERE lot=?", (l,))[0]
        if n >= r[0]:
            raise ValueError("Seriya raqamlari soni ortiqcha.")
        return core.insert(c, "INSERT INTO serials VALUES(?,?)", (core.val(p[1]), l))
    if cmd == "staff":
        u = core.num(p[0])
        rr = [x.strip() for x in str(p[2]).split(",") if x.strip() and x.strip() != "none"]
        if not set(rr) <= set(core.RIGHTS):
            raise ValueError("Ruxsatlar noto‘g‘ri.")
        c.execute(
            "INSERT INTO staff VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET name=excluded.name,rights=excluded.rights",
            (u, core.val(p[1]), json.dumps(rr)),
        )
        return u
    raise ValueError("Buyruq mavjud emas.")


def helptext(cmd):
    h = list(SPEC[cmd][2])
    if cmd in ("profile", "purchase"):
        h.pop(1 if cmd == "profile" else 4)
        h[h.index("Oluvchi")] = "ID egasi"
    return "/" + cmd + " " + " | ".join(h)
