"""Receipt photos posted in company Telegram groups.

Nothing happens in a group until an administrator links that group to a company.
Only photos and image documents are looked at; text is ignored. Recognition is skipped for
photos from people who are not allowed, for photos already saved, and for repeats.
"""

import hashlib
import logging
import sqlite3

import core
import model_names

SCHEMA = (
    "CREATE TABLE IF NOT EXISTS receipt_groups(chat_id INTEGER PRIMARY KEY, company INTEGER NOT NULL REFERENCES companies, title TEXT NOT NULL DEFAULT '', linked_by INTEGER, linked_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS receipt_senders(uid INTEGER PRIMARY KEY, name TEXT NOT NULL, added_at TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS group_receipts(id INTEGER PRIMARY KEY, chat_id INTEGER NOT NULL, message_id INTEGER, company INTEGER, sender_uid INTEGER, sender_name TEXT NOT NULL DEFAULT '', sender_username TEXT NOT NULL DEFAULT '', order_id INTEGER, status TEXT NOT NULL, dt TEXT NOT NULL)",
)

LINK = "/guruh_kompaniya"
UNLINK = "/guruh_uzish"
SENDER = "/yuboruvchi"
SENDERS = "/yuboruvchilar"

MODEL_YES = "✅ Ha, tuzatib saqlash"
MODEL_NO = "↩️ Yo‘q, asl nom bilan saqlash"


def init(c):
    core.ensure_schema(c)
    for statement in SCHEMA:
        c.execute(statement)


def sender_name(user):
    parts = [str(user.get(k) or "").strip() for k in ("first_name", "last_name")]
    return " ".join(p for p in parts if p)


def linked_company(c, chat_id):
    init(c)
    row = c.execute(
        "SELECT g.company, co.name FROM receipt_groups g JOIN companies co ON co.id=g.company WHERE g.chat_id=?",
        (chat_id,),
    ).fetchone()
    return (row[0], row[1]) if row else None


def sender_allowed(bot, c, uid):
    init(c)
    if uid == bot.admin or "purchase" in bot.rights(uid):
        return True
    if c.execute("SELECT 1 FROM receipt_senders WHERE uid=?", (uid,)).fetchone():
        return True
    # Until a sender list exists, only the administrator and staff with purchase rights are read.
    return False


def display_sender(c, user):
    uid = user.get("id")
    row = c.execute("SELECT name FROM receipt_senders WHERE uid=?", (uid,)).fetchone()
    if row:
        return row[0]
    staff = c.execute("SELECT name FROM staff WHERE uid=?", (uid,)).fetchone()
    return staff[0] if staff else sender_name(user)


def log(c, chat_id, message_id, company, user, order_id, status):
    c.execute(
        "INSERT INTO group_receipts(chat_id,message_id,company,sender_uid,sender_name,sender_username,order_id,status,dt)"
        " VALUES(?,?,?,?,?,?,?,?,?)",
        (
            chat_id,
            message_id,
            company,
            user.get("id"),
            sender_name(user),
            str(user.get("username") or ""),
            order_id,
            status,
            core.now(),
        ),
    )


def command(bot, m, chat_id, user, text):
    cmd, _, arg = text.partition(" ")
    cmd = cmd.split("@")[0].lower()
    arg = arg.strip()
    uid = user.get("id")
    if cmd not in (LINK, UNLINK, SENDER, SENDERS):
        return None
    if uid != bot.admin:
        return bot.send(chat_id, "Bu buyruq faqat administrator uchun.")
    with core.tx() as c:
        init(c)
        if cmd == LINK:
            if not arg:
                current = linked_company(c, chat_id)
                names = ", ".join(r[0] for r in c.execute("SELECT name FROM companies ORDER BY name"))
                return bot.send(
                    chat_id,
                    (f"Bu guruh kompaniyasi: {current[1]}.\n" if current else "Bu guruh hali kompaniyaga ulanmagan.\n")
                    + f"Ulash: {LINK} kompaniya nomi\nKompaniyalar: {names}",
                )
            row = c.execute("SELECT id,name FROM companies WHERE name=? COLLATE NOCASE", (arg,)).fetchone()
            if not row:
                return bot.send(chat_id, "Bunday kompaniya topilmadi. Nomini tekshiring.")
            c.execute(
                "INSERT INTO receipt_groups(chat_id,company,title,linked_by,linked_at) VALUES(?,?,?,?,?)"
                " ON CONFLICT(chat_id) DO UPDATE SET company=excluded.company, title=excluded.title,"
                " linked_by=excluded.linked_by, linked_at=excluded.linked_at",
                (chat_id, row[0], str(m.get("chat", {}).get("title") or ""), uid, core.now()),
            )
            return bot.send(
                chat_id, f"✅ Bu guruh {row[1]} kompaniyasiga ulandi. Chek rasmlari shu kompaniya uchun o‘qiladi."
            )
        if cmd == UNLINK:
            c.execute("DELETE FROM receipt_groups WHERE chat_id=?", (chat_id,))
            return bot.send(chat_id, "Guruh kompaniyadan uzildi. Bu guruhdagi rasmlar o‘qilmaydi.")
        if cmd == SENDERS:
            rows = c.execute("SELECT uid,name FROM receipt_senders ORDER BY name").fetchall()
            return bot.send(chat_id, "\n".join(f"{r[1]}" for r in rows) or "Yuboruvchilar ro‘yxati bo‘sh.")
        # /yuboruvchi <telegram id> | <name>   or   /yuboruvchi olib_tashlash | <telegram id>
        left, sep, right = arg.partition("|")
        if not sep:
            return bot.send(chat_id, f"Format: {SENDER} Telegram ID | ism")
        if left.strip().lower() in ("olib_tashlash", "ochirish"):
            c.execute("DELETE FROM receipt_senders WHERE uid=?", (core.num(right.strip()),))
            return bot.send(chat_id, "Yuboruvchi ro‘yxatdan olib tashlandi.")
        try:
            sender = int(left.strip())
        except ValueError:
            return bot.send(chat_id, f"Format: {SENDER} Telegram ID | ism")
        name = " ".join(right.split())
        if not name:
            return bot.send(chat_id, "Ismni yozing.")
        c.execute(
            "INSERT INTO receipt_senders(uid,name,added_at) VALUES(?,?,?)"
            " ON CONFLICT(uid) DO UPDATE SET name=excluded.name",
            (sender, name, core.now()),
        )
        return bot.send(chat_id, f"✅ Yuboruvchi saqlandi: {name}")


def pending(bot):
    if not hasattr(bot, "group_pending"):
        bot.group_pending = {}
    return bot.group_pending


def handle(bot, up):
    import bot_v09

    m = up.get("message", {})
    chat_id = m.get("chat", {}).get("id")
    user = m.get("from") or {}
    uid = user.get("id")
    update = up["update_id"]
    if not chat_id or not uid:
        return None
    text = str(m.get("text") or "").strip()
    if text.startswith("/"):
        return command(bot, m, chat_id, user, text)
    waiting = pending(bot).get(chat_id)
    if text in (MODEL_YES, MODEL_NO) and waiting:
        if uid not in (waiting["sender"], bot.admin):
            return None
        pending(bot).pop(chat_id, None)
        if text == MODEL_YES:
            model_names.apply(waiting["data"].get("items") or [], waiting.get("proposals") or [])
        waiting["decision"] = "yes" if text == MODEL_YES else "no"
        return save(bot, bot_v09, chat_id, waiting, update, text == MODEL_YES)
    if text:
        return None  # ordinary group messages are ignored without any recognition
    item = m["photo"][-1] if m.get("photo") else m.get("document")
    if not item:
        return None
    if m.get("document") and not str(item.get("mime_type", "")).startswith("image/"):
        return None
    with core.tx() as c:
        linked = linked_company(c, chat_id)
        if not linked:
            return None
        company_id, company_name = linked
        if not sender_allowed(bot, c, uid):
            log(c, chat_id, m.get("message_id"), company_id, user, None, "sender_not_allowed")
            return None
    from legacy import image_bytes

    try:
        blob = image_bytes(bot.api.download(item))
    except Exception:
        return bot.send(chat_id, "⚠️ Rasmni yuklab bo‘lmadi.")
    digest = hashlib.sha256(blob).hexdigest()
    with core.tx() as c:
        if c.execute("SELECT 1 FROM image_hashes WHERE hash=?", (digest,)).fetchone():
            log(c, chat_id, m.get("message_id"), company_id, user, None, "duplicate")
            return bot.send(chat_id, "ℹ️ Bu rasm avval saqlangan. Qayta o‘qilmadi.")
    try:
        data = bot_v09.analyze([(digest, blob)], "purchase")
    except Exception as error:
        logging.error("Group analyze error: %s", type(error).__name__)
        with core.tx() as c:
            log(c, chat_id, m.get("message_id"), company_id, user, None, "unreadable")
        return bot.send(chat_id, "⚠️ Rasmni chek sifatida o‘qib bo‘lmadi.")
    try:
        data, hashes, notes = bot_v09.prepare_purchase_images(data, [digest])
    except (ValueError, TypeError):
        with core.tx() as c:
            log(c, chat_id, m.get("message_id"), company_id, user, None, "not_receipt")
        return None
    if not data.get("items") or not (data.get("order_id") or data.get("order_ids")):
        with core.tx() as c:
            log(c, chat_id, m.get("message_id"), company_id, user, None, "not_receipt")
        return None
    job = {
        "data": data,
        "hashes": hashes,
        "notes": notes,
        "company": company_id,
        "company_name": company_name,
        "user": user,
        "sender": uid,
        "message_id": m.get("message_id"),
    }
    with core.tx() as c:
        found, groups, checked = model_names.review(c, data.get("items"))
    if found or groups:
        job["proposals"] = found
        job["groups"] = groups
        job["groups_checked"] = checked
        pending(bot)[chat_id] = job
        return bot.send(
            chat_id,
            model_names.question_text(found, groups, "Javobni chekni yuborgan odam yoki administrator beradi."),
            [[MODEL_YES, MODEL_NO]],
        )
    if checked:
        with core.tx() as c:
            job["groups_checked"] = checked
    return save(bot, bot_v09, chat_id, job, update, False)


def card_company(c, data):
    try:
        card, _ = core.card_match(c, data)
    except ValueError:
        return None
    row = c.execute("SELECT b.company FROM cards k JOIN banks b ON b.id=k.bank_id WHERE k.id=?", (card,)).fetchone()
    return row[0] if row else None


def save(bot, bot_v09, chat_id, job, update, corrected):
    data = job["data"]
    user = job["user"]
    try:
        with core.tx() as c:
            init(c)
            if c.execute("SELECT 1 FROM audit WHERE ref=?", (f"tg:{update}",)).fetchone():
                raise ValueError("Bu amal saqlangan.")
            other = card_company(c, data)
            if other is not None and other != job["company"]:
                name = c.execute("SELECT name FROM companies WHERE id=?", (other,)).fetchone()
                log(c, chat_id, job.get("message_id"), job["company"], user, None, "company_mismatch")
                return bot.send(
                    chat_id,
                    f"⚠️ Saqlanmadi: chekdagi karta {name[0] if name else 'boshqa'} kompaniyasiga tegishli, "
                    f"bu guruh esa {job['company_name']} kompaniyasiga ulangan.",
                )
            order = core.purchase(c, data, job["hashes"])
            if job.get("groups_checked"):
                if job.get("decision") == "yes" and job.get("groups"):
                    model_names.rename_stored(c, job["groups"])
                model_names.mark_groups_checked(c, job["groups_checked"])
            core.audit(c, user.get("id"), "purchase:" + str(order), f"tg:{update}")
            log(
                c,
                chat_id,
                job.get("message_id"),
                job["company"],
                user,
                order,
                "saved_corrected" if corrected else "saved",
            )
            who = display_sender(c, user)
    except (ValueError, TypeError, sqlite3.IntegrityError) as error:
        with core.tx() as c:
            log(c, chat_id, job.get("message_id"), job["company"], user, None, "not_saved")
        return bot.send(chat_id, "⚠️ Saqlanmadi: " + bot_v09.save_error_text({"data": data}, error))
    notes = job.get("notes") or []
    return bot.send(
        chat_id,
        f"✅ Saqlandi: {order}\n🏢 {job['company_name']}\n👤 Yubordi: {who}"
        + ("\n✏️ Model nomi tasdiq bilan tuzatildi." if corrected else "")
        + ("\n⚠️ " + "\n⚠️ ".join(notes) if notes else ""),
    )
