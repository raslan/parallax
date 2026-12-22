"""Runs inside the language detection worker process, so the app never imports faster-whisper."""

from typing import Any, cast


def detect(model_dir: str, audio: bytes) -> tuple[str | None, float]:
    """Whisper's code for the speech in raw 16 kHz mono float32 `audio`, and how sure it is."""
    import numpy as np
    from faster_whisper.vad import get_speech_timestamps

    from app.services import _whisper_impl

    samples = np.frombuffer(audio, dtype=np.float32)
    # Whisper names a language even for silence or music, so ask only when someone is speaking.
    if not samples.size or not get_speech_timestamps(samples):
        return None, 0.0
    model = cast(Any, _whisper_impl._load(model_dir, "cpu", 0))
    language, probability, _ = model.detect_language(samples, vad_filter=True)
    return language, float(probability)
