import os
import tempfile

# One thread for numpy: a pool per pytest worker spins on every core and is slower on small arrays.
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

_worker = os.environ.get("PYTEST_XDIST_WORKER")
if _worker:
    os.environ["DATA_DIR"] = os.path.join(os.environ.get("DATA_DIR") or tempfile.mkdtemp(), _worker)
    os.makedirs(os.environ["DATA_DIR"], exist_ok=True)
