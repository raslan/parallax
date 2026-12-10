# Build the image:
#   docker build -t parallax .
ARG APP_VERSION=dev
# jellyfin-ffmpeg replaces the stock ffmpeg the Debian base would otherwise
# pull in. NVENC/NVDEC and VA-API hardware transcode work purely through
# runtime device passthrough (nvidia-container-toolkit's `video` capability,
# or a plain /dev/dri mount) — neither needs the CUDA or ROCm toolkit baked
# into the image itself. jellyfin-ffmpeg8 tracks a current ffmpeg release and
# includes chromaprint (needed for audio_fingerprint.py), vaapi, and
# nvenc/nvdec in one package.
ARG JELLYFIN_FFMPEG_VERSION=8.1.2-4
# The .deb suite suffix must match python:3.12-slim's actual Debian codename
# (currently trixie) — a mismatch fails apt with an unsatisfiable dependency
# (e.g. the jammy build's libvpx7 requirement doesn't resolve on trixie).
ARG JELLYFIN_FFMPEG_SUITE=trixie
ARG JELLYFIN_FFMPEG_DEB=jellyfin-ffmpeg8_${JELLYFIN_FFMPEG_VERSION}-${JELLYFIN_FFMPEG_SUITE}_amd64.deb

# Stage 1: build the React frontend
# The base images are pinned by digest, so a build is the same bytes next month. Dependabot
# (.github/dependabot.yml) proposes the new digest when a tag moves.
FROM node:20-alpine@sha256:fb4cd12c85ee03686f6af5362a0b0d56d50c58a04632e6c0fb8363f609372293 AS frontend-builder
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ARG APP_VERSION=dev
RUN VITE_APP_VERSION=$APP_VERSION npm run build

# Stage 2: runtime base — CPU-only Python, jellyfin-ffmpeg for hw transcode
FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS base
ARG JELLYFIN_FFMPEG_VERSION
ARG JELLYFIN_FFMPEG_DEB
# libvulkan1 + libegl1 + libx11-6 + libxext6: the Vulkan loader and the libraries NVIDIA's Vulkan
# driver (injected by the container toolkit) loads at init. Without libegl1 the driver refuses to
# start (`vkCreateInstance failed -9`) and image upscaling silently falls back to the CPU.
RUN apt-get update && \
    apt-get install -y --no-install-recommends unar curl libvulkan1 libegl1 libx11-6 libxext6 libimage-exiftool-perl mkvtoolnix && \
    curl -fL -o /tmp/jellyfin-ffmpeg.deb \
      "https://github.com/jellyfin/jellyfin-ffmpeg/releases/download/v${JELLYFIN_FFMPEG_VERSION}/${JELLYFIN_FFMPEG_DEB}" && \
    apt-get install -y --no-install-recommends /tmp/jellyfin-ffmpeg.deb && \
    rm /tmp/jellyfin-ffmpeg.deb && \
    ln -sf /usr/lib/jellyfin-ffmpeg/ffmpeg /usr/local/bin/ffmpeg && \
    ln -sf /usr/lib/jellyfin-ffmpeg/ffprobe /usr/local/bin/ffprobe && \
    apt-get purge -y curl && \
    apt-get autoremove -y && \
    rm -rf /var/lib/apt/lists/*

# NVIDIA Vulkan ICD manifest. The container toolkit injects libGLX_nvidia.so.0 but can only inject
# nvidia_icd.json if the host has one; some hosts (TrueNAS SCALE) ship the lib without it, so the
# loader finds no driver (`vkCreateInstance failed -9`). Shipping the manifest here is harmless
# elsewhere: a host-injected one overrides it, and with no NVIDIA lib the loader skips this ICD.
RUN mkdir -p /usr/share/vulkan/icd.d && \
    printf '%s\n' \
      '{' \
      '  "file_format_version": "1.0.0",' \
      '  "ICD": {' \
      '    "library_path": "libGLX_nvidia.so.0",' \
      '    "api_version": "1.3.277"' \
      '  }' \
      '}' > /usr/share/vulkan/icd.d/nvidia_icd.json

WORKDIR /app

COPY backend/requirements.txt ./
RUN python3.12 -m pip install --no-cache-dir -r requirements.txt

COPY backend/ ./

# Copy built frontend so FastAPI can serve it as static files
COPY --from=frontend-builder /frontend/dist ./static

RUN mkdir -p /app/data

EXPOSE 7899

# The image has no USER line on purpose: it runs as root unless the run command sets `user:` (the
# compose file shows how). Switching the default would leave existing `./data` folders and NAS media
# mounts unwritable after an upgrade. Anyone who wants less than root sets `user: "<uid>:<gid>"`.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["python3.12", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:7899/api/health', timeout=4)"]

CMD ["python3.12", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7899"]
