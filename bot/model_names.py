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
