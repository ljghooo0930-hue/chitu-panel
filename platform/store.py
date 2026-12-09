"""JSONL storage and the configured common-ledger submission protocol."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
import subprocess

from model import replay, validate


class SubmissionError(RuntimeError):
    """Delivery is unconfirmed. Inspect the receiver receipt before retrying."""

    def __init__(self, reason, receipt=None):
        super().__init__(reason)
        self.receipt = receipt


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


class CommonLedgerStore:
    def __init__(self, config, timeout=25):
        command = config.get("submit")
        if not isinstance(command, (list, tuple)) or not command or not all(
            isinstance(arg, str) and arg for arg in command
        ):
            raise ValueError("submit: expected a non-empty command argument list")
        self.command = tuple(command)
        self.timeout = timeout

    def append(self, event):
        validate(event)
        payload = json.dumps(event, ensure_ascii=False, allow_nan=False).encode("utf-8")
        try:
            result = subprocess.run(self.command, input=payload, capture_output=True, timeout=self.timeout)
            output = result.stdout
            status = f"exit code {result.returncode}"
        except (OSError, subprocess.TimeoutExpired) as error:
            output = getattr(error, "stdout", None)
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
            return receipt
        raise SubmissionError(f"submit: missing or unsuccessful receiver receipt ({status})", receipt)
