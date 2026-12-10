"""Per-violation ratchet for the ruff rules that existing code already breaks.

`ruff check` passes on the files listed under `per-file-ignores` in `pyproject.toml`, so on its own
a listed file could gain a second blind `except` or one more oversized function unnoticed. This
counts the violations per file and rule with those ignores switched off and compares them with
`ruff_baseline.json`: a count may go down, never up.

    python3 backend/tools/ruff_baseline.py            check (exit 1 if any count rose)
    python3 backend/tools/ruff_baseline.py --update   write the lower counts (refuses if any rose)
    ... --update --new-rule                           also accept a rule that had no entries yet

Run it from the repo root. The thresholds repeat the ones in `pyproject.toml`; change both together.
"""

import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

RULES = ["BLE001", "S110", "S112", "C901", "PLR0911", "PLR0912", "PLR0913", "PLR0915", "TID251"]
SCOPE = ["backend/app", "backend/tools"]
SETTINGS = [
    "lint.mccabe.max-complexity=15",
    "lint.pylint.max-args=8",
    "lint.pylint.max-branches=15",
    "lint.pylint.max-statements=60",
    "lint.pylint.max-returns=8",
    'lint.flake8-tidy-imports.banned-api={"datetime.datetime.now"={msg="x"},"time.time"={msg="x"}}',
]
BASELINE = Path(__file__).with_name("ruff_baseline.json")


def current() -> dict[str, dict[str, int]]:
    cmd = [
        "ruff", "check", "--isolated", "--line-length", "100", "--target-version", "py312",
        "--select", ",".join(RULES), "--output-format", "json", "--exit-zero",
    ]  # fmt: skip
    for setting in SETTINGS:
        cmd += ["--config", setting]
    out = subprocess.run([*cmd, *SCOPE], capture_output=True, text=True, check=True).stdout
    counts: Counter[tuple[str, str]] = Counter()
    for item in json.loads(out):
        path = str(Path(item["filename"]).resolve().relative_to(Path.cwd()))
        counts[(path, item["code"])] += 1
    result: dict[str, dict[str, int]] = {}
    for (path, code), n in sorted(counts.items()):
        result.setdefault(path, {})[code] = n
    return result


def main() -> int:
    now = current()
    old = json.loads(BASELINE.read_text()) if BASELINE.exists() else {}
    rose, fell = [], []
    for path in sorted(set(now) | set(old)):
        for code in sorted(set(now.get(path, {})) | set(old.get(path, {}))):
            a, b = now.get(path, {}).get(code, 0), old.get(path, {}).get(code, 0)
            if a > b:
                rose.append(f"{path}: {code} {b} -> {a}")
            elif a < b:
                fell.append(f"{path}: {code} {b} -> {a}")
    if "--update" in sys.argv:
        if "--new-rule" in sys.argv:
            # Putting a rule under the ratchet: what it already finds is the starting point. Only a
            # rule with no entries yet may rise this way.
            known = {code for counts in old.values() for code in counts}
            rose = [r for r in rose if r.split()[1] in known]
        if rose and BASELINE.exists():
            print("Refusing to raise the baseline:\n  " + "\n  ".join(rose))
            return 1
        BASELINE.write_text(json.dumps(now, indent=2, sort_keys=True) + "\n")
        print(f"Wrote {BASELINE.name}: {sum(sum(v.values()) for v in now.values())} violations.")
        return 0
    if rose:
        print("More violations than the baseline allows (fix them, do not raise the baseline):")
        print("  " + "\n  ".join(rose))
        return 1
    if fell:
        print("Fewer violations than the baseline: run with --update to lock that in.")
        print("  " + "\n  ".join(fell))
    return 0


if __name__ == "__main__":
    sys.exit(main())
