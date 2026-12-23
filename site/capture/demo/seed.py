#!/usr/bin/env python3
"""Seed the running demo instance (idempotent). Usage: python3 -P site/capture/demo/seed.py [--url URL]

Reads TMDB_API_KEY from docs/demo/.env (never printed), sets key + theme, creates the three
folders if missing (each a library of its own type) and
scans them, points Organize at the media root, and gives Observatory names, covers and a known set of
favorites, with warm thumbnails and waveforms so a capture never films a spinner. Stdlib only. Paths are as seen
*inside* the container (library/ is mounted at /media, work/ at /work).
"""

from __future__ import annotations

import json
import re
import shutil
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
# into work/shows (never pristine/); skipped if present. Needs ffmpeg on the host.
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
    root = HERE / "work" / "shows"
    if not (HERE / "library").exists():
        return
    (HERE / "work").mkdir(exist_ok=True)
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
# Observatory shows the same libraries as Parallax (the folders added in Settings → Libraries), so
# the seed adds each folder once and Observatory's own data (names, covers, favorites) is written
# against the folder's id. The shots in site/capture/shots/observatory.mjs name a library as
# `{lib:Images}` and run.mjs turns that into the folder's id. The demo's observatory.db is kept
# between runs, so every write here is an idempotent PUT. Thumbnails and waveforms are warmed so
# a capture never films a spinner.
OBS_ALIASES = {
    "Library": {"images/Travel": "Trips 2023", "images/People": "Weekend mix"},
    "Field recordings": {"Evenings": "Quiet evenings"},
}
OBS_COVERS = {
    # A photo with a strong colour, so the hero's glow is clearly its own, not the accent's.
    "Library": {
        "images/Travel": "images/Travel/omar-elsharawy-SSMJBkF7q28-unsplash.jpg",
        "images/People": "images/People/photo-1510867759970-3d2ca293be77.jpg",
    },
}
# Both favorites views show photos and videos only, so the audio stars an earlier run left behind
# are unstarred and the stored set matches what the views show.
OBS_FAVORITES = {
    "Library": [
        "images/Travel/omar-elsharawy-JkRloh8YN_4-unsplash.jpg",
        "images/Travel/omar-elsharawy-SSMJBkF7q28-unsplash.jpg",
        "images/Travel/IMG_0042.jpg",
        "images/People/photo-1510867759970-3d2ca293be77.jpg",
        "images/People/photo-1530735038726-a73fd6e6a349.jpg",
        "videos/Movies/Big Buck Bunny (2008).mp4",
        "videos/Movies/Sintel (2010).mkv",
    ],
    "Field recordings": ["Evenings/Disquiet.mp3"],
}
OBS_UNFAVORITES = {
    "Library": ["audio/Kevin MacLeod/Floating Cities.mp3", "audio/Freesound/ambient_piano.flac"],
}
# What the shots show: folders whose tiles are warmed, the audio folder whose waveforms are, and
# the search the modal shot types.
OBS_THUMB_FOLDERS = ["images/Travel", "images/People", "videos/Movies"]
OBS_AUDIO = ("Library", "audio/Kevin MacLeod")
OBS_SEARCH = ("Library", "tears")

# /media is one library of videos, images and audio (what Observatory's Library page is for), and
# /field is a second, audio-only one so the library switcher has two to show. The first folder is
# the one every Observatory shot without `{lib:...}` shows.
FOLDERS = [
    ("Library", "/media", ["video", "image", "audio"]),
    ("Field recordings", "/field", ["audio"]),
]
KIND_PREFIX = {"video": "/api/libraries", "image": "/api/image-libraries", "audio": "/api/audio-libraries"}
SCAN_TIMEOUT_S = 600


def seed_folders() -> dict[str, dict]:
    """Add every demo folder once (a library of each ticked type), scan it, and return the folders
    by name. A stray folder an earlier manual look added is removed first."""
    status, folders = request("GET", "/api/library-folders")
    if status != 200:
        sys.exit(f"library-folders: GET -> {status}")
    status, removed = request("GET", "/api/library-folders?removed=true")
    for old in removed if status == 200 and isinstance(removed, list) else []:
        request("DELETE", f"/api/library-folders/{old['id']}/data")  # kept data of an earlier removal
    wanted = {path for _, path, _ in FOLDERS}
    for stray in [f for f in folders if f["path"] not in wanted]:
        status, _ = request("DELETE", f"/api/library-folders/{stray['id']}")
        if status != 204:
            sys.exit(f"library-folders: DELETE {stray['path']} -> {status}")
        print(f"folders: removed stray {stray['path']}")
    by_path = {f["path"]: f for f in folders if f["path"] in wanted}
    for name, path, kinds in FOLDERS:
        if path in by_path:
            print(f"folders: exists {path}")
            continue
        status, created = request("POST", "/api/library-folders", {"name": name, "path": path, "kinds": kinds})
        if status != 201:
            sys.exit(f"library-folders: POST {path} -> {status}: {created}")
        by_path[path] = created
        print(f"folders: added {path}")
    by_name = {}
    for name, path, _ in FOLDERS:
        folder = by_path[path]
        if folder["name"] != name:
            request("PATCH", f"/api/library-folders/{folder['id']}", {"name": name})
        for lib in folder["libraries"]:
            # 409: a scan is already running (adding the folder queued one), which is fine.
            call("POST", f"{KIND_PREFIX[lib['kind']]}/{lib['id']}/scan", {}, tolerate=(409,))
        by_name[name] = folder
    deadline = time.time() + SCAN_TIMEOUT_S
    while time.time() < deadline:
        status, jobs = request("GET", "/api/jobs")
        active = [j for j in (jobs if status == 200 else []) if j["status"] in ("pending", "running")]
        if not active:
            print("folders: scans finished")
            return by_name
        time.sleep(2)
    sys.exit("folders: the scans did not finish in time")


def obs_put(path: str, body: dict, label: str) -> None:
    status, res = request("PUT", f"/api/observatory/{path}", body)
    if status != 200:
        sys.exit(f"observatory: PUT {path} ({label}) -> {status}: {res}")


def obs_rows(folder: dict, kind: str) -> list[dict]:
    status, rows = request("GET", f"/api/catalogue?folder_id={folder['id']}&kind={kind}")
    if status != 200:
        sys.exit(f"catalogue: {folder['name']} {kind} -> {status}")
    return rows


def obs_warm_thumbnail(library: int, path: str, size: int) -> None:
    q = urllib.parse.quote(path, safe="")
    status, _ = request("GET", f"/api/observatory/thumbnail?library={library}&path={q}&size={size}")
    if status != 200:
        sys.exit(f"observatory: thumbnail {path!r} ({size}) -> {status}")


def obs_warm_peaks(library: int, path: str) -> None:
    """The first request queues the waveform job (202); poll until it is stored (200)."""
    q = urllib.parse.quote(path, safe="")
    for _ in range(120):
        status, _ = request("GET", f"/api/observatory/peaks?library={library}&path={q}")
        if status == 200:
            return
        if status != 202:
            sys.exit(f"observatory: peaks {path!r} -> {status}")
        time.sleep(2)
    sys.exit(f"observatory: peaks for {path!r} were not ready in time")


def obs_user_data(folders: dict[str, dict]) -> None:
    for name, aliases in OBS_ALIASES.items():
        for folder, alias in aliases.items():
            obs_put("aliases", {"library": folders[name]["id"], "folder": folder, "name": alias}, f"alias {folder}")
    for name, covers in OBS_COVERS.items():
        for folder, cover in covers.items():
            obs_put("covers", {"library": folders[name]["id"], "folder": folder, "path": cover}, f"cover {folder}")
    for name, paths in OBS_FAVORITES.items():
        for path in paths:
            obs_put("favorites", {"library": folders[name]["id"], "path": path, "on": True}, f"favorite {path}")
    for name, paths in OBS_UNFAVORITES.items():
        for path in paths:
            obs_put("favorites", {"library": folders[name]["id"], "path": path, "on": False}, f"unfavorite {path}")
    print("observatory: names, covers and favorites written")


def obs_warm(folders: dict[str, dict]) -> None:
    """Decode every thumbnail and waveform the shots show, so captures film finished tiles."""
    thumbs = 0
    library = folders["Library"]
    covers = {c for per in OBS_COVERS.values() for c in per.values()}
    for kind in ("image", "video"):
        for row in obs_rows(library, kind):
            path = row["rel_path"]
            if any(path.startswith(f"{w}/") for w in OBS_THUMB_FOLDERS) or path in covers:
                for size in (240, 480, 960):  # filmstrip and collage, grid tile, hero
                    obs_warm_thumbnail(library["id"], path, size)
                thumbs += 1
    # The search modal's own results: their tiles must be warm too.
    name, term = OBS_SEARCH
    for row in obs_rows(folders[name], "video"):
        if term in row["rel_path"].lower():
            obs_warm_thumbnail(folders[name]["id"], row["rel_path"], 480)
            thumbs += 1
    name, sub = OBS_AUDIO
    audio = [r["rel_path"] for r in obs_rows(folders[name], "audio") if r["rel_path"].startswith(f"{sub}/")]
    for path in audio:
        obs_warm_peaks(folders[name]["id"], path)
    print(f"observatory: {thumbs} thumbnail(s), {len(audio)} waveform(s) warm")


def seed_observatory(folders: dict[str, dict]) -> None:
    obs_user_data(folders)
    obs_warm(folders)


# The Originals shot needs a backup to show: a copy of one clip is added to the library and then
# deleted through the app, which moves it into `_originals/video/` with a record.
ORIGINAL_SOURCE = ("videos/Clips/Sintel Timelapse (15fps).mp4", "Old export.mp4")


def has_demo_original() -> bool:
    status, found = request("GET", "/api/originals?kind=video")
    return status == 200 and bool(found["entries"])


def seed_demo_original_file() -> None:
    root = HERE / "library"
    src = root / ORIGINAL_SOURCE[0]
    dest = src.parent / ORIGINAL_SOURCE[1]
    if root.exists() and src.exists() and not dest.exists() and not has_demo_original():
        shutil.copy2(src, dest)
        print(f"originals: wrote {dest.name}")


# Observatory's Feed is made for phone-shaped video, and the demo has none, so a landscape clip would
# film letterboxed. Three centre-cropped 9:16 cuts of the demo's own open films go in
# library/videos/Vertical/ (never pristine/); skipped if present. Needs ffmpeg on the host.
# (file name, source under library/videos, start second, seconds)
VERTICAL_CLIPS = [
    ("Sintel - Vertical Cut.mp4", "Movies/Sintel (2010).mkv", 48, 20),
    ("Tears of Steel - Vertical Cut.mp4", "Movies/Tears of Steel (2012).mp4", 20, 20),
    ("Big Buck Bunny - Vertical Cut.mp4", "Movies/Big Buck Bunny (2008).mp4", 25, 20),
]
VERTICAL_WANTED = 3


def seed_vertical_clips() -> None:
    root = HERE / "library" / "videos"
    if not root.exists():
        return
    folder = root / "Vertical"
    made = 0
    for name, source, start, seconds in VERTICAL_CLIPS:
        if len(list(folder.glob("*.mp4"))) >= VERTICAL_WANTED:
            break
        src, dest = root / source, folder / name
        if dest.exists() or not src.exists():
            continue
        folder.mkdir(exist_ok=True)
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-ss", str(start), "-i", str(src), "-t", str(seconds),
             "-vf", "crop=ih*9/16:ih,scale=720:1280,setsar=1", "-c:v", "libx264", "-preset", "fast",
             "-crf", "27", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k",
             "-movflags", "+faststart", str(dest)],
            check=True,
        )
        made += 1
    print(f"vertical clips: {made} written")


def seed_demo_original(folders: dict[str, dict]) -> None:
    """Delete the copy through the app so its backup shows on the Originals page."""
    if has_demo_original():
        return
    folder = folders["Library"]
    library = next(lib["id"] for lib in folder["libraries"] if lib["kind"] == "video")
    rows = [r for r in obs_rows(folder, "video") if r["rel_path"].endswith(ORIGINAL_SOURCE[1])]
    if not rows:
        print("originals: the copy is not in the library, skipped")
        return
    status, res = request("DELETE", f"/api/libraries/{library}/cleanup", {"file_ids": [rows[0]["id"]]})
    if status != 204:
        sys.exit(f"originals: delete -> {status}: {res}")
    print("originals: one backup made")


def main() -> None:
    seed_subtitle_files()
    seed_show_fixtures()
    key = read_key()
    wait_healthy()
    # nudenet 640m: the model copied into docs/demo/data/models (default is 320n).
    call("PATCH", "/api/settings", {"tmdb_api_key": key, "theme": "parallax", "nudenet_model": "640m"})
    print("settings: TMDB key set, theme=parallax, nudenet_model=640m")

    seed_demo_original_file()
    seed_vertical_clips()
    folders = seed_folders()
    seed_demo_original(folders)

    call("PUT", "/api/organize/root", {"path": "/work"})
    print("organize: root=/work")
    call("PUT", "/api/audio-controls/root", {"path": "/work/audio-tracks"})
    print("audio controls: root=/work/audio-tracks")

    seed_observatory(folders)

    print("done. Identify folder to pick in the UI: /work/identify-incoming")


if __name__ == "__main__":
    main()
