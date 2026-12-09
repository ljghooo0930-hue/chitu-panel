#!/usr/bin/env python3
"""Record each invocation of the existing PC3 snapshot pull command."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import NamedTemporaryFile
import time


def installation_signature(path):
    try:
        stat = path.stat()
    except FileNotFoundError:
        return None
    return stat.st_dev, stat.st_ino, stat.st_ctime_ns, stat.st_mtime_ns


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("current", type=Path, help="existing PC3 current directory")
    parser.add_argument("command", nargs=argparse.REMAINDER, help="existing pull command and arguments")
    args = parser.parse_args()
    command = args.command
    if command[:1] == ["--"]:
        command = command[1:]
    if not command:
        parser.error("missing pull command")

    started = int(time.time())
    receipt_path = args.current.parent / "last-pull.json"
    log_path = args.current.parent / "pull-rounds.jsonl"
    processes_path = args.current / "processes.json"
    stage = "pull"
    code = 1
    try:
        previous = installation_signature(processes_path)
        code = subprocess.run(command, check=False).returncode
        if code == 0:
            stage = "validate"
            code = 1
            installed = installation_signature(processes_path)
            if installed is None or installed == previous:
                raise ValueError("pull exited 0 without installing current/processes.json")
            rows = json.loads(processes_path.read_text(encoding="utf-8-sig"))
            if not isinstance(rows, list) or not rows or not all(type(pid) is int and pid > 0 for pid in rows):
                raise ValueError("invalid PC3 processes.json")
            stage = "receipt"
            temporary = None
            try:
                with NamedTemporaryFile(
                    "w", encoding="utf-8", dir=receipt_path.parent, delete=False
                ) as stream:
                    temporary = Path(stream.name)
                    json.dump({"completedEpoch": int(time.time())}, stream)
                os.replace(temporary, receipt_path)
            finally:
                if temporary is not None:
                    temporary.unlink(missing_ok=True)
            stage = "done"
            code = 0
    except (OSError, ValueError) as error:
        print(f"PC3 pull {stage}: {error}", file=sys.stderr)
    finally:
        row = {"startedEpoch": started, "completedEpoch": int(time.time()),
               "stage": stage, "exit": code}
        with log_path.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(row) + "\n")
    return code if code >= 0 else 128 - code


if __name__ == "__main__":
    raise SystemExit(main())
