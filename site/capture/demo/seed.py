#!/usr/bin/env python3
"""Seed the running demo instance (idempotent). Usage: python3 -P site/capture/demo/seed.py [--url URL]

Reads TMDB_API_KEY from docs/demo/.env (never printed), sets key + theme, creates the three
libraries if missing and starts a scan of each, points Organize at the media root, and gives
Observatory a deterministic library: the root, an alias and cover, a known set of favorites, and
warm thumbnails and waveforms so a capture never films a spinner. Stdlib only. Paths are as seen
*inside* the container (library/ is mounted at /media).
"""

from __future__ import annotations

import json
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

# The tooling is committed (site/capture/demo/); .env stays in the gitignored docs/demo/.
HERE = Path(__file__).resolve().parents[3] / "docs" / "demo"
URL = (sys.argv[sys.argv.index("--url") + 1] if "--url" in sys.argv else "http://localhost:7898").rstrip("/")

# (kind, API prefix, path inside container)
# The video create endpoint stores the name as given (the UI always sends one), so name them here.
LIBRARIES = [
    ("video", "/api/libraries", "/media/videos", "Videos"),
    ("image", "/api/image-libraries", "/media/images", "Images"),
    ("audio", "/api/audio-libraries", "/media/audio", "Audio"),
]


def call(method: str, path: str, body: dict | None = None, *, tolerate: tuple[int, ...] = ()):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        if e.code in tolerate:
            return None
        sys.exit(f"{method} {path} -> {e.code}: {e.read().decode()[:300]}")


def request(method: str, path: str, body: dict | None = None, *, timeout: float = 60):
    """Like `call()`, but returns `(status, body)` for every answer, so a step can act on a 409.

    `body` is the parsed JSON when the answer says it is JSON, else the raw bytes (a thumbnail or
    a waveform), or None.
    """
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            if "json" in r.headers.get("Content-Type", ""):
                return r.status, (json.loads(raw) if raw else None)
            return r.status, raw
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, (json.loads(raw) if raw else None)
        except ValueError:
            return e.code, raw


def read_key() -> str:
    env = HERE / ".env"
    if not env.exists():
        sys.exit("docs/demo/.env missing (copy .env.example and add TMDB_API_KEY)")
    for line in env.read_text().splitlines():
        if line.startswith("TMDB_API_KEY="):
            key = line.split("=", 1)[1].strip().strip("\"'")
            if not re.fullmatch(r"[0-9a-f]{32}", key):
                sys.exit(f"TMDB_API_KEY must be the 32-char v3 key (got {len(key)} chars) — "
                         "not the long v4 read token")
            return key
    sys.exit("TMDB_API_KEY not found in docs/demo/.env")


def wait_healthy() -> None:
    for _ in range(60):
        try:
            urllib.request.urlopen(URL + "/api/health", timeout=3)
            return
        except Exception:
            time.sleep(2)
    sys.exit(f"{URL} never became healthy — is the demo container up?")


# Small hand-made subtitle files so the Subtitles shots show every state (real, generated,
# translated, .original backup). Written into library/ (never pristine/); skipped if present.
SUBTITLE_FIXTURES = [
    "Movies/Big Buck Bunny (2008).en.srt",
    "Movies/Big Buck Bunny (2008).ar.srt",
    "Movies/Tears of Steel (2012).en.srt",
    "Movies/Tears of Steel (2012).fr.generated.srt",
    "Movies/Sintel (2010).ar.translated.srt",
    "Movies/Sintel (2010).en.original.srt",
    "Movies/Elephants Dream (2006).en.srt",
]
SRT_BODY = (
    "1\n00:00:01,000 --> 00:00:04,000\nHello there.\n\n"
    "2\n00:00:05,000 --> 00:00:08,000\nThis is a demo subtitle.\n"
)


def seed_subtitle_files() -> None:
    root = HERE / "library" / "videos"
    if not root.exists():
        return
    for rel in SUBTITLE_FIXTURES:
        path = root / rel
        if path.parent.exists() and not path.exists():
            path.write_text(SRT_BODY, encoding="utf-8")
    print("subtitle fixtures written")


# Tiny generated videos (one still a second, a few KB per minute) in Identify's folder layout,
# for the Subtitles shots that search a whole show: they only need the right names and runtimes
# (a real episode is 20 to 50 minutes, so a subtitle's length fits). Each shows a frame cut from
# one of the demo's own open films, so thumbnails and the player are not blank boxes. Written
# into library/shows (never pristine/); skipped if present. Needs ffmpeg on the host.
# (folder, file name stem, episodes, seconds, source video under library/videos)
SHOW_FIXTURES = [
    # Only openly licensed titles (Creative Commons shows and films), never someone's catalogue.
    ("Pioneer One (2010)/Season 01", "Pioneer One (2010) - S01E{n:02d} - Episode {n}", 4, 2020,
     "Movies/Elephants Dream (2006).mkv"),
    ("Pioneer One (2010)/Season 02", "Pioneer One (2010) - S02E{n:02d} - Episode {n}", 3, 2020,
     "Movies/Elephants Dream (2006).mkv"),
    ("Sintel (2010)", "Sintel (2010)", 1, 888, "Movies/Sintel (2010).mkv"),
    ("Unsorted", "Some.Show.S01E{n:02d}.720p.WEB.x264-GRP", 3, 1500,
     "Movies/Big Buck Bunny (2008).mp4"),
]


def seed_show_fixtures() -> None:
    root = HERE / "library" / "shows"
    if not (HERE / "library").exists():
        return
    made = 0
    frames = Path(tempfile.mkdtemp(prefix="demo-frames-"))
    for folder, pattern, episodes, seconds, source in SHOW_FIXTURES:
        for n in range(1, episodes + 1):
            path = root / folder / f"{pattern.format(n=n)}.mkv"
            if path.exists():
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            # A different frame of the source for each episode.
            frame = frames / f"{abs(hash((source, n)))}.png"
            subprocess.run(
                ["ffmpeg", "-v", "error", "-y", "-ss", str(8 + n * 7), "-i",
                 str(HERE / "library" / "videos" / source), "-frames:v", "1",
                 "-vf", "scale=480:-2", str(frame)],
                check=True,
            )
            subprocess.run(
                ["ffmpeg", "-v", "error", "-y", "-loop", "1", "-framerate", "1", "-i", str(frame),
                 "-f", "lavfi", "-i", "anullsrc=r=8000:cl=mono", "-shortest", "-t", str(seconds),
                 "-c:v", "libx264", "-preset", "ultrafast", "-crf", "30", "-g", "120",
                 "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "8k", str(path)],
                check=True,
            )
            made += 1
    shutil.rmtree(frames, ignore_errors=True)
    # One real Arabic subtitle already on Season 2, so a Season 1 pick can be shown to leave it alone.
    old = root / "Pioneer One (2010)/Season 02/Pioneer One (2010) - S02E01 - Episode 1.ar.srt"
    if old.parent.exists() and not old.exists():
        old.write_text(SRT_BODY, encoding="utf-8")
    print(f"show fixtures: {made} video(s) written")


# ---------------------------------------------------------------- Observatory
# The shots in site/capture/shots/observatory.mjs show these folders. The demo's observatory.db
# is kept between runs and may carry data from an earlier, manual look (a root, a favorite, an
# alias, a cover), so the seed converges it: the root, a display name and cover, and a known set
# of favorites are written every run (all idempotent PUTs). Other favorites are left alone: the
# shots tolerate an extra one. Thumbnails and waveforms are warmed so a capture never films a
# spinner.
OBS_ROOT = "/media"
OBS_ALIASES = {"images/Travel": "Trips 2023", "showcase": "Weekend mix"}
OBS_COVERS = {
    # A photo with a strong colour, so the hero's glow is clearly its own, not the accent's.
    "images/Travel": "images/Travel/omar-elsharawy-SSMJBkF7q28-unsplash.jpg",
    "showcase": "showcase/Desert afternoon.jpg",
}
# Photos and videos only: both favorites views filter out audio (the Library has none to show,
# the Audio page has its own), and no shot films the Audio favorites view. The audio stars an
# earlier run left behind are unstarred, so the stored set matches what the views show.
OBS_FAVORITES = [
    "images/Travel/omar-elsharawy-JkRloh8YN_4-unsplash.jpg",
    "images/Travel/omar-elsharawy-SSMJBkF7q28-unsplash.jpg",
    "images/Travel/IMG_0042.jpg",
    "images/People/photo-1510867759970-3d2ca293be77.jpg",
    "images/People/photo-1530735038726-a73fd6e6a349.jpg",
    "videos/Movies/Big Buck Bunny (2008).mp4",
    "videos/Movies/Sintel (2010).mkv",
]
OBS_UNFAVORITES = [
    "audio/Kevin MacLeod/Floating Cities.mp3",
    "audio/Freesound/ambient_piano.flac",
]
# Folders whose tiles the shots show, and the search the modal shot types.
OBS_THUMB_FOLDERS = ["images/Travel", "videos/Movies", "images/People", "showcase"]
OBS_AUDIO_FOLDER = "audio/Kevin MacLeod"
OBS_SEARCH = "tears"

# A plain folder at the root with photos and videos straight inside it: the demo tree has no
# such folder (each top-level one holds only subfolders), and the entry-tile shot needs one.
# It sits outside /media/videos, /media/images and /media/audio, so the libraries' own scans
# (and their duplicate detection) never see these copies. Written into library/, skipped when
# present; the copies are the source of the tiles, so only small files are used.
OBS_SHOWCASE = "showcase"
OBS_SHOWCASE_FILES = [
    ("images/Travel/omar-elsharawy-9Qq2RmXXdrM-unsplash.jpg", "Blue mosque.jpg"),
    ("images/Travel/omar-elsharawy-OlWHSxgGMEE-unsplash.jpg", "City skyline.jpg"),
    ("images/Travel/omar-elsharawy-QvefpsF9FTo-unsplash.jpg", "Crashing waves.jpg"),
    ("images/Travel/omar-elsharawy-cmeVnGyT7pg-unsplash.jpg", "Desert afternoon.jpg"),
    ("videos/Movies/Elephants Dream (2006) HEVC.mkv", "Elephants Dream (2006) clip.mkv"),
    ("images/Travel/omar-elsharawy-h6roNGOhJvo-unsplash.jpg", "Modern roof.jpg"),
    ("images/Travel/omar-elsharawy--yzs1Mcy6zI-unsplash.jpg", "Night harbour.jpg"),
    ("videos/Clips/Sintel Timelapse (15fps).mp4", "Sintel timelapse.mp4"),
]


def seed_observatory_media() -> None:
    """Give the Observatory shots a folder with photos and videos directly inside it."""
    root = HERE / "library"
    if not root.exists():
        return
    made = 0
    for src_rel, name in OBS_SHOWCASE_FILES:
        src = root / src_rel
        dest = root / OBS_SHOWCASE / name
        if not src.exists() or dest.exists():
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)
        made += 1
    print(f"observatory showcase: {made} file(s) written")


OBS_SCAN_TIMEOUT_S = 600


def obs_wait_scan(job_id: int | None) -> None:
    """Wait until the scan settles: its job when there is one, else the root's scan flag."""
    deadline = time.time() + OBS_SCAN_TIMEOUT_S
    while time.time() < deadline:
        if job_id is not None:
            status, job = request("GET", f"/api/jobs/{job_id}")
            if status == 200 and job and job["status"] in ("completed", "failed", "cancelled"):
                if job["status"] != "completed":
                    sys.exit(f"observatory scan {job['status']}: {job.get('error')}")
                return
        else:
            status, root = request("GET", "/api/observatory/root")
            if status == 200 and not root.get("scanActive"):
                return
        time.sleep(2)
    sys.exit("observatory: the scan did not finish in time")


def obs_prune_missing() -> None:
    """Forget catalogue rows the scan has flagged missing, in the demo's own scratch DB.

    Observatory never deletes a vanished file (a rescan only marks it), which is right for a real
    library but leaves a ghost folder card in the demo after `demo.py clean`. This only touches
    derived rows (`obs_entry`, `obs_peaks`); favorites, names and covers are never deleted, and a
    rescan re-adds a file that comes back. Skipped when the DB is not on this machine.
    """
    db = HERE / "data" / "observatory.db"
    if not db.exists() or not any(h in URL for h in ("localhost", "127.0.0.1")):
        return
    con = sqlite3.connect(db, timeout=30)
    try:
        # Every catalogue table is keyed by (root_id, ...): only this demo root's rows may go.
        found = con.execute("SELECT id FROM obs_root WHERE path = ?", (OBS_ROOT,)).fetchone()
        if found is None:
            return
        (root_id,) = found
        gone = con.execute(
            "SELECT rel_path FROM obs_entry WHERE root_id = ? AND missing = 1", (root_id,)
        ).fetchall()
        if gone:
            con.execute("DELETE FROM obs_entry WHERE root_id = ? AND missing = 1", (root_id,))
            con.executemany(
                "DELETE FROM obs_peaks WHERE root_id = ? AND rel_path = ?",
                [(root_id, path) for (path,) in gone],
            )
            con.commit()
            print(f"observatory: pruned {len(gone)} stale catalogue row(s)")
    finally:
        con.close()


def obs_set_root() -> None:
    """Point Observatory at /media and scan, answering the needs_confirm 409 as a fresh demo may
    carry user data from an earlier run (the catalogue rebuild is expected)."""
    status, root = request("GET", "/api/observatory/root")
    if status != 200:
        sys.exit(f"observatory: GET /root -> {status}")
    job_id = None
    if root.get("root") != OBS_ROOT:
        status, res = request("PUT", "/api/observatory/root", {"path": OBS_ROOT})
        if status == 409 and (res or {}).get("code") == "needs_confirm":
            status, res = request("PUT", "/api/observatory/root", {"path": OBS_ROOT, "confirm": True})
        if status == 409 and (res or {}).get("code") == "scan_active":
            obs_wait_scan(None)  # a scan on the old root must end before the root can change
            status, res = request("PUT", "/api/observatory/root", {"path": OBS_ROOT, "confirm": True})
        if status != 200:
            sys.exit(f"observatory: PUT /root -> {status}: {res}")
        job_id = res.get("jobId")
        print(f"observatory: root={OBS_ROOT}")
    else:
        print(f"observatory: root={OBS_ROOT} (already)")
    # A scan every run keeps the catalogue matching library/ (a reset changes mtimes); it is quick
    # and changes nothing itself. 409 = one is already running, so wait for that one instead.
    status, res = request("POST", "/api/observatory/scan", {})
    if status == 200:
        job_id = res["jobId"]
    elif status == 409 and (res or {}).get("code") == "scan_active":
        job_id = None
    else:
        sys.exit(f"observatory: POST /scan -> {status}: {res}")
    obs_wait_scan(job_id)
    print("observatory: scan finished")
    obs_prune_missing()


def obs_put(path: str, body: dict, label: str) -> None:
    status, res = request("PUT", f"/api/observatory/{path}", body)
    if status != 200:
        sys.exit(f"observatory: PUT {path} ({label}) -> {status}: {res}")


def obs_folder_entries(folder: str) -> list[dict]:
    q = urllib.parse.quote(folder, safe="")
    status, view = request("GET", f"/api/observatory/folder?path={q}")
    if status != 200:
        sys.exit(f"observatory: GET folder {folder!r} -> {status}: {view}")
    return view["entries"]


def obs_warm_thumbnail(path: str, size: int) -> None:
    q = urllib.parse.quote(path, safe="")
    status, _ = request("GET", f"/api/observatory/thumbnail?path={q}&size={size}")
    if status != 200:
        sys.exit(f"observatory: thumbnail {path!r} ({size}) -> {status}")


def obs_warm_peaks(path: str) -> None:
    """The first request queues the waveform job (202); poll until it is stored (200)."""
    q = urllib.parse.quote(path, safe="")
    for _ in range(120):
        status, _ = request("GET", f"/api/observatory/peaks?path={q}")
        if status == 200:
            return
        if status != 202:
            sys.exit(f"observatory: peaks {path!r} -> {status}")
        time.sleep(2)
    sys.exit(f"observatory: peaks for {path!r} were not ready in time")


def obs_user_data() -> None:
    """The names, covers and favorites the shots rely on; every write is an idempotent PUT."""
    for folder, name in OBS_ALIASES.items():
        obs_put("aliases", {"folder": folder, "name": name}, f"alias {folder}")
    for folder, cover in OBS_COVERS.items():
        obs_put("covers", {"folder": folder, "path": cover}, f"cover {folder}")
    for path in OBS_FAVORITES:
        obs_put("favorites", {"path": path, "on": True}, f"favorite {path}")
    for path in OBS_UNFAVORITES:
        obs_put("favorites", {"path": path, "on": False}, f"unfavorite {path}")
    print(f"observatory: {len(OBS_ALIASES)} alias(es), {len(OBS_COVERS)} cover(s), "
          f"{len(OBS_FAVORITES)} favorites")


def obs_warm() -> None:
    """Decode every thumbnail and waveform the shots show, so captures film finished tiles."""
    thumbs = 0
    for folder in OBS_THUMB_FOLDERS:
        for entry in obs_folder_entries(folder):
            if entry["kind"] in ("image", "video") and not entry["missing"]:
                # 480 is the grid tile, 240 the filmstrip and the favorites collage.
                obs_warm_thumbnail(entry["relPath"], 240)
                obs_warm_thumbnail(entry["relPath"], 480)
                thumbs += 1
    # The root's folder cards show each subfolder's picked cover or newest file.
    status, root_view = request("GET", "/api/observatory/folder?path=")
    if status != 200:
        sys.exit(f"observatory: GET folder root -> {status}: {root_view}")
    for sub in root_view["subfolders"]:
        shown = sub["cover"] if sub["coverPicked"] else (sub["latest"] or sub["cover"])
        if shown:
            obs_warm_thumbnail(shown, 480)
            thumbs += 1
    # The root hero shows the root's own newest file.
    if root_view["folder"]["latest"]:
        obs_warm_thumbnail(root_view["folder"]["latest"], 960)
        thumbs += 1
    for cover in OBS_COVERS.values():
        obs_warm_thumbnail(cover, 960)  # the folder hero shows its cover large
        thumbs += 1
    # The favorites views: collage cells at 240, the All gallery at 480.
    status, favorites = request("GET", "/api/observatory/favorites")
    if status != 200:
        sys.exit(f"observatory: GET favorites -> {status}")
    for entry in favorites:
        if entry["kind"] in ("image", "video") and not entry["missing"]:
            obs_warm_thumbnail(entry["relPath"], 240)
            obs_warm_thumbnail(entry["relPath"], 480)
            thumbs += 1
    # The search modal's own results: their tiles must be warm too.
    q = urllib.parse.quote(OBS_SEARCH, safe="")
    status, found = request("GET", f"/api/observatory/search?q={q}")
    if status != 200:
        sys.exit(f"observatory: search {OBS_SEARCH!r} -> {status}")
    for entry in found["video"] + found["image"]:
        obs_warm_thumbnail(entry["relPath"], 480)
        thumbs += 1

    audio = [e["relPath"] for e in obs_folder_entries(OBS_AUDIO_FOLDER) if e["kind"] == "audio"]
    for path in audio:
        obs_warm_peaks(path)
    print(f"observatory: {thumbs} thumbnail(s), {len(audio)} waveform(s) warm")


def seed_observatory() -> None:
    obs_set_root()
    obs_user_data()
    obs_warm()


def main() -> None:
    seed_subtitle_files()
    seed_show_fixtures()
    seed_observatory_media()
    key = read_key()
    wait_healthy()
    # nudenet 640m: the model copied into docs/demo/data/models (default is 320n).
    call("PATCH", "/api/settings", {"tmdb_api_key": key, "theme": "parallax", "nudenet_model": "640m"})
    print("settings: TMDB key set, theme=parallax, nudenet_model=640m")

    for kind, prefix, path, name in LIBRARIES:
        existing = call("GET", prefix) or []
        lib = next((x for x in existing if x["path"] == path), None)
        if lib is not None and not (lib.get("name") or "").strip():
            # Created by an earlier seed run without a name; there's no rename endpoint, so recreate.
            call("DELETE", f"{prefix}/{lib['id']}")
            print(f"{kind}: removed unnamed library {path}")
            lib = None
        if lib is None:
            created = call("POST", prefix, {"name": name, "path": path})
            lib = created[0] if isinstance(created, list) else created
            print(f"{kind}: created {path}")
        else:
            print(f"{kind}: exists {path}")
        # Image scan requires a JSON body (defaults = pHash + content detection); the others ignore it.
        # 409 = a scan is already running (e.g. creating the library queued one) — fine.
        call("POST", f"{prefix}/{lib['id']}/scan", {}, tolerate=(409,))
        print(f"{kind}: scan started (or already running)")

    call("PUT", "/api/organize/root", {"path": "/media"})
    print("organize: root=/media")

    seed_observatory()

    print("done. Identify folder to pick in the UI: /media/identify-incoming")


if __name__ == "__main__":
    main()
