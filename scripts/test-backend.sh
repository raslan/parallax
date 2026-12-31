#!/bin/sh
# Runs backend tests in the image's own environment:  scripts/test-backend.sh [fast|media|heavy|all] [pytest arguments]
#   fast   no other program, no app start (every commit)
#   media  ffmpeg, exiftool and mkvtoolnix, then the real AI models
#   heavy  the whole app, other programs and real waiting
#   all    fast, media and heavy in one run, then the real AI models
# TEST_IMAGE uses an image that is already built.
set -e
cd "$(dirname "$0")/.."
suite="${1:-fast}"
[ $# -gt 0 ] && shift

models=no
case "$suite" in
  fast) pick="not media and not heavy and not real_models" ;;
  media) pick="media and not real_models" models=yes ;;
  heavy) pick="heavy and not media and not real_models" ;;
  all) pick="not real_models" models=yes ;;
  *) echo "usage: scripts/test-backend.sh [fast|media|heavy|all] [pytest arguments]" >&2; exit 2 ;;
esac

image="${TEST_IMAGE:-parallax-tests}"
[ -n "$TEST_IMAGE" ] || docker build -q --target test -t "$image" . >/dev/null

# Temp files in memory: SQLite waits for the disk otherwise. Not as root, which ignores the file
# permissions some tests rely on.
run() {
  docker run --rm --user "$(id -u):$(id -g)" --tmpfs /tmp:exec -e HOME=/tmp -e DATA_DIR=/tmp/px-data \
    -v "$PWD":/repo -w /repo/backend --entrypoint python3.12 "$image" -m pytest -p no:cacheprovider -q "$@"
}

case " $* " in
  *" tests/"*) run -m "$pick" "$@" ;; # named files only, in one process
  *) run -n auto -m "$pick" "$@" tests ;;
esac
[ "$models" = no ] || [ $# -gt 0 ] || run -m real_models tests
