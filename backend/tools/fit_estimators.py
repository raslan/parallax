"""Fit the Compression Estimators tier of the Compress size estimate on a folder of real clips.

    cd backend && python3 -m tools.fit_estimators <clips folder> [--cq 35] [--preset p5]

For every clip it takes the windows `app.services.estimators` reads (the whole file when short),
cuts each with a stream copy, measures the source (video bytes, mean quantizer, packet share),
re-encodes the cut video-only with HEVC NVENC at the anchor setting and records
`ln(output bytes / source bytes)`. Per source codec it then fits

    ln(ratio) = b0 + b1·ln(density) + b2·QP + b3·ln(duration) + b4·ln(packet share)

by ridge regression on standardised features (lambda 0.3), scores it leave-one-out (median error
and the share of files whose grow-or-shrink direction is right), and prints a table to paste into
`frontend/src/lib/estimatorFit.ts`. Clips are named by number in the output, never by path. Fit on
many clips of each kind (short web clips, films, anime) and read the per-codec scores before
trusting a row: a fit made on generated test patterns only says how those compress.
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile

import numpy as np

from app.services import estimators

LAMBDA = 0.3
MIN_CLIPS = 8
FEATURES = ("ln density", "QP", "ln duration", "ln packet share")


def ridge_fit(x: np.ndarray, y: np.ndarray, lam: float = LAMBDA) -> np.ndarray:
    """Coefficients `[b0, b1..bn]` in the original feature units, from ridge regression on
    standardised features (the intercept is not penalised)."""
    mean, scale = x.mean(axis=0), x.std(axis=0)
    scale[scale == 0] = 1.0
    z = (x - mean) / scale
    gram = z.T @ z + lam * np.eye(z.shape[1])
    slope = np.linalg.solve(gram, z.T @ (y - y.mean()))
    raw = slope / scale
    return np.concatenate([[y.mean() - raw @ mean], raw])


def predict(b: np.ndarray, x: np.ndarray) -> np.ndarray:
    return b[0] + x @ b[1:]


def leave_one_out(x: np.ndarray, y: np.ndarray) -> tuple[float, float]:
    """(median absolute percentage error of the ratio, share with the right direction)."""
    errors, right = [], 0
    for i in range(len(y)):
        keep = np.arange(len(y)) != i
        guess = predict(ridge_fit(x[keep], y[keep]), x[i : i + 1])[0]
        errors.append(abs(np.exp(guess) - np.exp(y[i])) / np.exp(y[i]))
        right += (guess < 0) == (y[i] < 0)
    return float(np.median(errors)), right / len(y)


def table_row(codec: str, x: np.ndarray, b: np.ndarray) -> str:
    ranges = {
        "density": (np.exp(x[:, 0].min()), np.exp(x[:, 0].max())),
        "qp": (x[:, 1].min(), x[:, 1].max()),
    }
    coefficients = ", ".join(f"{v:.5f}" for v in b)
    return (
        f'  {codec}: {{ b: [{coefficients}], range: {{ density: [{ranges["density"][0]:.6f}, '
        f'{ranges["density"][1]:.6f}], qp: [{ranges["qp"][0]:.1f}, {ranges["qp"][1]:.1f}] }} }},'
    )


def _run(cmd: list[str]) -> str:
    return subprocess.run(cmd, capture_output=True, text=True, check=True).stdout


def _video_bytes(path: str) -> int:
    out = _run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "packet=size",
            "-of",
            "csv=p=0",
            path,
        ]
    )
    return sum(int(p) for p in out.split() if p.strip().rstrip(",").isdigit())


def _probe(path: str) -> dict:
    out = _run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name,width,height,r_frame_rate,bit_rate:format=duration,bit_rate",
            "-of",
            "json",
            path,
        ]
    )
    data = json.loads(out)
    stream = data["streams"][0]
    num, _, den = stream.get("r_frame_rate", "0/1").partition("/")
    return {
        "codec": stream["codec_name"],
        "width": int(stream["width"]),
        "height": int(stream["height"]),
        "fps": float(num) / float(den or 1) if float(den or 1) else 0.0,
        "duration": float(data["format"]["duration"]),
        "bitrate": float(stream.get("bit_rate") or data["format"].get("bit_rate") or 0),
    }


def measure_clip(
    path: str, work: str, cq: int, preset: str
) -> tuple[str, list[float], float] | None:
    """(codec, [ln density, QP, ln duration, ln packet share], ln ratio) of one clip, or None."""
    info = _probe(path)
    density = info["bitrate"] / (info["width"] * info["height"] * (info["fps"] or 25))
    qps, shares, ratios = [], [], []
    for n, start in enumerate(estimators._windows(info["duration"])):
        cut = os.path.join(work, f"cut{n}.mkv")
        seek = ["-ss", f"{start:.2f}", "-t", str(estimators.WINDOW_S)] if start is not None else []
        subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-y",
                *seek,
                "-i",
                path,
                "-map",
                "0:v:0",
                "-c",
                "copy",
                cut,
            ],
            check=True,
        )
        out = os.path.join(work, f"out{n}.mkv")
        subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-y",
                "-i",
                cut,
                "-map",
                "0:v:0",
                "-an",
                "-sn",
                "-dn",
                "-c:v",
                "hevc_nvenc",
                "-rc:v",
                "vbr",
                "-cq:v",
                str(cq),
                "-preset",
                preset,
                out,
            ],
            check=True,
        )
        source, result = _video_bytes(cut), _video_bytes(out)
        qp = estimators._qp(cut, info["codec"], None)
        share = estimators._packet_share(cut, info["width"], info["height"], None)
        if not source or not result or qp is None or not share:
            return None
        qps.append(qp)
        shares.append(share)
        ratios.append(np.log(result / source))
    features = [
        np.log(density),
        float(np.mean(qps)),
        np.log(info["duration"]),
        np.log(np.mean(shares)),
    ]
    return info["codec"], features, float(np.mean(ratios))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("folder")
    parser.add_argument("--cq", type=int, default=35)
    parser.add_argument("--preset", default="p5")
    args = parser.parse_args(argv)
    rows: dict[str, list[tuple[list[float], float]]] = {}
    clips = sorted(os.path.join(d, f) for d, _, files in os.walk(args.folder) for f in files)
    for number, path in enumerate(clips, 1):
        with tempfile.TemporaryDirectory() as work:
            try:
                made = measure_clip(path, work, args.cq, args.preset)
            except (OSError, subprocess.CalledProcessError, KeyError, ValueError):
                made = None
        print(f"clip {number}/{len(clips)}: {'ok' if made else 'skipped'}", file=sys.stderr)
        if made:
            rows.setdefault(made[0], []).append((made[1], made[2]))
    print("export const ESTIMATOR_FIT: Record<string, EstimatorFit | undefined> = {")
    for codec, items in sorted(rows.items()):
        x, y = np.array([f for f, _ in items]), np.array([r for _, r in items])
        if len(items) < MIN_CLIPS:
            print(f"  // {codec}: {len(items)} clips, too few to fit (need {MIN_CLIPS})")
            continue
        error, direction = leave_one_out(x, y)
        print(
            f"  // {codec}: {len(items)} clips, leave-one-out median error {error:.0%}, "
            f"direction {direction:.0%}"
        )
        print(table_row(codec, x, ridge_fit(x, y)))
    print("};")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
