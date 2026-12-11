"""JSONL storage and the configured common-ledger submission protocol."""
import argparse
from contextlib import closing, contextmanager
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile

from model import replay, validate


class SubmissionError(RuntimeError):
    """Delivery is unconfirmed. Inspect the receiver receipt before retrying."""

    def __init__(self, reason, receipt=None, stderr=None):
        super().__init__(reason)
        self.receipt = receipt
        # Explicit diagnostics from the submit command (used to tell a permanent
        # rejection from a transport failure). Absent output stays None.
        self.stderr = stderr


@contextmanager
def _lock(path):
    with path.open("a+b") as stream:
        stream.seek(0)
        if os.name == "nt":
            import msvcrt

            msvcrt.locking(stream.fileno(), msvcrt.LK_LOCK, 1)
            try:
                yield
            finally:
                msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            fcntl.flock(stream, fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(stream, fcntl.LOCK_UN)


class JsonlStore:
    def __init__(self, path):
        self.path = Path(path)
        self.lock_path = self.path.with_name(self.path.name + ".lock")

    def _read(self):
        try:
            raw = self.path.read_bytes()
        except FileNotFoundError:
            return []
        if raw and not raw.endswith(b"\n"):
            raise ValueError(f"{self.path}: incomplete final JSONL record")
        records = []
        for number, line in enumerate(raw.split(b"\n")[:-1], 1):
            try:
                records.append(json.loads(line.decode("utf-8")))
            except ValueError as error:
                raise ValueError(f"{self.path}:{number}: invalid JSONL: {error}") from error
        return records

    def read(self):
        with _lock(self.lock_path):
            events = self._read()
            replay(events)
            return events

    def append(self, event):
        with _lock(self.lock_path):
            events = self._read()
            events.append(event)
            replay(events)
            line = json.dumps(event, ensure_ascii=False, allow_nan=False).encode("utf-8") + b"\n"
            with self.path.open("ab") as stream:
                stream.write(line)
                stream.flush()
                os.fsync(stream.fileno())
            return len(events)


def _json_line(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False) + "\n"


def _atomic_lines(path, values):
    path = Path(path)
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", newline="\n", dir=path.parent,
        prefix=f".{path.name}.", delete=False,
    ) as stream:
        temporary = Path(stream.name)
        try:
            for value in values:
                stream.write(_json_line(value))
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            os.replace(temporary, path)
        finally:
            stream.close()
            temporary.unlink(missing_ok=True)


def atomic_json(path, value):
    _atomic_lines(path, [value])


def _sqlite_events(connection):
    events = []
    for expected, (seq, raw) in enumerate(
        connection.execute("SELECT seq, raw FROM events ORDER BY seq"), 1
    ):
        if seq != expected:
            raise ValueError(f"events.seq: expected {expected}, got {seq}")
        events.append(json.loads(raw))
    return events


def read_events(*, jsonl=None, sqlite=None):
    if (jsonl is None) == (sqlite is None):
        raise ValueError("select exactly one event source")
    if jsonl is not None:
        return JsonlStore(jsonl).read()
    uri = Path(sqlite).resolve().as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True)) as connection:
        events = _sqlite_events(connection)
    replay(events)
    return events


def _record_event(database, event):
    validate(event)
    uri = Path(database).resolve().as_uri() + "?mode=rw"
    with closing(sqlite3.connect(uri, uri=True)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        events = _sqlite_events(connection)
        events.append(event)
        replay(events)
        committed_at = datetime.now(timezone.utc).isoformat()
        seq = connection.execute(
            "INSERT INTO events(raw, stored_at) VALUES (?, ?)",
            (_json_line(event).rstrip("\n"), committed_at),
        ).lastrowid
    return {"seq": seq, "committed_at": committed_at,
            "bridge_receipt": f"platform:{seq}", "error": None}


class CommonLedgerStore:
    def __init__(self, config, timeout=None):
        base = Path.cwd()
        config_path = None
        if isinstance(config, (str, os.PathLike)):
            config_path = Path(config).resolve()
            base = config_path.parent
            config = json.loads(config_path.read_text(encoding="utf-8"))
        if not isinstance(config, dict):
            raise ValueError("config: expected a JSON object")
        command = config.get("submit")
        if not isinstance(command, (list, tuple)) or not command or not all(
            isinstance(arg, str) and arg for arg in command
        ):
            raise ValueError("submit: expected a non-empty command argument list")
        self.command = tuple(command)
        self.timeout = config.get("timeout", 25) if timeout is None else timeout
        if type(self.timeout) not in (int, float) or not math.isfinite(self.timeout) or self.timeout <= 0:
            raise ValueError("timeout: expected positive seconds")
        queue, receipts = config.get("queue", ".pending.jsonl"), config.get("receipts", ".receipts.jsonl")
        for field, value in (("queue", queue), ("receipts", receipts)):
            if not isinstance(value, (str, os.PathLike)) or not os.fspath(value).strip():
                raise ValueError(f"{field}: expected a non-empty file path")
        self.queue = JsonlStore((base / queue).resolve())
        self.receipts = (base / receipts).resolve()
        paths = {self.queue.path, self.queue.lock_path.resolve(), self.receipts}
        if len(paths) != 3 or config_path in paths:
            raise ValueError("config, queue, queue lock and receipts must use distinct paths")

    def append(self, event):
        validate(event)
        with _lock(self.queue.lock_path):
            pending = self.queue._read()
            try:
                if pending:
                    raise SubmissionError("submit: earlier events are queued; run flush")
                return self._submit(event)
            except SubmissionError:
                _atomic_lines(self.queue.path, [*pending, event])
                raise

    def flush(self):
        sent = []
        with _lock(self.queue.lock_path):
            pending = self.queue._read()
            for index, event in enumerate(pending):
                validate(event)
                sent.append(self._submit(event))
                _atomic_lines(self.queue.path, pending[index + 1:])
        return sent

    def submit_once(self, event):
        """Validate and submit one event without using the internal retry queue.

        Callers that own their own durable retry queue (for example receipts-kit)
        use this so a failed delivery is recorded exactly once.
        """
        validate(event)
        return self._submit(event)

    def _submit(self, event):
        payload = json.dumps(event, ensure_ascii=False, allow_nan=False).encode("utf-8")
        stderr = None
        try:
            result = subprocess.run(self.command, input=payload, capture_output=True, timeout=self.timeout)
            output = result.stdout
            stderr = (result.stderr.decode("utf-8", errors="replace")
                      if result.stderr else None)
            status = f"exit code {result.returncode}"
        except (OSError, subprocess.TimeoutExpired) as error:
            output = getattr(error, "stdout", None)
            raw_stderr = getattr(error, "stderr", None)
            stderr = (raw_stderr.decode("utf-8", errors="replace")
                      if isinstance(raw_stderr, bytes) else raw_stderr)
            status = str(error)

        try:
            receipt = json.loads(output) if output else None
        except ValueError:
            receipt = None
        if (
            isinstance(receipt, dict)
            and type(receipt.get("seq")) is int and receipt["seq"] > 0
            and isinstance(receipt.get("committed_at"), str) and receipt["committed_at"].strip()
            and "error" in receipt and receipt["error"] is None
            and isinstance(receipt.get("bridge_receipt"), str) and receipt["bridge_receipt"].strip()
        ):
            try:
                with self.receipts.open("ab") as stream:
                    stream.write(_json_line(receipt).encode("utf-8"))
                    stream.flush()
                    os.fsync(stream.fileno())
            except (OSError, ValueError) as error:
                # A confirmed delivery must not enter the retry queue.
                print(f"submit: confirmed seq {receipt['seq']}, receipt log failed: {error}",
                      file=sys.stderr)
            return receipt
        raise SubmissionError(f"submit: missing or unsuccessful receiver receipt ({status})", receipt, stderr)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    for action in ("submit", "flush"):
        commands.add_parser(action).add_argument("--config", required=True)
    commands.add_parser("receive").add_argument("--sqlite", required=True)
    args = parser.parse_args()
    try:
        if args.action == "receive":
            result = _record_event(args.sqlite, json.load(sys.stdin.buffer))
        else:
            store = CommonLedgerStore(args.config)
            result = store.flush() if args.action == "flush" else store.append(json.load(sys.stdin.buffer))
        sys.stdout.buffer.write(_json_line(result).encode("utf-8"))
    except (SubmissionError, ValueError, OSError, sqlite3.Error) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
