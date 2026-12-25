"""DODA v1 core. Integer KRW, integer USD cents, atomic SQLite ledger."""

import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from pathlib import Path
from zoneinfo import ZoneInfo

from legacy import bank as legacy_bank
from legacy import clean, num, textval
from legacy import store as legacy_store

ROOT = Path(os.environ.get("DODA_DATA", "/var/lib/doda-tech-bot"))
DB = ROOT / "doda_business_v100.db"
TZ = ZoneInfo("Asia/Seoul")
COMPANIES = ["ETY GLOBAL", "KORUZ HOLDING", "BM HOLDING", "MK HOLDING", "SOMOK"]
RIGHTS = [
    "purchase",
    "sale",
    "stock",
    "pickup",
    "buyers",
    "cards",
    "payments",
    "expenses",
    "reports",
    "excel",
    "returns",
    "history",
    "customers",
]

DEVICE_TYPES = (
    "hair_dryer",
    "laptop",
    "desktop",
    "phone",
    "tablet",
    "headphones",
    "watch",
    "tv",
    "vacuum",
    "appliance",
    "camera",
    "gaming",
    "accessory",
    "other",
)

_DEVICE_KEYWORDS = (
    (
        "hair_dryer",
        (
            "hair dryer",
            "hairdryer",
            "supersonic",
            "airwrap",
            "corrale",
            "airstrait",
            "фен",
            "드라이기",
            "헤어드라이",
            "에어랩",
            "슈퍼소닉",
        ),
    ),
    (
        "vacuum",
        (
            "vacuum",
            "robot cleaner",
            "spot+scrub",
            "nurobi",
            "roborock",
            "dreame",
            "gen5detect",
            "v15 detect",
            "v12 detect",
            "v11",
            "пылесос",
            "청소기",
            "로봇청소기",
        ),
    ),
    (
        "laptop",
        (
            "laptop",
            "macbook",
            "notebook",
            "ultrabook",
            "thinkpad",
            "ideapad",
            "zenbook",
            "vivobook",
            "legion",
            "rog strix",
            "rog zephyrus",
            "tuf gaming",
            "predator",
            "nitro",
            "victus",
            "omen",
            "pavilion",
            "inspiron",
            "latitude",
            "xps ",
            "lg gram",
            "galaxy book",
            "surface laptop",
            "ноутбук",
            "노트북",
        ),
    ),
    (
        "desktop",
        (
            "desktop",
            "imac",
            "mac mini",
            "mac studio",
            "mac pro",
            "workstation",
            "all-in-one",
            "моноблок",
            "десктоп",
            "데스크탑",
            "컴퓨터",
        ),
    ),
    (
        "tablet",
        (
            "ipad",
            "galaxy tab",
            "tablet",
            "surface pro",
            "планшет",
            "태블릿",
            "아이패드",
        ),
    ),
    (
        "phone",
        (
            "iphone",
            "smartphone",
            "galaxy s2",
            "galaxy z ",
            "galaxy a",
            "galaxy fold",
            "galaxy flip",
            "pixel ",
            "redmi",
            "xiaomi",
            "poco ",
            "телефон",
            "смартфон",
            "스마트폰",
            "휴대폰",
            "아이폰",
        ),
    ),
    (
        "headphones",
        (
            "airpods",
            "galaxy buds",
            "headphone",
            "earphone",
            "earbud",
            "wh-1000",
            "wf-1000",
            "beats ",
            "bose quietcomfort",
            "наушники",
            "이어폰",
            "헤드폰",
            "에어팟",
            "버즈",
        ),
    ),
    (
        "watch",
        (
            "apple watch",
            "galaxy watch",
            "smartwatch",
            "garmin",
            "часы",
            "워치",
            "스마트워치",
        ),
    ),
    (
        "tv",
        (
            "oled tv",
            "qled",
            "smart tv",
            "television",
            "monitor",
            "монитор",
            "телевизор",
            "모니터",
            "티비",
        ),
    ),
    (
        "camera",
        (
            "camera",
            "gopro",
            "osmo",
            "dji ",
            "lumix",
            "fujifilm",
            "canon eos",
            "sony alpha",
            "камера",
            "카메라",
            "고프로",
        ),
    ),
    (
        "gaming",
        (
            "playstation",
            "ps5",
            "ps4",
            "xbox",
            "nintendo",
            "steam deck",
            "rog ally",
            "console",
            "приставка",
            "консоль",
            "게임기",
            "닌텐도",
            "플레이스테이션",
        ),
    ),
    (
        "appliance",
        (
            "purifier",
            "humidifier",
            "coffee",
            "espresso",
            "microwave",
            "refrigerator",
            "fridge",
            "washer",
            "blender",
            "toaster",
            "kettle",
            "air fryer",
            "공기청정기",
            "가습기",
            "커피머신",
            "전자레인지",
            "냉장고",
            "세탁기",
        ),
    ),
    (
        "accessory",
        (
            "charger",
            "cable",
            "adapter",
            "case",
            "cover",
            "mouse",
            "keyboard",
            "hub",
            "dock",
            "powerbank",
            "strap",
            "apple pencil",
            "stylus",
            "чехол",
            "заряд",
            "мышь",
            "клавиатура",
            "충전기",
            "케이블",
            "마우스",
            "키보드",
            "케이스",
            "어댑터",
        ),
    ),
)


def normalize_device_type(value):
    key = str(value or "").strip().lower().replace("-", "_").replace(" ", "_")
    return key if key in DEVICE_TYPES else ""


def infer_device_type(model, specs="", explicit=None):
    chosen = normalize_device_type(explicit)
    if chosen and chosen != "other":
        return chosen
    haystack = f"{model or ''} {specs or ''}".casefold()
    for kind, keywords in _DEVICE_KEYWORDS:
        if any(kw in haystack for kw in keywords):
            return kind
    # Spec-based heuristic: CPU + RAM/SSD usually indicates a laptop unless desktop matched above.
    if specs and any(
        tok in haystack for tok in ("rtx ", "gtx ", "ryzen ", "core i", "core ultra", "m1", "m2", "m3", "m4")
    ):
        return "laptop"
    return chosen or "other"


SCHEMA = """
CREATE TABLE IF NOT EXISTS companies(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS banks(id INTEGER PRIMARY KEY,company INTEGER NOT NULL REFERENCES companies,bank TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('credit','debit')),limit_krw INTEGER NOT NULL,opening INTEGER NOT NULL,UNIQUE(company,bank,kind));
CREATE TABLE IF NOT EXISTS cards(id INTEGER PRIMARY KEY,bank_id INTEGER NOT NULL REFERENCES banks,holder TEXT NOT NULL,prefix TEXT NOT NULL,suffix TEXT NOT NULL,UNIQUE(bank_id,prefix,suffix));
CREATE TABLE IF NOT EXISTS profiles(id INTEGER PRIMARY KEY,store TEXT NOT NULL,account TEXT NOT NULL DEFAULT '',recipient TEXT NOT NULL,address TEXT NOT NULL,phone TEXT NOT NULL DEFAULT '',postcode TEXT NOT NULL DEFAULT '',UNIQUE(store,account,recipient,address,phone,postcode));
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,store TEXT NOT NULL,number TEXT NOT NULL,dt TEXT NOT NULL,card INTEGER NOT NULL REFERENCES cards,profile INTEGER NOT NULL REFERENCES profiles,charge INTEGER NOT NULL CHECK(charge>=0),historical INTEGER NOT NULL DEFAULT 0,UNIQUE(store,number));
CREATE TABLE IF NOT EXISTS lots(id INTEGER PRIMARY KEY,order_id INTEGER NOT NULL REFERENCES orders,model TEXT NOT NULL,cpu TEXT NOT NULL DEFAULT '',ram TEXT NOT NULL DEFAULT '',ssd TEXT NOT NULL DEFAULT '',display TEXT NOT NULL DEFAULT '',qty INTEGER NOT NULL CHECK(qty>0),cost INTEGER NOT NULL CHECK(cost>=0),arrived INTEGER NOT NULL DEFAULT 0,picked INTEGER NOT NULL DEFAULT 0,canceled INTEGER NOT NULL DEFAULT 0,CHECK(arrived>=picked AND picked>=0 AND canceled>=0 AND arrived+canceled<=qty));
CREATE TABLE IF NOT EXISTS bank_events(id INTEGER PRIMARY KEY,bank_id INTEGER NOT NULL REFERENCES banks,card INTEGER REFERENCES cards,kind TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),delta INTEGER NOT NULL,dt TEXT NOT NULL,order_id INTEGER REFERENCES orders,note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY,customer INTEGER NOT NULL REFERENCES customers,model TEXT NOT NULL,qty INTEGER NOT NULL CHECK(qty>0),usd_cents INTEGER NOT NULL CHECK(usd_cents>0),dt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS allocations(id INTEGER PRIMARY KEY,sale INTEGER NOT NULL REFERENCES sales,lot INTEGER NOT NULL REFERENCES lots,qty INTEGER NOT NULL CHECK(qty>0),returned INTEGER NOT NULL DEFAULT 0 CHECK(returned>=0 AND returned<=qty));
CREATE TABLE IF NOT EXISTS customer_payments(id INTEGER PRIMARY KEY,customer INTEGER NOT NULL REFERENCES customers,amount INTEGER NOT NULL CHECK(amount>0),dt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY,company INTEGER NOT NULL REFERENCES companies,person TEXT NOT NULL,description TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),source TEXT NOT NULL,dt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reimbursements(id INTEGER PRIMARY KEY,company INTEGER NOT NULL REFERENCES companies,person TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),dt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS company_payments(id INTEGER PRIMARY KEY,company INTEGER NOT NULL REFERENCES companies,amount INTEGER NOT NULL CHECK(amount>0),dt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS serials(serial TEXT PRIMARY KEY COLLATE NOCASE,lot INTEGER NOT NULL REFERENCES lots);
CREATE TABLE IF NOT EXISTS staff(uid INTEGER PRIMARY KEY,name TEXT NOT NULL,rights TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pickup_events(id INTEGER PRIMARY KEY,lot INTEGER NOT NULL REFERENCES lots,qty INTEGER NOT NULL CHECK(qty>0),actor TEXT NOT NULL,worker TEXT NOT NULL,dt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS account_owners(store TEXT NOT NULL,account TEXT NOT NULL,owner TEXT NOT NULL,PRIMARY KEY(store,account));
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,dt TEXT NOT NULL,ref TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS miniapp_requests(ref TEXT PRIMARY KEY,digest TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS image_hashes(hash TEXT PRIMARY KEY,ref TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
"""


FEATURE_SCHEMA = (
    "CREATE TABLE IF NOT EXISTS export_batches(id INTEGER PRIMARY KEY, customer INTEGER NOT NULL REFERENCES customers, dt TEXT NOT NULL, cargo_krw INTEGER, other_krw INTEGER, cost_note TEXT NOT NULL DEFAULT '')",
    "CREATE TABLE IF NOT EXISTS export_lines(sale INTEGER PRIMARY KEY REFERENCES sales, batch INTEGER NOT NULL REFERENCES export_batches, lot INTEGER NOT NULL REFERENCES lots, qty INTEGER NOT NULL, unit_cost INTEGER NOT NULL, weight_g INTEGER NOT NULL, tariff_cents INTEGER NOT NULL, offer_cents INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS export_receipts(payment INTEGER PRIMARY KEY REFERENCES customer_payments, batch INTEGER NOT NULL REFERENCES export_batches, won INTEGER, exchange_dt TEXT)",
    "CREATE TABLE IF NOT EXISTS customer_v2_payments(id INTEGER PRIMARY KEY, customer INTEGER NOT NULL REFERENCES customers, dt TEXT NOT NULL, amount INTEGER NOT NULL, won INTEGER NOT NULL, rate TEXT NOT NULL, exchange_dt TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS customer_v2_parts(payment INTEGER PRIMARY KEY REFERENCES customer_payments, group_id INTEGER NOT NULL REFERENCES customer_v2_payments, won INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS customer_v2_checks(id INTEGER PRIMARY KEY, customer INTEGER NOT NULL REFERENCES customers, kind TEXT NOT NULL, source INTEGER NOT NULL, dt TEXT NOT NULL, snapshot TEXT NOT NULL, UNIQUE(kind,source))",
    "CREATE TABLE IF NOT EXISTS customer_v2_sale_rates(batch INTEGER PRIMARY KEY REFERENCES export_batches, rate TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS shop_stock(id INTEGER PRIMARY KEY,lot INTEGER NOT NULL REFERENCES lots,qty INTEGER NOT NULL CHECK(qty>0),cost INTEGER NOT NULL CHECK(cost>=0),dt TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS shop_sales(id INTEGER PRIMARY KEY,stock INTEGER NOT NULL REFERENCES shop_stock,qty INTEGER NOT NULL CHECK(qty>0),price INTEGER NOT NULL CHECK(price>0),won INTEGER CHECK(won>0),dt TEXT NOT NULL,exchange_dt TEXT)",
    "CREATE TABLE IF NOT EXISTS shop_managers(uid INTEGER PRIMARY KEY,name TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)))",
    "CREATE TABLE IF NOT EXISTS shop_expenses(id INTEGER PRIMARY KEY,amount INTEGER NOT NULL CHECK(amount>0),dt TEXT NOT NULL,note TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS partner_rules(company INTEGER PRIMARY KEY REFERENCES companies,shares TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS partner_closed(batch INTEGER NOT NULL REFERENCES export_batches,company INTEGER NOT NULL REFERENCES companies,profit INTEGER NOT NULL,shares TEXT NOT NULL,dt TEXT NOT NULL,PRIMARY KEY(batch,company))",
    "CREATE TABLE IF NOT EXISTS partner_paid(id INTEGER PRIMARY KEY,batch INTEGER NOT NULL,company INTEGER NOT NULL,name TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount!=0),dt TEXT NOT NULL,FOREIGN KEY(batch,company) REFERENCES partner_closed(batch,company))",
    "CREATE TABLE IF NOT EXISTS approved_returns(id INTEGER PRIMARY KEY,sale INTEGER NOT NULL REFERENCES sales,qty INTEGER NOT NULL CHECK(qty>0),dt TEXT NOT NULL,note TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS shop_credit_customers(id INTEGER PRIMARY KEY,name TEXT NOT NULL,name_key TEXT NOT NULL UNIQUE)",
    "CREATE TABLE IF NOT EXISTS shop_credit_sales(sale INTEGER PRIMARY KEY REFERENCES shop_sales(id),customer INTEGER NOT NULL REFERENCES shop_credit_customers(id))",
    "CREATE TABLE IF NOT EXISTS shop_credit_payments(id INTEGER PRIMARY KEY,sale INTEGER NOT NULL REFERENCES shop_credit_sales(sale),amount INTEGER NOT NULL CHECK(amount>0),won INTEGER NOT NULL CHECK(won>0),dt TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS operations_staff(uid INTEGER PRIMARY KEY,name TEXT NOT NULL,enabled INTEGER NOT NULL,companies TEXT NOT NULL,rights TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS shop_company_payments(id INTEGER PRIMARY KEY,company INTEGER NOT NULL REFERENCES companies,amount INTEGER NOT NULL CHECK(amount>0),dt TEXT NOT NULL,note TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS analytics_staff(uid INTEGER PRIMARY KEY,name TEXT NOT NULL,enabled INTEGER NOT NULL,show_customer INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS analytics_photo_quota(uid INTEGER,day TEXT,n INTEGER NOT NULL,PRIMARY KEY(uid,day))",
    "CREATE TABLE IF NOT EXISTS pickup_reversals(pickup_id INTEGER PRIMARY KEY REFERENCES pickup_events(id),actor TEXT NOT NULL,worker TEXT NOT NULL,dt TEXT NOT NULL)",
    # Item-level FIFO debt payment allocations with FX metadata.
    "CREATE TABLE IF NOT EXISTS sale_item_payments(id INTEGER PRIMARY KEY, payment_group INTEGER NOT NULL REFERENCES customer_v2_payments(id), sale INTEGER NOT NULL REFERENCES sales(id), amount_usd_cents INTEGER NOT NULL CHECK(amount_usd_cents>0), amount_krw INTEGER NOT NULL CHECK(amount_krw>=0), fx_rate REAL NOT NULL CHECK(fx_rate>0), dt TEXT NOT NULL)",
    # Mini-app request idempotency; created on mini-app startup even if core.init() never ran.
    "CREATE TABLE IF NOT EXISTS miniapp_requests(ref TEXT PRIMARY KEY,digest TEXT NOT NULL)",
    # Saved warehouse delivery addresses used to unmask receipt addresses.
    "CREATE TABLE IF NOT EXISTS stock_addresses(id INTEGER PRIMARY KEY, label TEXT NOT NULL DEFAULT '', address TEXT NOT NULL, postcode TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS sale_line_amounts(sale INTEGER PRIMARY KEY REFERENCES sales, line_usd_cents INTEGER NOT NULL CHECK(line_usd_cents>=0), qty INTEGER NOT NULL CHECK(qty>0))",
)


def ensure_schema(connection):
    """Create feature tables and idempotently add new columns if missing."""
    for statement in FEATURE_SCHEMA:
        connection.execute(statement)
    lot_cols = {r[1] for r in connection.execute("PRAGMA table_info(lots)")}
    if lot_cols and "device_type" not in lot_cols:
        connection.execute("ALTER TABLE lots ADD COLUMN device_type TEXT NOT NULL DEFAULT ''")
    sale_cols = {r[1] for r in connection.execute("PRAGMA table_info(sales)")}
    if sale_cols:
        if "fx_rate" not in sale_cols:
            connection.execute("ALTER TABLE sales ADD COLUMN fx_rate REAL")
        if "cost_krw" not in sale_cols:
            connection.execute("ALTER TABLE sales ADD COLUMN cost_krw INTEGER")
    pay_cols = {r[1] for r in connection.execute("PRAGMA table_info(customer_v2_payments)")}
    if pay_cols:
        if "currency" not in pay_cols:
            connection.execute("ALTER TABLE customer_v2_payments ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD'")
        if "original_amount" not in pay_cols:
            connection.execute("ALTER TABLE customer_v2_payments ADD COLUMN original_amount INTEGER NOT NULL DEFAULT 0")
    batch_cols = {r[1] for r in connection.execute("PRAGMA table_info(export_batches)")}
    if batch_cols:
        if "cargo_usd_cents" not in batch_cols:
            connection.execute("ALTER TABLE export_batches ADD COLUMN cargo_usd_cents INTEGER NOT NULL DEFAULT 0")
        if "cargo_currency" not in batch_cols:
            connection.execute("ALTER TABLE export_batches ADD COLUMN cargo_currency TEXT NOT NULL DEFAULT 'KRW'")
    shop_cols = {r[1] for r in connection.execute("PRAGMA table_info(shop_stock)")}
    if shop_cols:
        # Cargo and exchange rate recorded when goods are moved from the warehouse into the shop.
        if "cargo_krw" not in shop_cols:
            connection.execute("ALTER TABLE shop_stock ADD COLUMN cargo_krw INTEGER NOT NULL DEFAULT 0")
        if "cargo_usd_cents" not in shop_cols:
            connection.execute("ALTER TABLE shop_stock ADD COLUMN cargo_usd_cents INTEGER NOT NULL DEFAULT 0")
        if "fx_rate" not in shop_cols:
            connection.execute("ALTER TABLE shop_stock ADD COLUMN fx_rate TEXT NOT NULL DEFAULT ''")
        if "weight_g" not in shop_cols:
            connection.execute("ALTER TABLE shop_stock ADD COLUMN weight_g INTEGER NOT NULL DEFAULT 0")


def now():
    return datetime.now(TZ).isoformat(timespec="seconds")


def today():
    return now()[:10]


def day(x):
    return date.fromisoformat(str(x)[:10]).isoformat()


def purchase_date(value):
    v = str(value or "").strip().replace("/", "-")
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
            return date.fromisoformat(v).isoformat()
        m = re.fullmatch(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(?:Z|[+-]\d{2}:\d{2})?", v)
        if not m:
            raise ValueError()
        dt = datetime.fromisoformat(v.replace("Z", "+00:00"))
        dt = dt.astimezone(TZ) if dt.tzinfo else dt.replace(tzinfo=TZ)
        return dt.isoformat(timespec="seconds" if m.group(1) else "minutes")
    except (ValueError, TypeError):
        raise ValueError("Xarid sanasi yoki vaqti noto‘g‘ri.") from None


def purchase_display(value):
    v = purchase_date(value)
    return v if len(v) == 10 else v[:-6].replace("T", " ")


def val(x, label="Ma’lumot"):
    return textval(x, label, 500)


def money(x):
    try:
        d = Decimal(str(x).replace(",", "").replace("$", "").strip()) * 100
    except InvalidOperation:
        raise ValueError("USD narx xato.") from None
    if not d.is_finite() or d <= 0 or d != d.to_integral_value() or d > 10**12:
        raise ValueError("USD narx xato.")
    return int(d)


def usd(x):
    return f"${Decimal(x) / 100:,.2f}"


def won(x):
    return f"₩{x:,}"


def conn():
    ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    c = sqlite3.connect(DB, timeout=20)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA busy_timeout=20000")
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("PRAGMA foreign_keys=ON")
    return c


@contextmanager
def tx():
    c = conn()
    try:
        c.execute("BEGIN IMMEDIATE")
        yield c
        c.commit()
    except BaseException:
        c.rollback()
        raise
    finally:
        c.close()


def init():
    c = conn()
    try:
        c.executescript(SCHEMA)
        # Preserve profile IDs and foreign keys while extending the legacy unique key.
        if "phone" not in {r[1] for r in c.execute("PRAGMA table_info(profiles)")}:
            c.execute("PRAGMA foreign_keys=OFF")
            c.execute("BEGIN IMMEDIATE")
            if "phone" not in {r[1] for r in c.execute("PRAGMA table_info(profiles)")}:
                c.execute(
                    "CREATE TABLE profiles_new(id INTEGER PRIMARY KEY,store TEXT NOT NULL,account TEXT NOT NULL DEFAULT '',recipient TEXT NOT NULL,address TEXT NOT NULL,phone TEXT NOT NULL DEFAULT '',postcode TEXT NOT NULL DEFAULT '',UNIQUE(store,account,recipient,address,phone,postcode))"
                )
                c.execute(
                    "INSERT INTO profiles_new(id,store,account,recipient,address) SELECT id,store,account,recipient,address FROM profiles"
                )
                c.execute("DROP TABLE profiles")
                c.execute("ALTER TABLE profiles_new RENAME TO profiles")
                if c.execute("PRAGMA foreign_key_check").fetchone():
                    raise RuntimeError("Profil migratsiyasi: foreign key xato.")
            c.commit()
            c.execute("PRAGMA foreign_keys=ON")
        c.execute("BEGIN IMMEDIATE")
        for col in ("gpu", "os", "color", "device_type"):
            if col not in {r[1] for r in c.execute("PRAGMA table_info(lots)")}:
                c.execute(f"ALTER TABLE lots ADD COLUMN {col} TEXT NOT NULL DEFAULT ''")
        c.executemany("INSERT OR IGNORE INTO companies(name) VALUES(?)", [(x,) for x in COMPANIES])
        c.commit()
        ensure_schema(c)
        c.commit()
    finally:
        c.close()


def rows(c, q, args=()):
    return c.execute(q, args).fetchall()


def one(c, q, args=()):
    r = c.execute(q, args).fetchone()
    if r is None:
        raise ValueError("Ma’lumot topilmadi.")
    return r


def insert(c, q, args):
    return c.execute(q, args).lastrowid


def company(c, x):
    return one(c, "SELECT id FROM companies WHERE name=? COLLATE NOCASE OR CAST(id AS TEXT)=?", (str(x), str(x)))[0]


def add_company(c, x):
    return insert(c, "INSERT INTO companies(name) VALUES(?)", (val(x),))


def group(c, co, b, k, l, o):
    co = company(c, co)
    b = bank(b)
    k = str(k).lower()
    l = num(l, True)
    o = num(o, True)
    if k not in ("credit", "debit") or (k == "credit" and (l <= 0 or o > l)) or (k == "debit" and l != 0):
        raise ValueError("Bank turi, limit yoki boshlang‘ich balans xato.")
    return insert(c, "INSERT INTO banks(company,bank,kind,limit_krw,opening) VALUES(?,?,?,?,?)", (co, b, k, l, o))


def add_card(c, g, h, p, s):
    p, s = str(p), str(s)
    if not re.fullmatch(r"\d{8}", p) or not re.fullmatch(r"\d{4}", s):
        raise ValueError("Faqat 8+4 ni yozing.")
    b = one(c, "SELECT * FROM banks WHERE id=?", (num(g),))
    if c.execute(
        "SELECT 1 FROM cards k JOIN banks b ON b.id=k.bank_id WHERE b.bank=? AND k.prefix=? AND k.suffix=?",
        (b["bank"], p, s),
    ).fetchone():
        raise ValueError("Karta takrorlangan.")
    return insert(c, "INSERT INTO cards(bank_id,holder,prefix,suffix) VALUES(?,?,?,?)", (g, val(h), p, s))


def status(c, g):
    return one(
        c,
        "SELECT b.*,opening+COALESCE((SELECT SUM(delta) FROM bank_events WHERE bank_id=b.id),0) balance FROM banks b WHERE id=?",
        (g,),
    )


def event(c, g, kind, amount, dt, card=None, order=None, note=""):
    a = num(amount)
    b = status(c, g)
    dt = purchase_date(dt) if kind == "purchase" else day(dt)
    if card is not None and one(c, "SELECT bank_id FROM cards WHERE id=?", (card,))[0] != g:
        raise ValueError("Karta bankka mos emas.")
    if kind not in ("purchase", "refund", "payment", "deposit", "expense"):
        raise ValueError("Operatsiya xato.")
    if kind == "payment" and b["kind"] != "credit" or kind == "deposit" and b["kind"] != "debit":
        raise ValueError("Bank turi mos emas.")
    d = a if kind in ("purchase", "expense") else -a
    if b["kind"] == "debit":
        d = -d
    # Bank statements may legitimately exceed limit or create credit balance; no silent clamping.
    return insert(
        c,
        "INSERT INTO bank_events(bank_id,card,kind,amount,delta,dt,order_id,note) VALUES(?,?,?,?,?,?,?,?)",
        (g, card, kind, a, d, dt, order, note),
    )


def bank(x):
    key = re.sub(r"[\s()._-]+", "", str(x or "")).casefold()
    if key in ("외환카드", "외환", "keb", "kebcard", "kebhana", "kebhanacard"):
        return "hana"
    return legacy_bank(x)


# Korean (Hangul) laptop/product brands and series -> English names, longest first.
KOREAN_BRANDS = {
    "에이수스": "ASUS",
    "아수스": "ASUS",
    "레노버": "Lenovo",
    "에이서": "Acer",
    "갤럭시북": "Galaxy Book",
    "갤럭시 북": "Galaxy Book",
    "삼성": "Samsung",
    "엘지": "LG",
    "그램": "Gram",
    "애플": "Apple",
    "맥북": "MacBook",
    "에이치피": "HP",
    "델": "Dell",
    "엠에스아이": "MSI",
    "씽크패드": "ThinkPad",
    "싱크패드": "ThinkPad",
    "아이디어패드": "IdeaPad",
    "리전": "Legion",
    "리젼": "Legion",
    "빅터스": "Victus",
    "빅투스": "Victus",
    "오멘": "OMEN",
    "젠북": "ZenBook",
    "젠 북": "ZenBook",
    "비보북": "VivoBook",
    "비보 북": "VivoBook",
    "터프": "TUF",
    "로그": "ROG",
    "프레데터": "Predator",
    "니트로": "Nitro",
    "스위프트": "Swift",
    "래티튜드": "Latitude",
    "레티튜드": "Latitude",
    "인스피론": "Inspiron",
    "프레스티지": "Prestige",
    "카타나": "Katana",
    "씬": "Thin",
    "울트라북": "Ultrabook",
    "노트북": "Laptop",
    "갤럭시": "Galaxy",
    "서피스": "Surface",
    "마이크로소프트": "Microsoft",
    "레이저": "Razer",
    "화웨이": "Huawei",
    "샤오미": "Xiaomi",
    "lg그램": "LG Gram",
    "슬림": "Slim",
    "프로": "Pro",
    "에어로": "Aero",
    "플러스": "Plus",
    "울트라": "Ultra",
    "에어": "Air",
    "게이밍": "Gaming",
    "엣지": "Edge",
    "요가": "Yoga",
    "모던": "Modern",
    "사이보그": "Cyborg",
    "소드": "Sword",
    "크로스헤어": "Crosshair",
    "아스파이어": "Aspire",
    "익스텐사": "Extensa",
    "트래블메이트": "TravelMate",
    "엘리트북": "EliteBook",
    "프로북": "ProBook",
    "파빌리온": "Pavilion",
    "엔비": "ENVY",
    "스펙터": "Spectre",
    "엑스퍼트북": "ExpertBook",
}
_KOREAN_BRAND_ORDER = sorted(KOREAN_BRANDS, key=len, reverse=True)


def korean_brands_to_english(value):
    """Replace known Hangul brand/series names with English. Unknown Hangul is left as is."""
    v = str(value or "")
    if not re.search(r"[가-힣]", v):
        return v
    for korean in _KOREAN_BRAND_ORDER:
        if korean in v:
            v = v.replace(korean, " " + KOREAN_BRANDS[korean] + " ")
    # 기가바이트 is the Gigabyte brand in a model name unless it follows a capacity number (16기가바이트 = 16GB).
    v = re.sub(r"(?<![\d\s])기가바이트|(?<!\d)\s기가바이트|^기가바이트", " Gigabyte", v)
    return " ".join(v.split())


def english_product(field, value):
    # Only explicit vocabulary; do not manufacture model codes or unseen specifications.
    v = " ".join(str(value or "").split())
    v = korean_brands_to_english(v)
    mapping = {
        "다이슨": "Dyson",
        "뉴로비": "Nurobi",
        "스팟앤스크럽": "Spot+Scrub",
        "로봇 청소기": "Robot Cleaner",
        "로봇청소기": "Robot Cleaner",
        "프리도스": "FreeDOS",
        "지포스": "GeForce",
        "인텔": "Intel",
        "코어": "Core",
        "라이젠": "Ryzen",
        "미카실버": "Mica Silver",
        "미카 실버": "Mica Silver",
        "기가바이트": "GB",
        "기가": "GB",
    }
    if re.fullmatch(r"다이슨\s+r3\s+뉴로비\s+스팟앤스크럽\s+UV\s+로봇\s*청소기", v, re.I):
        return "Dyson R3 Nurobi Spot+Scrub UV Robot Cleaner"
    for a, b in mapping.items():
        v = v.replace(a, b)
    v = re.sub(
        r"(\d{1,2})세대",
        lambda m: (
            m[1]
            + ("th" if 10 <= int(m[1]) % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(int(m[1]) % 10, "th"))
            + " Gen"
        ),
        v,
    )
    v = re.sub(r"(?i)(\d)\s+(GB|TB|Hz)\b", r"\1\2", v)
    return v


def store(x):
    key = re.sub(r"[\s()._-]+", "", str(x or "")).casefold()
    aliases = {
        "쿠팡": "Coupang",
        "쿠팡주": "Coupang",
        "주쿠팡": "Coupang",
        "coupang": "Coupang",
        "coupanginc": "Coupang",
        "g마켓": "Gmarket",
        "지마켓": "Gmarket",
        "gmarket": "Gmarket",
        "옥션": "Auction",
        "auction": "Auction",
        "11번가": "11st",
        "11st": "11st",
        "다이슨": "Dyson",
        "dyson": "Dyson",
        "다이슨코리아": "Dyson",
        "다이슨코리아유": "Dyson",
        "유다이슨코리아": "Dyson",
        "dysonkorea": "Dyson",
        "dysonkorealtd": "Dyson",
    }
    return aliases[key] if key in aliases else legacy_store(x)


def _tidy_card_text(value):
    return re.sub(r"[\s\-–—()]", "", str(value or "")).translate(
        str.maketrans({"＊": "*", "•": "*", "●": "*", "×": "*", "X": "*", "x": "*", "·": "*"})
    )


def _visible_digits_conflict(left, right):
    return any(
        left_digit.isdigit() and right_digit.isdigit() and left_digit != right_digit
        for left_digit, right_digit in zip(left, right)
    )


def _keep_visible_digit(primary, secondary):
    return "".join(
        primary_digit if primary_digit.isdigit() else secondary_digit
        for primary_digit, secondary_digit in zip(primary, secondary)
    )


def _count_visible_digits(pattern, stored):
    pairs = [
        (pattern_digit, stored_digit)
        for pattern_digit, stored_digit in zip(pattern, stored)
        if pattern_digit.isdigit() and stored_digit.isdigit()
    ]
    matches = sum(pattern_digit == stored_digit for pattern_digit, stored_digit in pairs)
    mismatches = sum(pattern_digit != stored_digit for pattern_digit, stored_digit in pairs)
    return matches, mismatches


def _mask_fragments(fields):
    """Assemble a leading mask and tail candidates. Conflicts are not auto-saved."""
    full = []
    for key in ("card_number", "prefix", "suffix", "last4_pattern"):
        value = fields[key]
        if re.fullmatch(r"[0-9*]{16}", value) and "*" in value:
            full.append(value)
    conflict = any(_visible_digits_conflict(full[0], value) for value in full[1:]) if full else False
    lead = ""
    tails = ["****"]
    heads = []
    full_tails = []
    if full:
        # A full 16-character mask is the strongest evidence, but the other fields
        # must still agree with it; a conflicting suffix/prefix is not auto-saved.
        lead = full[0][:8]
        full_tails = [full[0][-4:]]
    for key in ("card_number", "prefix"):
        value = fields[key]
        if not value or value in full:
            continue
        if re.fullmatch(r"[0-9*]{4,8}", value) and value[0].isdigit():
            heads.append(value.ljust(8, "*"))
        elif re.fullmatch(r"\d{4,8}\*+", value):
            heads.append(value.rstrip("*").ljust(8, "*"))
        else:
            conflict = True
    if heads:
        lead = heads[0]
        for head in heads[1:]:
            if _visible_digits_conflict(lead, head):
                conflict = True
            lead = _keep_visible_digit(lead, head)
    explicit = list(full_tails)
    bare = []
    for key in ("last4_pattern", "suffix"):
        value = fields[key]
        if not value or value in full:
            continue
        if re.fullmatch(r"\d{3}", value):
            bare.append(value)
        elif re.fullmatch(r"[0-9*]{4}", value):
            explicit.append(value)
        elif re.fullmatch(r"\*+[0-9*]{4}", value):
            explicit.append(value[-4:])
        else:
            conflict = True
    if explicit:
        tail = explicit[0]
        for extra in explicit[1:]:
            if _visible_digits_conflict(tail, extra):
                conflict = True
            tail = _keep_visible_digit(tail, extra)
        # A bare 3-digit fragment has no position; do not right-align it
        # over an explicit mask such as 206*. Accept redundant 206.
        for value in bare:
            positioned = (value + "*", "*" + value)
            if not any(all(mask == "*" or mask == digit for mask, digit in zip(tail, option)) for option in positioned):
                conflict = True
        tails = [tail]
    elif bare:
        if len(set(bare)) > 1:
            conflict = True
        tails = [bare[0] + "*", "*" + bare[0]]
    return lead, tails, conflict


def _card_evidence_is_strong(prefix_matches, tail_matches):
    return (
        (prefix_matches >= 6 and tail_matches >= 3)
        or (prefix_matches >= 4 and tail_matches == 4)
        or prefix_matches == 8
        or (prefix_matches == 0 and tail_matches == 4)
    )


def card_candidates(connection, receipt):
    # Compare only digits that are visible in both the receipt and the stored mask.
    # Never infer unknown digits. The same bank is a mandatory filter.
    bank_name = bank(receipt.get("bank"))
    fields = {key: _tidy_card_text(receipt.get(key)) for key in ("card_number", "prefix", "suffix", "last4_pattern")}
    if any(re.fullmatch(r"\d{13,19}", value) for value in fields.values()):
        raise ValueError("To‘liq karta raqamini yubormang.")
    lead, tails, conflict = _mask_fragments(fields)
    lead = lead.ljust(8, "*")
    if not any(character.isdigit() for character in lead + "".join(tails)):
        raise ValueError("Karta raqami yetishmaydi.")
    same_bank = rows(
        connection,
        "SELECT k.*,b.bank,b.company,b.kind,co.name company_name FROM cards k JOIN banks b ON b.id=k.bank_id JOIN companies co ON co.id=b.company WHERE b.bank=? ORDER BY k.id",
        (bank_name,),
    )
    ranked = []
    for card in same_bank:
        prefix_matches, prefix_errors = _count_visible_digits(lead, card["prefix"])
        tail_matches, tail_errors = max(
            (_count_visible_digits(tail, card["suffix"]) for tail in tails),
            key=lambda score: (-score[1], score[0]),
        )
        ranked.append((card, prefix_matches, prefix_errors, tail_matches, tail_errors))
    ranked.sort(key=lambda item: (item[2] + item[4], -(item[1] + item[3]), -item[1], item[0]["id"]))
    exact = [item for item in ranked if item[2] + item[4] == 0]
    if exact and not conflict:
        _card, prefix_matches, _prefix_errors, tail_matches, _tail_errors = exact[0]
        coupang_prefix_only = tail_matches == 0 and bool(receipt.get("store")) and store(receipt["store"]) == "Coupang"
        if len(exact) == 1 and not coupang_prefix_only and _card_evidence_is_strong(prefix_matches, tail_matches):
            return [exact[0][0]], True
        return [item[0] for item in exact], False
    # OCR disagreement or incomplete evidence: show closest same-bank cards,
    # but require administrator confirmation before changing financial balances.
    near = [item for item in ranked if item[1] + item[3] >= 4 and item[2] + item[4] <= 2]
    return [item[0] for item in (near or ranked)[:15]], False


def card_match(c, d):
    rr, strong = card_candidates(c, d)
    if len(rr) == 1 and strong:
        return rr[0]["id"], "Karta: ko‘rinadigan raqamlar bo‘yicha mos."
    if not rr:
        raise ValueError("Mos karta topilmadi. Bank va karta niqobini tekshiring.")
    options = "; ".join(
        f"ID {r['id']}: {r['company_name']} / {r['bank']} / {r['prefix']}****{r['suffix']}" for r in rr[:15]
    )
    raise ValueError("Karta tasdiqlanishi kerak: " + options + ". Administrator: /fix card_id | ID")


def match_card(c, d):
    return card_match(c, d)[0]


def mask_key(x):
    return re.sub(r"\*+", "*", re.sub(r"\s+", "", str(x).casefold().replace("＊", "*")))


def visible_match(a, b):
    a, b = mask_key(a), mask_key(b)
    if a == b:
        return True
    # A partial string may match a full one, but never equate different partial strings.
    if ("*" in a) == ("*" in b):
        return False
    if "*" in b:
        a, b = b, a
    return bool(re.fullmatch(re.escape(a).replace(r"\*", ".*"), b))


def phone_mask(x):
    if x is None or str(x).strip() == "":
        return ""
    t = re.sub(r"[\s()-]", "", str(x)).replace("＊", "*")
    m = re.fullmatch(r"(010)(?:\*{1,8}|\d{4})?(\d{4})", t)
    if not m:
        raise ValueError("Telefon: 010****4434 kabi ko‘rinadigan raqamlarni yozing.")
    return m[1] + "****" + m[2]


def postal(x, address):
    m = re.search(r"^\s*\((\d{5})\)", address)
    v = str(x or "").strip()
    if v and not re.fullmatch(r"\d{5}", v):
        raise ValueError("Pochta indeksi 5 raqam bo‘lsin.")
    if m and v and m[1] != v:
        raise ValueError("Pochta indeksi manzilga mos emas.")
    return v or (m[1] if m else "")


def profile(c, st, account, recipient, address, phone=None, postcode=None):
    r = val(recipient, "ID egasi")
    a = val(address, "Manzil")
    ac = ""  # legacy account argument intentionally ignored
    if not any(ch.isalnum() for ch in r) or not any(ch.isalnum() for ch in a):
        raise ValueError("ID egasi yoki manzil ko‘rinmaydi.")
    ph = phone_mask(phone)
    pc = postal(postcode, a)
    # The visible recipient is the internal ID-owner label. Legacy login is not a matching key.
    rr = rows(c, "SELECT * FROM profiles WHERE store=?", (st,))

    def addr(x):
        return re.sub(r"^\s*\(\d{5}\)\s*", "", x)

    exact = [
        x
        for x in rr
        if mask_key(x["recipient"]) == mask_key(r)
        and mask_key(addr(x["address"])) == mask_key(addr(a))
        and x["phone"] == ph
        and (x["postcode"] or postal(None, x["address"])) == pc
    ]
    if len(exact) == 1:
        return exact[0]["id"]
    if len(exact) > 1:
        raise ValueError("Bir nechta profil mos. ID egasini aniqlashtiring.")
    # Match a masked observation to a known profile only when phone AND postal code agree.
    if ph and pc:
        matches = [
            x
            for x in rr
            if x["phone"] == ph
            and (x["postcode"] or postal(None, x["address"])) == pc
            and visible_match(r, x["recipient"])
            and visible_match(addr(a), addr(x["address"]))
        ]
        if len(matches) == 1:
            return matches[0]["id"]
        if len(matches) > 1:
            raise ValueError("Bir nechta profil mos. ID egasini aniqlashtiring.")
    # Masked recipient/address are legitimate observations, not missing values.
    # Without a visible phone, do not silently merge multiple masked people.
    if ("*" in mask_key(r) or "*" in mask_key(a)) and not ph:
        raise ValueError("Niqoblangan profil uchun telefonning ko‘rinadigan raqamlari kerak.")
    c.execute(
        "INSERT OR IGNORE INTO profiles(store,account,recipient,address,phone,postcode) VALUES(?,?,?,?,?,?)",
        (st, ac, r, a, ph, pc),
    )
    return one(
        c,
        "SELECT id FROM profiles WHERE store=? AND account=? AND recipient=? AND address=? AND phone=? AND postcode=?",
        (st, ac, r, a, ph, pc),
    )[0]


_RECEIPT_KINDS = {"sale": "sotuv", "expenses": "xarajat", "pay": "bank to‘lovi", "deposit": "bankka pul tashlash"}


def _saved_order_lines(row):
    lines = [f"Do‘kon: {row['store']}", f"Buyurtma raqami: {row['number']}"]
    if row["models"]:
        lines.append(f"Mahsulot: {row['models']}")
    if row["company_name"]:
        lines.append(f"Kompaniya: {row['company_name']}")
    if row["charge"] is not None:
        lines.append(f"Summa: {won(row['charge'])}")
    if row["dt"]:
        lines.append(f"Sana: {str(row['dt'])[:10]}")
    return lines


def duplicate_receipt_message(c, hashes):
    """Uzbek explanation for a receipt photo that was already saved, with the existing record details."""
    lines = ["Bu chek rasmi avval yuborilgan va saqlangan. Bir xil chek ikkinchi marta saqlanmaydi."]
    refs = []
    for h in hashes or []:
        row = c.execute("SELECT ref FROM image_hashes WHERE hash=?", (h,)).fetchone()
        if row and row["ref"] not in refs:
            refs.append(row["ref"])
    for ref in refs:
        kind, _, ident = str(ref).partition(":")
        if kind == "order" and ident.isdigit():
            row = c.execute(
                """SELECT o.store,o.number,o.dt,o.charge,co.name company_name,
                          (SELECT GROUP_CONCAT(l.model, ', ') FROM lots l WHERE l.order_id=o.id) models
                   FROM orders o
                   JOIN cards k ON k.id=o.card
                   JOIN banks b ON b.id=k.bank_id
                   JOIN companies co ON co.id=b.company
                   WHERE o.id=?""",
                (int(ident),),
            ).fetchone()
            if row:
                lines.append("Avval saqlangan buyurtma:")
                lines.extend(_saved_order_lines(row))
                continue
        if kind in _RECEIPT_KINDS:
            lines.append(f"Bu rasm avval {_RECEIPT_KINDS[kind]} sifatida saqlangan.")
    lines.append("Agar bu boshqa, yangi buyurtma bo‘lsa, uning o‘z chek rasmini yuboring.")
    return "\n".join(lines)


def duplicate_order_message(c, store_name, number):
    """Uzbek explanation of an existing store+order pair. Never includes SQLite internals."""
    store_name = str(store_name or "").strip() or "Noma’lum"
    number = str(number or "").strip() or "Noma’lum"
    row = c.execute(
        """SELECT o.store,o.number,o.dt,o.charge,co.name company_name,
                  (SELECT GROUP_CONCAT(l.model, ', ') FROM lots l WHERE l.order_id=o.id) models
           FROM orders o
           JOIN cards k ON k.id=o.card
           JOIN banks b ON b.id=k.bank_id
           JOIN companies co ON co.id=b.company
           WHERE o.store=? AND o.number=?""",
        (store_name, number),
    ).fetchone()
    lines = [
        "Bu buyurtma allaqachon saqlangan. Bir xil do‘kon va buyurtma raqami qayta yozilmaydi.",
        f"Do‘kon: {store_name}",
        f"Buyurtma raqami: {number}",
    ]
    if row:
        if row["models"]:
            lines.append(f"Mahsulot: {row['models']}")
        if row["company_name"]:
            lines.append(f"Kompaniya: {row['company_name']}")
        if row["charge"] is not None:
            lines.append(f"Summa: {won(row['charge'])}")
        if row["dt"]:
            lines.append(f"Sana: {str(row['dt'])[:10]}")
    return "\n".join(lines)


def dyson_order_number(value):
    v = value.strip()
    m = re.fullmatch(r"#?(?:KCP)?([0-9]{12})", v, re.IGNORECASE)
    return m[1] if m else v


def purchase(c, d, hashes=()):
    st = store(d.get("store"))
    oid = val(d.get("order_id"), "Buyurtma raqami")
    ids = d.get("order_ids") or [oid]
    if not isinstance(ids, list):
        raise ValueError("Buyurtma raqamlari ro‘yxati noto‘g‘ri.")
    if st == "Dyson":
        # KCP payment references can wrap the exact 12-digit Dyson order number.
        # Never merge different numeric IDs or discard a conflicting number.
        oid = dyson_order_number(oid)
        ids = [dyson_order_number(str(x)) for x in ids]
    if set(map(str, ids)) != {oid}:
        raise ValueError("Bir nechta buyurtma raqami topildi.")
    if st == "Dyson" and re.fullmatch(r"[0-9]{12}", oid):
        aliases = (oid, "KCP" + oid, "#" + oid, "#KCP" + oid)
        if c.execute(
            "SELECT 1 FROM orders WHERE store=? AND UPPER(TRIM(number)) IN (?,?,?,?)", (st, *aliases)
        ).fetchone():
            raise ValueError("Takroriy Dyson buyurtmasi.")
    if c.execute("SELECT 1 FROM orders WHERE store=? AND number=?", (st, oid)).fetchone():
        raise ValueError(duplicate_order_message(c, st, oid))
    dt = purchase_date(d.get("date"))
    charge = num(d.get("card_amount"), True)
    card, note = card_match(c, d) if not d.get("card_id") else (num(d["card_id"]), "")
    k = one(c, "SELECT * FROM cards WHERE id=?", (card,))
    pr = profile(c, st, d.get("account"), d.get("recipient"), d.get("address"), d.get("phone"), d.get("postcode"))
    items = d.get("items")
    historical = d.get("historical") is True
    if not isinstance(items, list) or not items or len(items) > 100:
        raise ValueError("Mahsulotlar yetishmaydi.")
    parsed = []
    for it in items:
        q = num(it.get("qty"))
        cost = num(it.get("line_charge"), True) if it.get("line_charge") is not None else None
        if len(items) == 1 and cost is None:
            cost = charge
        if cost is None:
            raise ValueError("Aralash buyurtmada har modelning haqiqiy xarid summasi kerak.")
        model = english_product("model", val(it.get("model"), "Model"))
        specs = [english_product(z, it.get(z)) for z in ("cpu", "ram", "ssd", "display", "gpu", "os", "color")]
        if any(re.search(r"[가-힣]", x) for x in [model, *specs]):
            raise ValueError(
                "Chekdagi model nomi yoki parametrlari koreyscha yozilgan va ularni inglizchaga o‘girib bo‘lmadi, "
                "shuning uchun buyurtma saqlanmadi. Chekni aniqroq rasm bilan qayta yuboring yoki administratorga model nomini "
                "inglizcha kiritishni ayting (masalan, Lenovo IdeaPad Slim 3)."
            )
        dtype = infer_device_type(model, " ".join(specs), it.get("device_type"))
        parsed.append((model, *specs, dtype, q, cost))
    if sum(x[-1] for x in parsed) != charge:
        raise ValueError("Mahsulot summalari karta to‘loviga teng emas.")
    grouped = {}
    for item in parsed:
        # Same model + specs (case/spacing-insensitive) and same unit price -> one lot.
        model_specs = tuple(" ".join(str(x).split()).casefold() for x in item[:-3])
        key = (model_specs, Fraction(item[-1], item[-2]))
        if key not in grouped:
            grouped[key] = item
        else:
            previous = grouped[key]
            merged_type = previous[-3] if previous[-3] and previous[-3] != "other" else item[-3]
            grouped[key] = (*previous[:-3], merged_type, previous[-2] + item[-2], previous[-1] + item[-1])
    parsed = list(grouped.values())
    for h in hashes:
        if c.execute("SELECT 1 FROM image_hashes WHERE hash=?", (h,)).fetchone():
            raise ValueError(duplicate_receipt_message(c, hashes))
    i = insert(
        c,
        "INSERT INTO orders(store,number,dt,card,profile,charge,historical) VALUES(?,?,?,?,?,?,?)",
        (st, oid, dt, card, pr, charge, int(historical)),
    )
    for x in parsed:
        ar = x[-2] if d.get("delivered") is True else 0
        c.execute(
            "INSERT INTO lots(order_id,model,cpu,ram,ssd,display,gpu,os,color,device_type,qty,cost,arrived) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (i, *x, ar),
        )
    if charge and not historical:
        event(c, k["bank_id"], "purchase", charge, dt, card, i, note=note)
    for h in hashes:
        c.execute("INSERT INTO image_hashes VALUES(?,?)", (h, f"order:{i}"))
    return i


def pick(c, l, q, actor="unknown", worker=None):
    l = num(l)
    q = num(q)
    r = one(c, "SELECT * FROM lots WHERE id=?", (l,))
    p = r["picked"] + q
    if p > r["qty"] - r["canceled"]:
        raise ValueError("Olib ketish soni ortiqcha.")
    c.execute("UPDATE lots SET picked=?,arrived=MAX(arrived,?) WHERE id=?", (p, p, l))
    c.execute(
        "INSERT INTO pickup_events(lot,qty,actor,worker,dt) VALUES(?,?,?,?,?)",
        (l, q, str(actor), worker or "Noma’lum", now()),
    )
    return l


def cancel(c, l, q):
    l = num(l)
    q = num(q)
    r = one(c, "SELECT * FROM lots WHERE id=?", (l,))
    n = r["canceled"] + q
    if n > r["qty"] - r["picked"]:
        raise ValueError("Omborga olingan mahsulot uchun qaytarish alohida kerak.")
    c.execute("UPDATE lots SET canceled=?,arrived=MIN(arrived,qty-?) WHERE id=?", (n, n, l))
    return l


def refund(c, o, a, dt):
    o = num(o)
    a = num(a)
    r = one(c, "SELECT o.*,k.bank_id FROM orders o JOIN cards k ON k.id=o.card WHERE o.id=?", (o,))
    if r["historical"]:
        raise ValueError("Tarixiy buyurtma refundini alohida joriy operatsiya sifatida kiriting.")
    paid = one(c, "SELECT COALESCE(SUM(amount),0) FROM bank_events WHERE order_id=? AND kind='refund'", (o,))[0]
    if a + paid > r["charge"]:
        raise ValueError("Refund xariddan katta.")
    note = one(c, "SELECT COALESCE(MAX(note),'') FROM bank_events WHERE order_id=? AND kind='purchase'", (o,))[0]
    return event(c, r["bank_id"], "refund", a, dt, r["card"], o, note=note)


def inventory(c):
    shop = (
        "-COALESCE((SELECT SUM(t.qty) FROM shop_stock t WHERE t.lot=l.id),0)"
        if c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='shop_stock'").fetchone()
        else ""
    )
    return rows(
        c,
        "SELECT l.*,o.dt,o.number,o.store,b.company,l.picked-COALESCE((SELECT SUM(a.qty-a.returned) FROM allocations a WHERE a.lot=l.id),0)"
        + shop
        + " available FROM lots l JOIN orders o ON o.id=l.order_id JOIN cards k ON k.id=o.card JOIN banks b ON b.id=k.bank_id ORDER BY o.dt,l.id",
    )


def customer(c, name):
    name = val(name)
    c.execute("INSERT OR IGNORE INTO customers(name) VALUES(?)", (name,))
    return one(c, "SELECT id FROM customers WHERE name=? COLLATE NOCASE", (name,))[0]


def sale(c, name, model, q, price, dt, lot_ids=None):
    q = num(q)
    price = money(price)
    dt = day(dt)
    model = val(model)
    match = [
        r
        for r in inventory(c)
        if clean(r["model"]) == clean(model)
        and r["available"] > 0
        and r["dt"][:10] <= dt
        and (not lot_ids or r["id"] in lot_ids)
    ]
    if sum(r["available"] for r in match) < q:
        raise ValueError("Omborda yetarli aniq model yo‘q.")
    # Disambiguate identical model names with different specifications unless lots were chosen explicitly.
    if (
        len({tuple(clean(r[k]) for k in ("cpu", "ram", "ssd", "display", "gpu", "os", "color")) for r in match}) > 1
        and not lot_ids
    ):
        raise ValueError("Model parametrlari turlicha. Lot ID tanlang.")
    i = insert(
        c,
        "INSERT INTO sales(customer,model,qty,usd_cents,dt) VALUES(?,?,?,?,?)",
        (customer(c, name), model, q, price, dt),
    )
    left = q
    for r in match:
        n = min(left, r["available"])
        c.execute("INSERT INTO allocations(sale,lot,qty) VALUES(?,?,?)", (i, r["id"], n))
        left -= n
        if not left:
            break
    return i


def sale_return(c, s, q):
    s = num(s)
    q = num(q)
    rs = rows(c, "SELECT * FROM allocations WHERE sale=? ORDER BY id DESC", (s,))
    if sum(r["qty"] - r["returned"] for r in rs) < q:
        raise ValueError("Qaytarish soni sotuvdan katta.")
    for r in rs:
        n = min(q, r["qty"] - r["returned"])
        c.execute("UPDATE allocations SET returned=returned+? WHERE id=?", (n, r["id"]))
        q -= n
        if not q:
            break
    return s


def transfer(c, s, q, new, price, dt):
    r = one(c, "SELECT * FROM sales WHERE id=?", (num(s),))
    before = {a["lot"]: a["returned"] for a in rows(c, "SELECT * FROM allocations WHERE sale=?", (s,))}
    sale_return(c, s, q)
    # Transfer the precise returned lots rather than other FIFO stock.
    diffs = [
        (a["lot"], a["returned"] - before[a["lot"]])
        for a in rows(c, "SELECT * FROM allocations WHERE sale=?", (s,))
        if a["returned"] > before[a["lot"]]
    ]
    dt = day(dt)
    if dt < r["dt"]:
        raise ValueError("Sana eski sotuvdan oldin.")
    i = insert(
        c,
        "INSERT INTO sales(customer,model,qty,usd_cents,dt) VALUES(?,?,?,?,?)",
        (customer(c, new), r["model"], num(q), money(price), dt),
    )
    for l, n in diffs:
        c.execute("INSERT INTO allocations(sale,lot,qty) VALUES(?,?,?)", (i, l, n))
    return i


def customer_balance(c, k):
    return one(
        c,
        "SELECT COALESCE((SELECT SUM("
        + sale_amount_sql(c, "a.qty-a.returned")
        + ") FROM sales s JOIN allocations a ON a.sale=s.id WHERE s.customer=?),0)-COALESCE((SELECT SUM(amount) FROM customer_payments WHERE customer=?),0)",
        (k, k),
    )[0]


def customer_pay(c, name, a, dt):
    return insert(
        c, "INSERT INTO customer_payments(customer,amount,dt) VALUES(?,?,?)", (customer(c, name), money(a), day(dt))
    )


def expense(c, co, person, desc, a, source, dt):
    if source not in ("personal", "company"):
        raise ValueError("Manba personal yoki company.")
    return insert(
        c,
        "INSERT INTO expenses(company,person,description,amount,source,dt) VALUES(?,?,?,?,?,?)",
        (company(c, co), val(person), val(desc), num(a), source, day(dt)),
    )


def employee_balance(c, co, p):
    return one(
        c,
        "SELECT COALESCE((SELECT SUM(amount) FROM expenses WHERE company=? AND person=? AND source='personal'),0)-COALESCE((SELECT SUM(amount) FROM reimbursements WHERE company=? AND person=?),0)",
        (co, p, co, p),
    )[0]


def reimburse(c, co, p, a, dt):
    co = company(c, co)
    a = num(a)
    if a > employee_balance(c, co, p):
        raise ValueError("Qaytarish qarzdan katta.")
    return insert(c, "INSERT INTO reimbursements(company,person,amount,dt) VALUES(?,?,?,?)", (co, p, a, day(dt)))


def company_pay(c, co, a, dt):
    return insert(c, "INSERT INTO company_payments(company,amount,dt) VALUES(?,?,?)", (company(c, co), num(a), day(dt)))


def audit(c, actor, action, ref=None):
    return insert(c, "INSERT INTO audit(actor,action,dt,ref) VALUES(?,?,?,?)", (str(actor), action, now(), ref))


def backup():
    p = ROOT / "backups"
    p.mkdir(exist_ok=True, mode=0o700)
    f = p / (now().replace(":", "-") + ".db")
    a = conn()
    b = sqlite3.connect(f)
    try:
        a.backup(b)
    finally:
        b.close()
        a.close()
    os.chmod(f, 0o600)
    return f


def sale_amount_sql(c, active, alias="s"):
    """SQL for a sale line total in USD cents.

    Warehouse sales store one agreed total for the whole sale, split into exact line totals in
    sale_line_amounts, because an agreed total cannot always be divided into whole cents per unit.
    Other sales keep qty * unit price. A partial return scales the stored line total.
    """
    plain = f"{alias}.usd_cents*({active})"
    if not c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sale_line_amounts'").fetchone():
        return plain
    return (
        f"CASE WHEN EXISTS (SELECT 1 FROM sale_line_amounts sla WHERE sla.sale={alias}.id) THEN "
        f"(SELECT CASE WHEN ({active}) >= sla.qty THEN sla.line_usd_cents "
        f"ELSE CAST(ROUND(sla.line_usd_cents * ({active}) * 1.0 / sla.qty) AS INTEGER) END "
        f"FROM sale_line_amounts sla WHERE sla.sale={alias}.id) ELSE {plain} END"
    )


def line_amount(c, sale, active_qty, qty, unit_cents):
    """Python version of sale_amount_sql for one sale row."""
    if c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sale_line_amounts'").fetchone():
        row = c.execute("SELECT line_usd_cents, qty FROM sale_line_amounts WHERE sale=?", (sale,)).fetchone()
        if row:
            total, original = int(row[0]), int(row[1])
            if active_qty >= original or original <= 0:
                return total
            return int(round(total * active_qty / original))
    return int(active_qty) * int(unit_cents)
