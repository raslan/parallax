"""The backend and frontend are two halves, not twins (root CLAUDE.md): the backend never reads
the frontend's files, so the build and each side's tests stand alone. Import direction inside the
backend is checked by import-linter (pyproject.toml); the frontend side is an ESLint rule."""

import ast
import re
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
FRONTEND_PATH = re.compile(r"(^|[\s'\"`])(\.\./)*frontend/")


def _strings(path: Path):
    """String values a program could use as a path. A docstring is documentation, not a path."""
    text = path.read_text(encoding="utf-8")
    if "frontend/" not in text:
        return
    tree = ast.parse(text)
    docstrings = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr)}
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Constant)
            and isinstance(node.value, str)
            and id(node) not in docstrings
        ):
            yield node.lineno, node.value


def test_no_backend_file_names_a_frontend_path():
    found = []
    for folder in ("app", "tests"):
        for path in (BACKEND / folder).rglob("*.py"):
            if path == Path(__file__).resolve():
                continue
            for line, text in _strings(path):
                if FRONTEND_PATH.search(text):
                    found.append(f"{path.relative_to(BACKEND)}:{line}: {text[:60]!r}")
    assert not found, "The backend must not read the frontend's files:\n" + "\n".join(found)
