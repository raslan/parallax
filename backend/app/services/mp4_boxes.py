"""The parts of an MP4 or MOV file that ffmpeg does not write back when it rewrites one.

Its muxer rebuilds the movie-level metadata (`udta`, `meta`, `uuid`) from the tags it understands,
so XMP, camera boxes, `keys` tables and many atoms are lost or moved. A rewrite that only changes
tracks puts the source's boxes back byte for byte.
"""

import contextlib
import os
import struct
from collections import Counter
from collections.abc import Collection, Iterator
from typing import BinaryIO

_METADATA = (b"udta", b"meta", b"uuid")
_ABOVE_CHUNK_TABLES = (b"trak", b"mdia", b"minf", b"stbl")
_COPY_BYTES = 1 << 20


class BoxError(ValueError):
    """The file's boxes could not be read or rewritten."""


def _parse(head: bytes, room: int) -> tuple[bytes, int, int] | None:
    """`(type, header length, size)` of the box starting at `head`, with `room` bytes left for it.
    None where the boxes end."""
    if len(head) < 8:
        return None
    size, kind = struct.unpack_from(">I4s", head)
    length = 8
    if size == 1 and len(head) >= 16:
        size, length = struct.unpack_from(">Q", head, 8)[0], 16
    elif size == 0:
        size = room
    if not length <= size <= room:
        raise BoxError("a box has a wrong size")
    return kind, length, size


def _spans(data: bytes, at: int, end: int) -> Iterator[tuple[bytes, int, int, int]]:
    """Each box in `data[at:end]`: its type, its start, its content's start and its end."""
    while head := _parse(data[at : min(at + 16, end)], end - at):
        yield head[0], at, at + head[1], at + head[2]
        at += head[2]


def _children(box: bytes) -> list[tuple[bytes, bytes]]:
    """The type and bytes of each box inside `box`."""
    head = _parse(box, len(box))
    if head is None:
        return []
    return [(kind, box[at:end]) for kind, at, _, end in _spans(box, head[1], len(box))]


def _top_level(f: BinaryIO) -> list[tuple[bytes, int, int]]:
    """The type, offset and size of each box of the file, without reading them."""
    end = f.seek(0, os.SEEK_END)
    found, at = [], 0
    while at < end:
        f.seek(at)
        head = _parse(f.read(16), end - at)
        if head is None:
            break
        found.append((head[0], at, head[2]))
        at += head[2]
    if [kind for kind, _, _ in found].count(b"moov") != 1:
        raise BoxError("no single movie box")
    return found


def _read(f: BinaryIO, box: tuple[bytes, int, int]) -> bytes:
    f.seek(box[1])
    return f.read(box[2])


def _movie(f: BinaryIO, top: list[tuple[bytes, int, int]]) -> list[tuple[bytes, bytes]]:
    return _children(_read(f, next(box for box in top if box[0] == b"moov")))


def _metadata_boxes(path: str) -> list[tuple[str, bytes]]:
    """Each movie-level metadata box of `path`: where it sits, and its bytes."""
    with open(path, "rb") as f:
        top = _top_level(f)
        found = [(box[0].decode("latin-1"), _read(f, box)) for box in top if box[0] in _METADATA]
        for kind, data in _movie(f, top):
            if kind == b"udta":
                found += [(f"moov/udta/{k.decode('latin-1')}", d) for k, d in _children(data)]
            elif kind in _METADATA:
                found.append((f"moov/{kind.decode('latin-1')}", data))
    return found


def missing_metadata(src: str, out: str) -> str | None:
    """The name of a metadata box of `src` that `out` does not hold byte for byte, else None."""
    lost = Counter(_metadata_boxes(src)) - Counter(_metadata_boxes(out))
    return next((name for name, _ in lost), None)


def _keyed_items(data: bytes, start: int, end: int, names: Collection[str]) -> list[int]:
    """Where the values of the `names` keys start in a `meta` box that names its tags."""
    if data[start + 4 : start + 8] != b"hdlr":
        start += 4  # a version comes first in MP4, not in QuickTime
    inside = {kind: (at, to) for kind, _, at, to in _spans(data, start, end)}
    handler, _ = inside.get(b"hdlr", (end, end))
    if data[handler + 8 : handler + 12] != b"mdta" or not {b"keys", b"ilst"} <= inside.keys():
        return []
    first, last = inside[b"keys"]
    keys = [
        data[at:to].decode("utf-8", "replace") for _, _, at, to in _spans(data, first + 8, last)
    ]
    wanted = {n for n, key in enumerate(keys, 1) if key.casefold() in names}
    items = _spans(data, *inside[b"ilst"])
    return [at for kind, at, _, _ in items if int.from_bytes(kind, "big") in wanted]


def drop_quicktime_tags(path: str, boxes: Collection[bytes], names: Collection[str]) -> None:
    """Turn the QuickTime copies of a tag, the `boxes` straight inside `udta` and the values of
    the `names` keys (lower case), into free space where they are, so no other byte moves."""
    with open(path, "r+b") as f:
        movie = next(box for box in _top_level(f) if box[0] == b"moov")
        data = _read(f, movie)
        drop: list[int] = []
        for kind, _, start, end in _spans(data, 8, len(data)):
            if kind == b"meta":
                drop += _keyed_items(data, start, end, names)
            if kind != b"udta":
                continue
            inside = list(_spans(data, start, end))
            old = [span for span in inside if span[0] in boxes]
            comments = {data[at:to] for kind, _, at, to in old if kind == b"\xa9cmt"}
            # ffmpeg writes a comment a second time, as the description.
            old += [s for s in inside if s[0] == b"\xa9des" and data[s[2] : s[3]] in comments]
            drop += [at for _, at, _, _ in old]
            for inner, _, first, last in inside:
                if inner == b"meta":
                    drop += _keyed_items(data, first, last, names)
        for at in drop:
            f.seek(movie[1] + at + 4)
            f.write(b"free")


def shift_chunks(moov: bytes, by: int) -> bytes:
    """`moov` with every chunk offset raised `by` bytes, for movie data that moved that far."""
    data = bytearray(moov)

    def walk(at: int, end: int) -> None:
        while head := _parse(bytes(data[at : min(at + 16, end)]), end - at):
            kind, length, size = head
            if kind in _ABOVE_CHUNK_TABLES:
                walk(at + length, at + size)
            elif kind in (b"stco", b"co64"):
                one = struct.Struct(">I" if kind == b"stco" else ">Q")
                first = at + length + 8
                for n in range(struct.unpack_from(">I", data, first - 4)[0]):
                    pos = first + n * one.size
                    one.pack_into(data, pos, one.unpack_from(data, pos)[0] + by)
            at += size

    try:
        walk(8, len(data))
    except struct.error as exc:
        raise BoxError("a chunk offset does not fit its table") from exc
    return bytes(data)


def _write_movie_first(path: str, movie: bytes, start: int, end: int, tail: bytes) -> None:
    """Rewrite `path` with `movie` at `start`, ahead of what was in `start:end`."""
    ahead = f"{path}.layout"
    try:
        with open(path, "rb") as src, open(ahead, "wb") as dst:
            dst.write(src.read(start))
            dst.write(movie)
            left = end - start
            while left and (chunk := src.read(min(left, _COPY_BYTES))):
                dst.write(chunk)
                left -= len(chunk)
            dst.write(tail)
        os.replace(ahead, path)
    finally:
        with contextlib.suppress(FileNotFoundError):
            os.remove(ahead)


def restore_metadata(src: str, out: str) -> None:
    """Give `out`, just written by ffmpeg with `moov` last, the movie-level metadata of `src`, and
    put `moov` ahead of the movie data if `src` had it there. Raises BoxError or OSError."""
    with open(src, "rb") as f:
        top = _top_level(f)
        kinds = [kind for kind, _, _ in top]
        faststart = b"mdat" in kinds and kinds.index(b"moov") < kinds.index(b"mdat")
        metadata = [data for kind, data in _movie(f, top) if kind in _METADATA]
        tail = b"".join(_read(f, box) for box in top if box[0] == b"uuid")

    with open(out, "r+b") as f:
        top = _top_level(f)
        last, at, _ = top[-1]
        if last != b"moov":
            raise BoxError("the movie box is not last")
        kept = [data for kind, data in _movie(f, top) if kind not in _METADATA]
        body = b"".join(kept + metadata)
        movie = struct.pack(">I4s", 8 + len(body), b"moov") + body
        if not faststart:
            f.seek(at)
            f.write(movie + tail)
            f.truncate()
    if faststart:
        start = top[0][2] if top[0][0] == b"ftyp" else 0
        _write_movie_first(out, shift_chunks(movie, len(movie)), start, at, tail)
