"""Tokyo seat CLI with a Tokyo-specific default configuration."""
import runpy
from pathlib import Path
import sys


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    core = runpy.run_path(str(here.parent / "receipt.py"))
    sys.exit(core["main"](default_config=here / "submit.json"))
