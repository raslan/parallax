"""Which language an audio track is spoken in, by Whisper tiny. It only suggests."""

import logging
import threading

from babelfish import Language, LanguageConvertError

from app.services import _language_impl, audio_sample, translate_packs
from app.services.audio_mix import normalize_language
from app.services.worker_common import WorkerPool

logger = logging.getLogger(__name__)

_WINDOW, _FROM = 30, 0.3
_RATE = 16000
_TIMEOUT = 60
# One at a time: there is one model process, and each turn is an ffmpeg run and the model.
_SLOTS = threading.BoundedSemaphore(1)
_pool = WorkerPool(idle_timeout=120.0)
# Whisper's name for Javanese is not an ISO 639-1 code.
_NOT_ISO = {"jw": "jv"}


class DetectError(Exception):
    """The model could not run."""


def language_code(whisper: str) -> str:
    """Whisper's language name as an ISO 639-2 /B code (/T or 639-3 where there is no other)."""
    code = _NOT_ISO.get(whisper, whisper)
    language = Language.fromalpha2(code) if len(code) == 2 else Language(code)
    try:
        return normalize_language(language.alpha3b)
    except LanguageConvertError:
        return language.alpha3


def detect(
    path: str, ordinal: int, gone: audio_sample.Gone = lambda: False
) -> tuple[str | None, float]:
    """The language spoken on audio track `ordinal` of `path` and the model's confidence, heard
    over 30 seconds from 30% in (a shorter file whole). `(None, 0.0)` when nobody speaks there.

    Blocking. Raises `audio_sample.SampleError` for a track that cannot be read."""
    model_dir = translate_packs.pack_dir(translate_packs.language_model())
    with audio_sample.slot(_SLOTS, gone):
        if gone():
            raise audio_sample.SampleCancelled("Detection was cancelled")
        duration, tracks = audio_sample.probe(path, gone)
        if not 0 <= ordinal < tracks:
            raise audio_sample.SampleError(f"There is no track {ordinal + 1} in this file")
        start = duration * _FROM if duration > _WINDOW else 0.0
        cmd = ["ffmpeg", "-v", "error", "-nostdin", "-ss", f"{start:.3f}", "-t", str(_WINDOW)]
        cmd += ["-i", path, "-map", f"0:a:{ordinal}", "-vn", "-ac", "1", "-ar", str(_RATE)]
        audio = audio_sample.run([*cmd, "-f", "f32le", "pipe:1"], gone, _TIMEOUT)[0]
        try:
            whisper, confidence = _pool.submit(_language_impl.detect, model_dir, audio)
        except Exception as exc:
            logger.exception("language detection failed")
            raise DetectError(
                "The language model could not run. Remove it in Settings → AI Models and "
                "install it again"
            ) from exc
    if whisper is None:
        return None, 0.0
    return language_code(whisper), confidence
