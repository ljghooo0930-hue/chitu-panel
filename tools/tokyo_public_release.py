"""Tokyo publishing entry point. Uses an isolated index and a fast-forward push."""
from datetime import datetime
from hashlib import sha256
import json
import re
import os
import signal
from fcntl import LOCK_EX, LOCK_NB, flock
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path("/root/chitu-panel")
BASE = "refs/chitu-public-release/base"


def git(*args, data=None, index=None, check=True):
    env = dict(os.environ)
    if index is not None:
        env["GIT_INDEX_FILE"] = str(index)
    return subprocess.run(
        ["git", "-c", "user.name=Chitu public feed", "-c",
         "user.email=chitu-public-feed@localhost", *args], cwd=ROOT,
        input=data, stdout=subprocess.PIPE, env=env, check=check, timeout=12,
    )


def read_release():
    def input_timeout(*_):
        raise TimeoutError("publisher did not send a complete record within 12 seconds")

    signal.signal(signal.SIGALRM, input_timeout)
    signal.alarm(12)
    try:
        return json.loads(sys.stdin.buffer.readline())
    finally:
        signal.alarm(0)


def main():
    release = read_release()
    with (ROOT / ".git" / "chitu-public-release.lock").open("a") as lock:
        flock(lock, LOCK_EX | LOCK_NB)
        publish_release(release)


def publish_release(release):
    renderer_only = set(release) == {"renderer"}
    if "renderer" in release and "SSH_ORIGINAL_COMMAND" in os.environ:
        raise ValueError("the minute account can only publish data")
    if renderer_only:
        files = {"panel-ledger.js": release["renderer"].encode()}
    else:
        files = public_files(release)
    if "sweep_rows" in release:
        with (ROOT / ".git" / "ledger-sweep.lock").open("a") as lock:
            flock(lock, LOCK_EX | LOCK_NB)
            publish(files, release.get("meta"))
            store_sweep_rows(release["sweep_rows"])
    else:
        publish(files, release.get("meta"))


def store_sweep_rows(rows):
    # Keep executor records out of the worktree and project only public fields.
    for row in rows:
        if not re.fullmatch(r"ledger-[1-9][0-9]*", row["id"]):
            raise ValueError("invalid sweep id")
        datetime.strptime(row["at"], "%Y-%m-%d %H:%M:%S")
        count = row["count"]
        if type(count) is not int or count < 1 or set(row) != {"id", "at", "count", "title"}:
            raise ValueError("invalid sweep record")
        if row["title"] != f"清出 {count} 件":
            raise ValueError("invalid sweep title")
    directory = ROOT / ".git"
    fd, filename = tempfile.mkstemp(dir=directory, prefix=".ledger-sweep-")
    pending = Path(filename)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as tmp:
            for row in rows:
                tmp.write(json.dumps(row, ensure_ascii=False) + "\n")
        pending.replace(directory / "ledger-sweep-log.jsonl")
    finally:
        pending.unlink(missing_ok=True)


def public_files(release):
    feed, meta = release["feed"], release["meta"]
    if feed["as_of"] != meta["as_of"] or meta["window_seconds"] != 300:
        raise ValueError("inconsistent batch")
    if not all(all(type(value) is bool for value in row["evidence"].values())
               for row in feed["tickets"]):
        raise ValueError("non-boolean evidence")
    if any(row["withdraw_reason"] is not None for row in feed["history"]):
        raise ValueError("withdrawal reason in release")
    files = {name: (json.dumps(value, ensure_ascii=False, indent=1) + "\n").encode()
             for name, value in (("panel-feed.json", feed), ("panel-feed-meta.json", meta))}
    if "renderer" in release:
        files["panel-ledger.js"] = release["renderer"].encode()
    return files


def renderer_files(parent, renderer):
    court = git("show", parent + ":court.html").stdout
    court, changed = re.subn(
        rb"(panel-ledger\.js\?v=)[0-9a-f]+",
        lambda match: match[1] + sha256(renderer).hexdigest()[:12].encode(),
        court,
    )
    if changed != 1:
        raise ValueError("expected one versioned panel renderer")
    manifest = git("show", parent + ":panel-cache-version.js").stdout.decode()
    assets = json.loads(manifest.split("const PANEL_STATIC = ", 1)[1].strip().removesuffix(";"))
    for name, content in (("court.html", court), ("panel-ledger.js", renderer)):
        assets[name] = sha256(content).hexdigest()[:19]
    body = json.dumps(assets, ensure_ascii=False, indent=2, sort_keys=True)
    version = sha256(body.encode()).hexdigest()[:19]
    manifest = f'const PANEL_CACHE_VERSION = "{version}";\nconst PANEL_STATIC = {body};\n'
    return {"court.html": court, "panel-cache-version.js": manifest.encode()}


def publish(files, meta):
    blobs = {name: git("hash-object", "-w", "--stdin", data=value).stdout.decode().strip()
             for name, value in files.items()}
    with tempfile.TemporaryDirectory() as tmp:
        index = Path(tmp) / "index"
        for attempt in range(1, 5):
            git("fetch", "--quiet", "--no-tags", "--no-write-fetch-head",
                "origin", "+refs/heads/main:" + BASE)
            parent = git("rev-parse", BASE).stdout.decode().strip()
            previous = git("show", parent + ":panel-feed-meta.json", check=False)
            if meta and previous.returncode == 0 and json.loads(previous.stdout)["as_of"] >= meta["as_of"]:
                print(json.dumps({"outcome": "superseded", "remote_commit": parent}))
                return
            git("read-tree", parent, index=index)
            release_blobs = dict(blobs)
            if "panel-ledger.js" in files:
                for name, data in renderer_files(parent, files["panel-ledger.js"]).items():
                    release_blobs[name] = git("hash-object", "-w", "--stdin", data=data).stdout.decode().strip()
            for name, blob in release_blobs.items():
                git("update-index", "--add", "--cacheinfo", f"100644,{blob},{name}", index=index)
            tree = git("write-tree", index=index).stdout.decode().strip()
            if tree == git("rev-parse", parent + "^{tree}").stdout.decode().strip():
                print(json.dumps({"outcome": "unchanged", "remote_commit": parent}))
                return
            commit = git("commit-tree", tree, "-p", parent, "-m",
                         "Publish redacted ledger feed and freshness metadata").stdout.decode().strip()
            if git("push", "origin", commit + ":refs/heads/main", check=False).returncode == 0:
                print(json.dumps({"published_commit": commit}))
                return
            log_release("push_failed", attempt=attempt, parent=parent, candidate=commit)
    raise RuntimeError("publication did not fast-forward")


def log_release(outcome, **fields):
    row = {"at": datetime.now().astimezone().isoformat(), "outcome": outcome, **fields}
    with (ROOT / ".git" / "chitu-public-release-runs.jsonl").open("a", encoding="utf-8") as log:
        log.write(json.dumps(row) + "\n")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        log_release("failed", error=type(error).__name__)
        raise
    else:
        log_release("completed")
