"""Re-encoding damaged audio with silence where it cannot be decoded: what Compress, Toolbox and
Audio Toolbox add to their ffmpeg commands for "Repair audio"."""

import re

# Without min_hard_comp aresample leaves holes under 0.1 s open, and everything after one plays
# that much early.
FILL_HOLES = "aresample=async=1:min_hard_comp=0.01"
# The same, with a hole at the very start filled too. It cuts sound placed before 0.
REPAIR_FILTER = f"{FILL_HOLES}:first_pts=0"
# Goes before the `-i`. Garbage can decode to another sample rate or layout, and ffmpeg would then
# restart the filter above, which fills from 0 again and doubles the track's length.
REPAIR_INPUT = ("-drop_changed:a", "1")

_DROPPED = re.compile(r"Total changed input frames dropped : (\d+)")
_BAD_PACKET = "[aist#"


def lost_to_format_change(log_path: str) -> str | None:
    """Why a finished repair must not be kept, from ffmpeg's log. `REPAIR_INPUT` also drops good
    audio when a track really changes format partway, or when its first frame was garbage: more
    frames are then dropped than packets were bad."""
    dropped = bad = 0
    with open(log_path, errors="replace") as log:
        for line in log:
            if found := _DROPPED.search(line):
                dropped += int(found[1])
            bad += line.startswith(_BAD_PACKET)
    if dropped > bad:
        return "The audio changes format partway through, so it could not be repaired"
    return None
