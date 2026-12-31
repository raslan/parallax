"""Ready-made media files; `make.sh` lists what is in each and rebuilds them."""

import shutil
from pathlib import Path

FOLDER = Path(__file__).parent


def sample(name: str, to) -> str:
    """A copy of the sample at `to`, for a test to change."""
    shutil.copyfile(FOLDER / name, to)
    return str(to)
