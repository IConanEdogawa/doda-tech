"""Load a sibling deployment's copy of this module without changing its name.

The mini-app directory is first on `sys.path`. The bot directory is later, via
PYTHONPATH, so both `import operations` and the bot's own import keep working.
`__file__` stays the re-export path, so files beside this module are unchanged.
"""

import sys
from pathlib import Path


def load(module_file):
    here = Path(module_file).resolve()
    for entry in sys.path:
        base = Path.cwd() if entry == "" else Path(entry)
        candidate = base / here.name
        try:
            resolved = candidate.resolve()
        except OSError:
            continue
        if candidate.is_file() and resolved != here:
            code = compile(resolved.read_text(encoding="utf-8"), str(resolved), "exec")
            return code
    raise ImportError(here.name + " source is not on PYTHONPATH")
