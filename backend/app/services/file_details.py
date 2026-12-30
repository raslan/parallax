"""Everything ffprobe, exiftool and mkvmerge say about a file. They read its headers only."""

import json
import logging
import subprocess
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from app.services.exiftool_run import TIMEOUT_S, arg
from app.services.job_files import Kind

logger = logging.getLogger(__name__)

_COMMANDS: dict[str, list[str]] = {
    "ffprobe": [
        "ffprobe",
        *("-v", "error"),
        "-show_format",
        "-show_streams",
        "-show_chapters",
        "-show_programs",
        *("-of", "json"),
    ],
    "exiftool": ["exiftool", "-j", "-a", "-G1"],
    "mkvmerge": ["mkvmerge", "-J"],
}
_LARGEST_EXACT = 2**53 - 1


def _exact(value: Any) -> Any:
    """Whole numbers a browser would round (track ids) as text."""
    if isinstance(value, dict):
        return {k: _exact(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_exact(v) for v in value]
    if isinstance(value, int) and not isinstance(value, bool) and abs(value) > _LARGEST_EXACT:
        return str(value)
    return value


def _ask(tool: str, path: str) -> dict:
    try:
        # A tool may complain with its exit code and still answer, so only the output counts.
        done = subprocess.run(
            [*_COMMANDS[tool], arg(path)],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=TIMEOUT_S,
            check=False,
        )
        data = json.loads(done.stdout)
        if isinstance(data, list):  # exiftool answers with one entry per file
            data = data[0] if data else None
    except subprocess.TimeoutExpired:
        return {"data": None, "error": "Took too long"}
    except OSError:
        logger.warning("%s could not run", tool)
        return {"data": None, "error": "Not available"}
    except ValueError:
        data = None
    if not data:
        return {"data": None, "error": "Could not read this file"}
    return {"data": _exact(data), "error": None}


def read_details(path: str, kind: Kind) -> dict[str, dict]:
    tools = ["ffprobe", "exiftool"] if kind == "image" else ["ffprobe", "exiftool", "mkvmerge"]
    with ThreadPoolExecutor(max_workers=len(tools)) as pool:
        answers = pool.map(lambda tool: _ask(tool, path), tools)
        return dict(zip(tools, answers, strict=True))
