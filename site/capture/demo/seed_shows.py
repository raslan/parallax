#!/usr/bin/env python3
"""Fill the demo's Custom Shows page with generated shows for the docs screenshots.

    python3 -P site/capture/demo/seed_shows.py          # run on the host, after the demo stack is up

The listings need the network, so the shows are built inside the demo container from generated
videos (a frame of a library clip, a few seconds long) through the app's own filing code. Run
`demo.py reset` first: it recreates /work, and this refuses to add a show twice.
"""

import subprocess
import sys
from pathlib import Path

COMPOSE = Path(__file__).with_name("docker-compose.demo.yml")
BASE = "/work/custom-shows"
CLIP = "/media/videos/Movies/Sintel (2010).mkv"

SHOWS = [
    {
        "name": "Backyard Astronomy",
        "sources": [
            {
                "kind": "playlist", "title": "Observing Nights", "rule": "fixed", "season": 1,
                "videos": [
                    ("Finding the North Star", "2023-03-02"),
                    ("A Beginner's Guide to Binoculars", "2023-03-19"),
                    ("Seeing Jupiter's Moons", "2023-04-08"),
                    ("Why the Moon Looks Bigger", "2023-05-01"),
                    ("Planning a Meteor Shower Night", "2023-08-10"),
                ],
            },
            {
                "kind": "channel", "title": "Night Sky Notes", "rule": "year", "season": 1,
                "shorts": True,
                "videos": [
                    ("Winter Constellations in Ten Minutes", "2024-01-14"),
                    ("Cleaning a Telescope Mirror", "2024-02-21"),
                    ("Photographing Star Trails", "2024-05-30"),
                    ("Orion in the Morning", "2025-01-09"),
                    ("Quick tip: red torch", "2024-03-03", "shorts"),
                    ("Quick tip: dew heater", "2024-06-17", "shorts"),
                ],
            },
        ],
    },
    {
        "name": "Workshop Diaries",
        "sources": [
            {
                "kind": "playlist", "title": "Bench Builds", "rule": "fixed", "season": 1,
                "videos": [
                    ("Sharpening a Hand Plane", "2022-09-04"),
                    ("A Simple Dovetail Box", "2022-10-12"),
                    ("Building a Shop Stool", "2022-11-30"),
                    ("Gluing Up a Panel", "2023-01-22"),
                    ("Finishing with Oil", "2023-03-15"),
                ],
                "missing": ["Gluing Up a Panel"],
                "failed": [("Restoring an Old Chisel", "2023-04-02", "The download did not finish.")],
            },
            {
                "kind": "playlist", "title": "Works in Progress", "rule": "fixed", "season": 2,
                "hold": True,
                "videos": [
                    ("A Walnut Side Table, Part 1", "2023-06-02"),
                    ("A Walnut Side Table, Part 2", "2023-06-19"),
                    ("A Walnut Side Table, Part 3", "2023-07-04"),
                ],
            },
        ],
    },
    {
        "name": "Garden Tour",
        "sources": [
            {
                "kind": "video", "title": "Welcome to the Garden", "rule": "fixed", "season": 1,
                "videos": [("Welcome to the Garden", "2024-04-05")],
            },
            {
                "kind": "playlist", "title": "Seasonal Walks", "rule": "fixed", "season": 2,
                "videos": [
                    ("Spring Walk", "2024-04-20"),
                    ("Summer Walk", "2024-07-14"),
                    ("Autumn Walk", "2024-10-06"),
                ],
            },
        ],
    },
    {"name": "Field Recordings", "sources": []},
]


def host() -> None:
    cmd = ["docker", "compose", "-f", str(COMPOSE), "exec", "-T", "transcoder", "python3", "-", "--inside"]
    subprocess.run(cmd, stdin=open(__file__), check=True)


def make_video(path: str, seconds: int, at: int) -> None:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", str(at), "-i", CLIP, "-frames:v", "1",
         "-vf", "scale=480:-2", path + ".png"],
        check=True,
    )
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-loop", "1", "-framerate", "1", "-i", path + ".png",
         "-f", "lavfi", "-i", "anullsrc=r=8000:cl=mono", "-shortest", "-t", str(seconds),
         "-c:v", "libx264", "-preset", "ultrafast", "-crf", "30", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "8k", path],
        check=True,
    )


def thumb_uri(png: str) -> str:
    import base64

    out = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", png, "-vf", "scale=192:-2", "-f", "mjpeg", "-q:v", "6", "-"],
        check=True, capture_output=True,
    ).stdout
    return "data:image/jpeg;base64," + base64.b64encode(out).decode()


def inside() -> None:
    import os
    import shutil
    import tempfile

    sys.path.insert(0, os.getcwd())
    from app.database import SessionLocal
    from app.models.show import Show, ShowSource, ShowVideo, ShowVideoState
    from app.services import show_files, show_options, show_records, show_seasons  # noqa: F401
    from app.services import show_sync_report

    tmp = tempfile.mkdtemp(prefix="seed-shows-", dir="/work")
    clip_at = 20
    with SessionLocal() as db:
        show_options.set_base_dir(db, BASE)
        db.commit()
        for spec in SHOWS:
            if db.query(Show).filter_by(name=spec["name"]).first():
                print(f"{spec['name']}: already there, skipped")
                continue
            show = Show(
                name=spec["name"], folder=show_options.resolve_folder(db, spec["name"], None),
                episode_order="playlist",
            )
            db.add(show)
            db.flush()
            os.makedirs(show.folder, exist_ok=True)
            for pos, s in enumerate(spec["sources"]):
                src = ShowSource(
                    show_id=show.id, position=pos, kind=s["kind"], title=s["title"],
                    url=f"https://videos.example.test/{s['kind']}/{pos}-{s['title'].replace(' ', '-').lower()}",
                    season_rule=s["rule"], season_number=s["season"],
                    hold_for_review=s.get("hold", False), include_shorts=s.get("shorts", False),
                    first_sync_mode="all",
                )
                src.first_synced_at = __import__("datetime").datetime.now()
                db.add(src)
                db.flush()
                rows = []
                for i, v in enumerate(s["videos"]):
                    title, date = v[0], v[1]
                    section = v[2] if len(v) > 2 else "videos"
                    clip_at += 11
                    file = os.path.join(tmp, f"{show.id}-{pos}-{i}.mkv")
                    make_video(file, 4, clip_at % 70)
                    row = ShowVideo(
                        show_id=show.id, source_id=src.id, video_id=f"demo{show.id}{pos}{i:02d}",
                        title=title, uploader=s["title"], upload_date=date, duration=4.0,
                        thumbnail_url=thumb_uri(file + ".png"), section=section,
                        state=ShowVideoState.DOWNLOADING,
                    )
                    db.add(row)
                    rows.append((row, file))
                db.flush()
                # A channel lists newest first, a playlist in order.
                if s["kind"] == "channel":
                    rows.reverse()
                show_records.assign(db, show, [r for r, _ in rows])
                db.commit()
                for row, file in rows:
                    if s.get("hold"):
                        held = os.path.join(show_files.pending_dir(show.folder), "sync-demo")
                        os.makedirs(held, exist_ok=True)
                        dest = os.path.join(held, os.path.basename(file))
                        shutil.move(file, dest)
                        row.path, row.state = dest, ShowVideoState.HELD
                    else:
                        show_files.file_video(db, show, row, file)
                        row.state = ShowVideoState.FILED
                        if row.title in s.get("missing", []):
                            os.remove(row.path)
                            row.state = ShowVideoState.MISSING
                    db.commit()
                for title, date, error in s.get("failed", []):
                    db.add(ShowVideo(
                        show_id=show.id, source_id=src.id, video_id=f"demofail{show.id}{pos}",
                        title=title, uploader=s["title"], upload_date=date, duration=4.0,
                        state=ShowVideoState.FAILED, last_error=error,
                    ))
                db.commit()
            show.last_synced_at = __import__("datetime").datetime.now()
            if any(s.get("failed") for s in spec["sources"]):
                ids = [i for (i,) in db.query(ShowVideo.id).filter_by(show_id=show.id)]
                show_sync_report.close_summary(db, show, ids, [])
            db.commit()
            print(f"{spec['name']}: {len(spec['sources'])} source(s) seeded")
    shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    inside() if "--inside" in sys.argv else host()
