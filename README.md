# Parallax

**The Swiss Army knife for your media library.** Parallax is a free, open source toolkit that sits alongside your media player and looks after the files behind it. It runs in Docker on your own machine and you use it from a web browser.

![Parallax: the Swiss Army knife for your media library, next to a screenshot of the Files page](site/public/og.png)

**[Documentation](https://parallax.raslan.dev/docs)** · **[Website](https://parallax.raslan.dev)** · [Changelog](CHANGELOG.md)

## What it does

- **Compress** videos and music so they take up much less space, with no quality loss you would notice. It uses your graphics card when it has one.
- **Find duplicates** of the same video, photo or song, even under different names, and keep the best one.
- **Clean up** a library by filtering for the files that match rules you set, like very short, tiny or old, and clearing them out together.
- **Identify** badly named files and rename them so Plex, Jellyfin and Kodi recognise them, with artwork and metadata for shows that are not on TMDB.
- **Organize** any folder by hand: see what is in it, group the files, then move, rename or delete them.
- **Fix problem files**: trim the ends, even out the volume, fix one-sided sound, turn a sideways clip upright, or splice several videos into one.
- **Handle subtitles**: find them for videos that have none and check them against the video before saving, translate them or generate them from the audio, all offline, and re-time the ones that are out of sync.
- **Work with pictures** too: shrink them, turn HEIC and AVIF into JPEG, upscale them, and review a collection for images you may not want in it.
- **Build your own shows** out of YouTube channels, playlists and single videos. Parallax files them into seasons, numbers the episodes, writes the info files and artwork Plex, Jellyfin and Kodi read, and picks up what is new on later checks. You decide the order, and it never reshuffles a show on its own.
- **Keep the originals.** Every change keeps a backup first, so you can put anything back with one click.
- **Look at it all in Observatory**, a second part of Parallax, with its own look, for browsing photos and videos and listening to recordings. See below.

It also has a Home page that shows how much space it has saved you, a Jobs page for everything running in the background, a built-in player, a command palette (⌘K or Ctrl+K), and sixteen colour themes. Everything sits behind one private account that you create the first time you open it. Every feature has its own page in the [documentation](https://parallax.raslan.dev/docs).

## Observatory

Parallax has a twin. Observatory is an app of its own, with its own look, that orbits Parallax: it is built on the same core, ships in the same container, and shares your sign-in and theme. A pill in the top right of each one takes you straight to the other.

Parallax is where you look after your files. Observatory is where you enjoy them. Photos, videos and recordings live side by side in one place, so you don't need a photo app for one and a podcast app for the other. And because it only ever reads your folders, it can't move, rename or delete anything, so you can browse without a worry.

![Observatory's Library page: every photo and video in one grid, newest first](site/public/media/observatory/library/all.webp)

- **Library** shows every photo and video at once, newest first, so you can see what is new without opening folder after folder.
- **Folders** browses by folder. Give a folder a friendly name or a cover, and open any photo or video in a full-screen viewer. Zoom in with a pinch, the wheel or a double tap, and Live Photos play.
- **Feed** turns a folder of videos into one endless scroll. Open a video and keep going, with nothing between you and the next clip.
- **Audio** plays your recordings with a waveform you can click to jump around, speed and volume controls with a boost for quiet recordings, repeat, a full-screen player, and lock-screen and media-key controls. It keeps going while you browse.
- **Search, filters and favorites** help you find one file, narrow a folder, or star the things you like.
- **Install it** to your phone's home screen and it opens like an app of its own.

![Observatory's Audio player, with a waveform, playback speed and volume](site/public/media/observatory/audio/player.webp)

Observatory shows the libraries you add in Parallax's Settings, so a folder is added and scanned once and both sides use it. Start with the [Observatory guide](https://parallax.raslan.dev/docs/observatory).

## Install

Make a folder, save this as `docker-compose.yml` inside it, and run `docker compose up -d`:

```yaml
services:
  parallax:
    image: ghcr.io/raslan/parallax:latest
    container_name: parallax
    ports:
      - "7899:7899"
    volumes:
      - ./data:/app/data # Parallax's own database and thumbnails
      - /mnt/media:/media # your media; add as many mounts as you like
    environment:
      - DATA_DIR=/app/data
    user: "1000:1000" # match your host user; run `id` to check
    restart: unless-stopped
```

Then open [http://localhost:7899](http://localhost:7899). The first visit asks you to create the one admin account, so open it before you share the address. Parallax needs write access to your media folders, because it saves backups, compressed copies and subtitles next to your files.

- **Another port:** change the left number of the `ports` line, for example `"8080:7899"`.
- **Windows:** install [Docker Desktop](https://www.docker.com/products/docker-desktop/) first and leave it running.
- **Graphics card:** add your GPU to the service for faster compression. Parallax works without one, just more slowly. The steps for NVIDIA and AMD are in [Hardware acceleration](https://parallax.raslan.dev/docs/advanced/hardware-acceleration).
- **Versions:** `latest` is the newest release. A version such as `5.0` stays on that line and picks up small fixes. `nightly` is unfinished work from `develop` and can be broken, so keep it away from a library you care about.

More detail, including your first scan, is in the [install guide](https://parallax.raslan.dev/docs/getting-started/install).

## Build from source

```bash
git clone https://github.com/raslan/parallax.git
cd parallax
docker build -t parallax .
```

Use `parallax` in place of the `ghcr.io/...` image in the compose file above. When you iterate locally, always run `docker compose up --build`: a plain restart will not pick up your changes.

## Local development

To run the code and its tests outside Docker, you need these installed on your machine. How you install them depends on your system.

**Programs** (the backend runs them, and its tests run them for real):

- **Python 3.12** and **Node.js 20**, matching the Docker image.
- **ffmpeg** with its companion **ffprobe**, built with chromaprint (the Docker image uses jellyfin-ffmpeg).
- **ExifTool**, which reads and writes the tags inside images.
- **MKVToolNix** (its `mkvpropedit` tool), which edits tags in mkv and webm files.

**Python packages** are listed in `backend/requirements.txt` (the app) and `backend/requirements-dev.txt` (pytest and ruff). They include `mutagen` for music tags and `ncnn` for upscaling. A virtual environment keeps them out of your system Python:

```bash
cd backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt -r requirements-dev.txt
.venv/bin/python -m pytest tests -q
```

**Frontend**: `npm install` in `frontend/`, then `npm run dev` for the dev server (it proxies `/api` to a backend on port 7899), `npm test` for the tests, and `npm run lint` for lint.

A test that needs one of the programs above fails or is skipped when it is missing, so install all of them for a clean run.

## Built with

Python and FastAPI on the back, React and Tailwind on the front, ffmpeg underneath, all in one Docker image. Credits for every project and licence Parallax builds on are in the app under Settings, then Credits.

## Licence

Parallax is free and open source, released under the [GPL-3.0](LICENSE).
