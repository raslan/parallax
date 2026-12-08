import os
import tempfile

_worker = os.environ.get("PYTEST_XDIST_WORKER")
if _worker:
    os.environ["DATA_DIR"] = os.path.join(os.environ.get("DATA_DIR") or tempfile.mkdtemp(), _worker)
    os.makedirs(os.environ["DATA_DIR"], exist_ok=True)
