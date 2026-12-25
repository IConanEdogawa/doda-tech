"""Suggest corrections for model names that nearly match a model already known in the database.

No OCR is involved: the comparison only uses names already stored in lots and in the price history.
Nothing is renamed here. The bot asks for permission before a suggested name is saved.
"""

import difflib
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

PRICE_FILES = ("legacy_prices.json", "bekzod_sheet2_prices.json")

# Similarity needed before two spellings are treated as the same model.
MIN_RATIO = 0.86


def clean(value):
    return " ".join(unicodedata.normalize("NFKC", str(value or "")).split())


def compact(value):
    return re.sub(r"[^\w]", "", clean(value).casefold())


def digits(value):
    """All digit groups. Different numbers usually mean a different model or version."""
    return tuple(re.findall(r"\d+", clean(value)))


def known_models(c):
    """Known spellings with how often each is used. Lots count more than old price rows."""
    counts = Counter()
    spellings = {}

    def add(name, weight):
        name = clean(name)
        if not name:
            return
        counts[name] += weight
        spellings.setdefault(compact(name), Counter())[name] += weight

    for (name,) in c.execute("SELECT model FROM lots"):
        add(name, 3)
    for filename in PRICE_FILES:
        path = Path(__file__).with_name(filename)
        try:
            rows = json.loads(path.read_text(encoding="utf-8"))
        except (FileNotFoundError, ValueError):
            continue
        for row in rows:
            if isinstance(row, dict):
                add(row.get("model"), 1)
    return counts, spellings


def suggest(name, known):
    """Return the known spelling this name was probably meant to be, or None."""
    counts, spellings = known
    name = clean(name)
    target = compact(name)
    if not target:
        return None
    same = spellings.get(target)
    if same:
        best = max(same, key=lambda n: (same[n], n == name))
        return best if best != name else None
    best_name, best_ratio = None, 0.0
    for candidate in counts:
        other = compact(candidate)
        if not other or digits(candidate) != digits(name):
            continue
        if abs(len(other) - len(target)) > 3:
            continue
        ratio = difflib.SequenceMatcher(None, target, other).ratio()
        if ratio > best_ratio or (ratio == best_ratio and best_name and counts[candidate] > counts[best_name]):
            best_name, best_ratio = candidate, ratio
    if best_name is None or best_ratio < MIN_RATIO:
        return None
    # Very short names match too easily; require a closer hit for them.
    if len(target) < 8 and best_ratio < 0.95:
        return None
    same = spellings.get(compact(best_name))
    return max(same, key=lambda n: same[n]) if same else best_name


def proposals(c, items):
    """List of {"index", "from", "to"} for purchase items whose model is a near miss."""
    if not isinstance(items, list):
        return []
    known = known_models(c)
    result = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        name = clean(item.get("model"))
        if not name:
            continue
        fixed = suggest(name, known)
        if fixed and fixed != name:
            result.append({"index": index, "from": name, "to": fixed})
    return result


def apply(items, chosen):
    for change in chosen:
        index = change["index"]
        if 0 <= index < len(items) and clean(items[index].get("model")) == change["from"]:
            items[index]["model"] = change["to"]
    return items


# ---------- Text-only AI sorting of model names ----------
#
# The local check above runs first and costs nothing. The AI (same OpenAI model that reads receipts)
# is asked with text only, never photos, and only when the local check cannot decide.
# Nothing is renamed without the «Ha» confirmation.

AI_META_KEY = "model_ai_groups_seen"
MAX_CANDIDATES = 12
MAX_CATALOG = 400


def _meta_get(c, key, default=""):
    try:
        row = c.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    except Exception:
        return default
    return row[0] if row else default


def _meta_set(c, key, value):
    c.execute(
        "INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, str(value))
    )


def ai_available():
    import os

    return bool(os.environ.get("OPENAI_API_KEY")) and os.environ.get("DODA_MODEL_AI", "1") != "0"


def ask_ai(prompt):
    """One text-only request. Returns parsed JSON dict or None when the AI is unavailable or fails."""
    if not ai_available():
        return None
    import os

    try:
        from openai import OpenAI

        with OpenAI(timeout=30, max_retries=0) as client:
            r = client.responses.create(
                model=os.environ.get("OPENAI_MODEL", "gpt-4.1-mini"),
                input=[{"role": "user", "content": [{"type": "input_text", "text": prompt}]}],
                text={"format": {"type": "json_object"}},
                max_output_tokens=1500,
                store=False,
            )
        data = json.loads(r.output_text)
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def _tokens(value):
    return {t for t in re.findall(r"[\w+]+", clean(value).casefold()) if t}


def _codes(value):
    return {
        t
        for t in re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)+|[a-z]+\d[a-z0-9]*|\d+[a-z][a-z0-9]*", clean(value).casefold())
        if len(t) >= 4
    }


def candidates(name, known, limit=MAX_CANDIDATES):
    """Known names that could be the same product: shared model code or shared words."""
    counts, _ = known
    name = clean(name)
    codes = _codes(name)
    words = _tokens(name)
    scored = []
    for candidate in counts:
        if candidate == name:
            continue
        shared_codes = codes & _codes(candidate)
        shared_words = {w for w in words & _tokens(candidate) if len(w) >= 2}
        if not shared_codes and len(shared_words) < 2:
            continue
        score = 3 * len(shared_codes) + len(shared_words)
        scored.append((score, counts[candidate], candidate))
    scored.sort(key=lambda x: (-x[0], -x[1], x[2]))
    return [c for _, _, c in scored[:limit]]


def _exact(name, known):
    counts, _ = known
    folded = clean(name).casefold()
    return any(clean(k).casefold() == folded for k in counts)


def ai_match(name, options, ask=None):
    """Ask the AI whether name is one of options. Returns the chosen option or None."""
    if not options:
        return None
    prompt = (
        "Quyida do‘kon bazasidagi mahsulot model nomlari bor. Yangi nom ulardan birining boshqacha yozilishi "
        "(qo‘shimcha so‘zlar, yil, protsessor nomi yoki kichik xato bilan) bo‘lishi mumkin. "
        "Faqat aniq bir xil mahsulot bo‘lsa, ro‘yxatdagi nomni aynan qaytar. Ishonching komil bo‘lmasa null qaytar. "
        'Javob JSON: {"match": "..." yoki null}.\n'
        + json.dumps({"new_name": name, "known_names": options}, ensure_ascii=False)
    )
    data = (ask or ask_ai)(prompt)
    if not data:
        return None
    match = data.get("match")
    if not isinstance(match, str):
        return None
    match = clean(match)
    return match if match in options and match != clean(name) else None


def review(c, items, ask=None):
    """Proposals for incoming purchase items plus groups of already stored names.

    Returns (proposals, groups, checked) where checked is the fingerprint to store after the user answers
    the group question, or None when no group pass ran.
    """
    known = known_models(c)
    counts, _ = known
    proposals = []
    if isinstance(items, list):
        for index, item in enumerate(items):
            if not isinstance(item, dict):
                continue
            name = clean(item.get("model"))
            if not name:
                continue
            fixed = suggest(name, known)
            if fixed and fixed != name:
                proposals.append({"index": index, "from": name, "to": fixed})
                continue
            if fixed is None and not _exact(name, known):
                options = candidates(name, known)
                match = ai_match(name, options, ask) if options else None
                if match:
                    proposals.append({"index": index, "from": name, "to": match})
    groups, checked = stored_groups(c, counts, ask)
    return proposals, groups, checked


def _fingerprint(names):
    import hashlib

    return hashlib.sha256("\n".join(sorted(names)).encode()).hexdigest()


def stored_names(c):
    return sorted({clean(r[0]) for r in c.execute("SELECT DISTINCT model FROM lots") if clean(r[0])})


def stored_groups(c, counts=None, ask=None):
    """One text request that groups already split names. Skipped when the stored set has not changed."""
    names = stored_names(c)
    if len(names) < 2 or len(names) > MAX_CATALOG:
        return [], None
    fingerprint = _fingerprint(names)
    if _meta_get(c, AI_META_KEY) == fingerprint:
        return [], None
    if not ai_available() and ask is None:
        return [], None
    prompt = (
        "Quyida bazadagi mahsulot model nomlari bor. Ba’zilari bitta mahsulotning turlicha yozilgan nomlari "
        "(qo‘shimcha so‘zlar, yil, protsessor nomi, kichik xatolar). Bir xil mahsulotni bildiradigan nomlarni guruhlang. "
        "Har guruh uchun eng to‘liq va to‘g‘ri nomni 'keep' qilib tanlang. Shubhali nomlarni guruhga qo‘shmang. "
        'Javob JSON: {"groups": [{"keep": "...", "others": ["..."]}]}.'
        "\n" + json.dumps({"names": names}, ensure_ascii=False)
    )
    data = (ask or ask_ai)(prompt)
    if data is None:
        return [], None
    known = set(names)
    groups = []
    used = set()
    raw = data.get("groups")
    for group in raw if isinstance(raw, list) else []:
        if not isinstance(group, dict):
            continue
        keep = clean(group.get("keep"))
        others = [clean(x) for x in group.get("others") or [] if isinstance(x, str)]
        others = [x for x in dict.fromkeys(others) if x in known and x != keep and x not in used]
        if keep not in known or not others or keep in used:
            continue
        used.add(keep)
        used.update(others)
        groups.append({"keep": keep, "others": others})
    return groups, fingerprint


def mark_groups_checked(c, fingerprint):
    """Remember the stored names as checked. Call after any confirmed rename, so the new set is not rechecked."""
    if fingerprint:
        _meta_set(c, AI_META_KEY, _fingerprint(stored_names(c)))


def rename_stored(c, groups):
    """Rename stored lots and sales after confirmation. Returns number of renamed lot rows."""
    changed = 0
    for group in groups or []:
        keep = clean(group.get("keep"))
        for old in group.get("others") or []:
            old = clean(old)
            if not keep or not old or old == keep:
                continue
            changed += c.execute("UPDATE lots SET model=? WHERE model=?", (keep, old)).rowcount
            c.execute("UPDATE sales SET model=? WHERE model=?", (keep, old))
    return changed


def question_text(proposals, groups, group_note=""):
    lines = []
    if proposals:
        lines.append(
            "Model nomi bazadagi nomga o‘xshaydi, lekin aynan bir xil emas. "
            "Bu nomni tuzatib bazaga kiritaylikmi? Hali hech narsa saqlanmadi."
        )
        lines.append("")
        lines.extend(f"• {x['from']}  →  {x['to']}" for x in proposals)
    if groups:
        if lines:
            lines.append("")
        lines.append("Bazada bitta mahsulot turli nomlar bilan yozilgan bo‘lishi mumkin:")
        lines.append("")
        for group in groups:
            lines.append("• " + ", ".join(group["others"]) + "  →  " + group["keep"])
        lines.append("")
        lines.append("«Ha» — bu nomlar bazada bitta nomga birlashtiriladi.")
    lines.append("")
    if proposals:
        lines.append("«Ha» — tuzatilgan nom bilan, «Yo‘q» — chekdagi asl nom bilan saqlanadi.")
    else:
        lines.append(
            "«Ha» — nomlar birlashtiriladi, «Yo‘q» — bazadagi nomlar o‘zgarmaydi. Chek ikkala holatda saqlanadi."
        )
    if group_note:
        lines.append(group_note)
    return "\n".join(lines)
