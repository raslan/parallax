"""Sampled savings estimate for image compress: really encodes a few files in memory.

Pure of the database: callers pass `(id, path, size)` rows. Sampling is bounded (a few files per
format group, a total cap, a time budget, a per-file pixel cap) so it stays a few seconds.
"""

import logging
import time
from collections.abc import Callable

from PIL import Image

from app.services.image_compress_io import encode_to_bytes
from app.services.image_compress_plan import format_group

logger = logging.getLogger(__name__)

# --- Bounds (builder's numbers) ---
PER_GROUP = 4  # samples per format group
TOTAL = 16  # samples overall
TIME_BUDGET_S = 8.0  # stop sampling after this many seconds
MAX_SAMPLE_PIXELS = 40_000_000  # larger images are not sampled
MIN_USABLE = 3  # a group with at least this many files needs this many usable samples


def _pixels(path: str) -> int | None:
    """Width x height from the header only; None when it cannot be read."""
    try:
        with Image.open(path) as im:
            return im.width * im.height
    except Exception:
        return None


def _spread(rows: list[tuple[int, str, int]], k: int) -> list[tuple[int, str, int]]:
    """Up to `k` rows evenly spread across the size range (sorted by size)."""
    ordered = sorted(rows, key=lambda r: r[2])
    if len(ordered) <= k:
        return ordered
    idx = sorted({round(i * (len(ordered) - 1) / (k - 1)) for i in range(k)})
    return [ordered[i] for i in idx]


def estimate(
    rows: list[tuple[int, str, int]],
    fmt: str,
    quality: int,
    max_resolution: int | None,
    strip: bool,
    *,
    time_budget: float = TIME_BUDGET_S,
    now: Callable[[], float] = time.monotonic,
) -> dict:
    by_group: dict[str, list[tuple[int, str, int]]] = {}
    for row in rows:
        by_group.setdefault(format_group(row[1]), []).append(row)

    groups = {
        g: {"sampled": 0, "files": len(rs), "size_in": 0, "size_out": 0, "estimated": False}
        for g, rs in by_group.items()
    }
    samples: list[dict] = []
    budget_exhausted = False
    start = now()
    attempts = 0

    order = sorted(by_group, key=lambda g: sum(r[2] for r in by_group[g]), reverse=True)
    tried: set[int] = set()
    tried_in = dict.fromkeys(by_group, 0)  # rows tried per group, so none exceeds PER_GROUP
    # Two passes, so a slow group cannot starve the others: every group gets MIN_USABLE samples
    # first, then the groups are filled up to PER_GROUP.
    for per_group in (MIN_USABLE, PER_GROUP):
        for g in order:
            for fid, path, size in _spread(by_group[g], per_group):
                if fid in tried:
                    continue
                if tried_in[g] >= PER_GROUP:
                    break
                if attempts >= TOTAL:
                    break
                if now() - start > time_budget:
                    budget_exhausted = True
                    break
                tried.add(fid)
                tried_in[g] += 1
                pixels = _pixels(path)
                if pixels is not None and pixels > MAX_SAMPLE_PIXELS:
                    continue
                attempts += 1
                try:
                    size_out, _ = encode_to_bytes(path, fmt, quality, max_resolution, strip)
                except Exception:
                    logger.info("Estimate sample failed for %s", path, exc_info=True)
                    continue
                samples.append({"id": fid, "group": g, "size_in": size, "size_out": size_out})
                info = groups[g]
                info["sampled"] += 1
                info["size_in"] += size
                info["size_out"] += size_out
            if budget_exhausted or attempts >= TOTAL:
                break
        if budget_exhausted or attempts >= TOTAL:
            break

    for info in groups.values():
        need = 1 if info["files"] < MIN_USABLE else MIN_USABLE
        info["estimated"] = info["sampled"] >= need
    return {"samples": samples, "groups": groups, "budget_exhausted": budget_exhausted}
