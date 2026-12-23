#!/usr/bin/env python3
"""Manage the temporary demo library.

    python3 -P site/capture/demo/demo.py reset    # build library/ (and the small field/) from pristine/ (~340 MB)
    python3 -P site/capture/demo/demo.py clean    # delete library/ and field/ (steady state: only pristine/ on disk)
    python3 -P site/capture/demo/demo.py status   # sizes + whether library/ exists
    python3 -P site/capture/demo/demo.py reset-auth  # forget the demo account (auth shots only)

pristine/ is the single source of truth (derived once by derive.py, whose sources are deleted; see
FIXTURES.md / CREDITS.md for provenance). library/ is what the demo instance mounts; capture runs
may modify it (Compress, Cleanup...), so reset before every run and clean afterwards.
"""

from __future__ import annotations

import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

# The tooling is committed (site/capture/demo/); the media, .env and data/ stay in the gitignored docs/demo/.
HERE = Path(__file__).resolve().parents[3] / "docs" / "demo"
PRISTINE = HERE / "pristine"
LIBRARY = HERE / "library"
# Folders the apps work in that must not be part of the library (mounted at /work): Organize's
# sandbox, Identify's incoming episodes and the generated show fixtures. /media is one library of
# videos, images and audio, so anything beside them in /media would be scanned as media.
WORK = HERE / "work"
WORK_DIRS = ["organize-sandbox", "identify-incoming"]
# A second, small Observatory library (mounted at /field) so the switcher and settings shots have
# two to show. Built from pristine/ audio only; it never overlaps /media.
FIELD = HERE / "field"
FIELD_FILES = [
    ("audio/Freesound/ambient_piano.flac", "ambient_piano.flac"),
    ("audio/Kevin MacLeod/Disquiet.mp3", "Evenings/Disquiet.mp3"),
    ("audio/Kevin MacLeod/Floating Cities.mp3", "Evenings/Floating Cities.mp3"),
]


# Videos with two audio tracks for Audio Controls, made from a demo clip's own sound. The last
# one lists its languages the other way round, as episodes from mixed sources do.
TRACKS = WORK / "audio-tracks"
TRACK_FILES = [
    ("Part 1.mkv", "videos/Shorts/Tears of Steel - Part 1.mp4", ("eng", "jpn")),
    ("Part 2.mkv", "videos/Shorts/Tears of Steel - Part 2.mp4", ("eng", "jpn")),
    ("Part 3.mkv", "videos/Shorts/Tears of Steel - Part 3.mp4", ("jpn", "eng")),
]


def build_track_files() -> None:
    TRACKS.mkdir(exist_ok=True)
    for name, source, languages in TRACK_FILES:
        cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(PRISTINE / source)]
        cmd += ["-map", "0:v:0", "-map", "0:a:0", "-map", "0:a:0", "-c", "copy"]
        for i, language in enumerate(languages):
            cmd += [f"-metadata:s:a:{i}", f"language={language}"]
            cmd += [f"-disposition:a:{i}", "default" if language == "eng" else "0"]
        subprocess.run([*cmd, str(TRACKS / name)], check=True)


def size(p: Path) -> str:
    if not p.exists():
        return "absent"
    out = subprocess.run(["du", "-sh", str(p)], capture_output=True, text=True, check=True).stdout
    return out.split()[0]


def main() -> None:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "reset":
        if not PRISTINE.exists():
            sys.exit("pristine/ missing")
        LIBRARY.mkdir(exist_ok=True)
        # No -H: hard links in pristine/ become real separate files, as a scanner expects.
        excludes = [arg for d in WORK_DIRS for arg in ("--exclude", f"/{d}")]
        subprocess.run(["rsync", "-a", "--delete", "--exclude", ".placeholder.mkv", *excludes,
                        f"{PRISTINE}/", f"{LIBRARY}/"], check=True)
        WORK.mkdir(exist_ok=True)
        for d in WORK_DIRS:
            subprocess.run(["rsync", "-a", "--delete", "--exclude", ".placeholder.mkv",
                            f"{PRISTINE / d}/", f"{WORK / d}/"], check=True)
        build_track_files()
        for src, dest in FIELD_FILES:
            (FIELD / dest).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(PRISTINE / src, FIELD / dest)
        print(f"library/ ready ({size(LIBRARY)}) at {LIBRARY}; work/ and field/ ready beside it")
    elif cmd == "clean":
        for folder in (LIBRARY, WORK, FIELD):
            shutil.rmtree(folder, ignore_errors=True)
        print("library/, work/ and field/ removed")
    elif cmd == "reset-auth":
        # Forget the demo account (and its sessions) so the setup page can be filmed again.
        db = HERE / "data" / "transcoder.db"
        if not db.exists():
            sys.exit("demo data/transcoder.db missing")
        con = sqlite3.connect(db, timeout=30)
        try:
            con.execute("DELETE FROM auth_sessions")
            con.execute("DELETE FROM users")
            con.commit()
        except sqlite3.OperationalError as e:
            sys.exit(f"nothing to reset ({e}); start the demo with the current image once first")
        finally:
            con.close()
        print("demo account removed")
    elif cmd == "status":
        print(f"pristine/ {size(PRISTINE)}   library/ {size(LIBRARY)}")
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
