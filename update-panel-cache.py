"""Regenerate the service-worker asset revision table before publishing static files."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent
SKIP = {"panel-sw.js", "panel-cache-version.js"}
STATIC = {".html", ".js", ".css", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".ico",
          ".mp3", ".woff", ".woff2", ".gif", ".avif", ".mjs"}


def main():
    files = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
    versions = {}
    for name in sorted(set(files) | {"panel-cache-register.js"}):
        path = ROOT / name
        if name not in SKIP and path.suffix.lower() in STATIC and path.is_file():
            versions[name] = sha256(path.read_bytes()).hexdigest()[:20]
    encoded = json.dumps(versions, ensure_ascii=True, indent=2)
    version = sha256((ROOT / "panel-sw.js").read_bytes() + encoded.encode()).hexdigest()[:20]
    (ROOT / "panel-cache-version.js").write_text(
        "const PANEL_CACHE_VERSION = " + json.dumps(version) + ";\n"
        "const PANEL_STATIC = " + encoded + ";\n", encoding="utf-8")


if __name__ == "__main__":
    main()
