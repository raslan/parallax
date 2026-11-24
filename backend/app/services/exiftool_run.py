"""Running exiftool (or any read-only tool) safely: shared by tag reading and Live Photo pairing."""

import logging
import subprocess

logger = logging.getLogger(__name__)

TIMEOUT_S = 20


def arg(path: str) -> str:
    """A path safe to hand to a tool as an argument (never read as an option)."""
    return path if path.startswith("/") else f"./{path}"


def run(cmd: list[str]) -> str | None:
    try:
        # errors="replace": a tag value that is not valid UTF-8 must not raise out of the read.
        done = subprocess.run(
            cmd, capture_output=True, text=True, errors="replace", timeout=TIMEOUT_S, check=False
        )
    except (OSError, subprocess.SubprocessError):
        logger.warning("%s could not run", cmd[0])
        return None
    # exiftool exits 1 for a warning it still printed JSON for; only no output is failure.
    return done.stdout if done.stdout.strip() else None
