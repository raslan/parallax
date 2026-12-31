"""Measuring what an ffmpeg command holds in memory, for the tests that combine audio tracks."""

import re
import subprocess

SHORT, LONG = 20, 300


def uneven_tracks(path, seconds):
    """A video of `seconds` with a silent track as long as it and one of 2 seconds."""
    args = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=s=64x64:r=1:d={seconds}"]
    for length in (seconds, 2):
        # Silence takes the same room as sound once decoded, and a tone is slow to encode as AAC.
        args += ["-f", "lavfi", "-t", str(length), "-i", "anullsrc=r=48000:cl=stereo"]
    maps = ["-map", "0", "-map", "1", "-map", "2"]
    subprocess.run([*args, *maps, "-c:v", "libx264", "-c:a", "flac", str(path)], check=True)
    return str(path)


def reporting_memory(cmd):
    """`cmd` (ffmpeg and its arguments) made to report its peak memory for `peak_memory`."""
    # Linux starts a process's peak at its parent's, and a pytest worker's own passes 600 MB. The
    # shell is a small parent, as long as `exit` after the command keeps it from becoming ffmpeg.
    return ["sh", "-c", '"$@"; exit $?', "sh", cmd[0], "-benchmark", *cmd[1:]]


def peak_memory(log):
    """The peak memory in KiB of a finished `reporting_memory` command, from its error output."""
    return int(re.findall(r"maxrss=(\d+)", log)[-1])


def assert_length_costs_no_memory(short, long):
    """`short` and `long`: the peaks for videos of SHORT and LONG seconds. A graph that buffers
    the mix holds over 200 MB more for the long one."""
    assert long - short < 50_000, f"{short} KiB for {SHORT} s, {long} KiB for {LONG} s"
