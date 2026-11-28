import pytest

from app.services import translate_packs as tp
from app.services import translator as tr

PACK = {"lang": "xx", "target_token": ">>xx<<"}


class FakePool:
    def __init__(self):
        self.batches = []

    def submit_cancellable(self, fn, pack_dir, token, texts, beam, device, index, *, is_cancelled):
        self.batches.append(list(texts))
        return [t.upper() for t in texts]

    def release(self):
        pass


@pytest.fixture
def pool(monkeypatch, tmp_path):
    p = FakePool()
    monkeypatch.setattr(tr, "_pool_for", lambda device, index: p)
    monkeypatch.setattr(tp, "PACKS_DIR", str(tmp_path))
    return p


def test_order_is_kept_blank_cues_skipped_and_batches_are_32(pool):
    texts = [f"line {i}" for i in range(70)] + ["", "  "]
    out = tr.translate_texts(PACK, texts, lambda: False)
    assert out[:70] == [t.upper() for t in texts[:70]]
    assert out[70:] == ["", ""]
    assert [len(b) for b in pool.batches] == [32, 32, 6]


def test_progress_counts_translated_lines(pool):
    seen = []
    tr.translate_texts(
        PACK, ["a", "b", ""], lambda: False, on_progress=lambda d, t: seen.append((d, t))
    )
    assert seen == [(2, 2)]


def test_cancel_lands_between_batches(pool):
    calls = {"n": 0}

    def cancelled():
        calls["n"] += 1
        return calls["n"] > 1  # lets the first batch through (the fake pool never polls)

    with pytest.raises(tr.TranslationCancelled):
        tr.translate_texts(PACK, [f"t{i}" for i in range(100)], cancelled)
    assert len(pool.batches) == 1


def test_a_terminated_worker_becomes_a_cancel(monkeypatch, tmp_path):
    from app.services.worker_common import WorkerCancelled

    class Dying(FakePool):
        def submit_cancellable(self, *a, **k):
            raise WorkerCancelled()

    monkeypatch.setattr(tr, "_pool_for", lambda device, index: Dying())
    monkeypatch.setattr(tp, "PACKS_DIR", str(tmp_path))
    with pytest.raises(tr.TranslationCancelled):
        tr.translate_texts(PACK, ["a"], lambda: False)


def test_a_pack_without_a_language_token_sends_none():
    """The single-target models (en-de, en-fr ...) take no >>xx<< token."""
    from app.services import _translate_impl as impl

    class FakeSp:
        def unk_id(self):
            return 0

        def encode(self, text, out_type=str):
            return [1] if out_type is int else text.split()

        def decode(self, tokens):
            return " ".join(tokens)

    class Result:
        hypotheses = [["hallo"]]

    class FakeTranslator:
        def translate_batch(self, batch, **kw):
            FakeTranslator.seen = batch
            return [Result() for _ in batch]

    impl._models[("/x", "cpu", 0)] = (FakeTranslator(), FakeSp(), FakeSp())
    try:
        impl.translate_batch("/x", None, ["hello there"])
        assert FakeTranslator.seen == [["hello", "there", "</s>"]]
        impl.translate_batch("/x", ">>por<<", ["hello"])
        assert FakeTranslator.seen == [[">>por<<", "hello", "</s>"]]
    finally:
        impl._models.pop(("/x", "cpu", 0), None)
