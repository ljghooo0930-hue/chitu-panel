from contextlib import closing
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest


CLI = Path(__file__).with_name("receipt.py")


class ReceiptCLI(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.config = self.root / "config.json"
        self.queue = self.root / "pending.sqlite3"
        self.mode = self.root / "mode"
        self.calls = self.root / "calls.jsonl"
        fake = self.root / "fake.py"
        fake.write_text("""
import json
from pathlib import Path
import sys

mode, calls = map(Path, sys.argv[1:])
event = json.load(sys.stdin.buffer)
with calls.open("a", encoding="utf-8") as stream:
    stream.write(json.dumps(event) + "\\n")
state = mode.read_text()
if state == "ok":
    print(json.dumps(dict(seq=42, committed_at=event["at"], bridge_receipt="fake", error=None)))
elif state == "committed":
    print(json.dumps(dict(seq=41, committed_at=event["at"], bridge_receipt=None, error="offline")))
else:
    print("{}")
""", encoding="utf-8")
        self.config.write_text(json.dumps({
            "submit": [sys.executable, str(fake), str(self.mode), str(self.calls)],
        }), encoding="utf-8")
        self.args = ["--ticket", "T1", "--kind", "start", "--device", "D1",
                     "--seat", "S1", "--note", "\u5f00\u5de5"]

    def cli(self, *args):
        return subprocess.run(
            [sys.executable, "-B", str(CLI), "--config", str(self.config),
             "--queue", str(self.queue), *args], capture_output=True, text=True,
            timeout=15,
        )

    def sent(self):
        return [json.loads(line) for line in self.calls.read_text().splitlines()]

    def test_submit_confirmed_receipt(self):
        self.mode.write_text("ok")
        result = self.cli(*self.args)
        self.assertEqual((result.returncode, result.stdout.strip()), (0, "42"))
        event, = self.sent()
        self.assertEqual(event["note"], "\u5f00\u5de5")
        self.assertEqual(event["type"], "receipt")

    def test_retry_queue_failed_flush_then_recover(self):
        self.mode.write_text("offline")
        result = self.cli(*self.args)
        self.assertEqual((result.returncode, result.stdout), (1, ""))
        self.assertEqual(len(self.sent()), 2)
        self.assertEqual(self.cli("flush").returncode, 1)
        self.assertEqual(len(self.sent()), 4)
        self.mode.write_text("ok")
        result = self.cli("flush")
        self.assertEqual((result.returncode, result.stdout.strip()), (0, "42"))
        events = self.sent()
        self.assertEqual(len(events), 5)
        self.assertEqual(events, [events[0]] * 5)
        self.assertEqual(self.cli("flush").stdout, "")
        self.assertEqual(len(self.sent()), 5)

    def test_committed_without_delivery_is_held(self):
        self.mode.write_text("committed")
        result = self.cli(*self.args)
        self.assertEqual((result.returncode, result.stdout), (1, ""))
        self.assertIn("seq 41", result.stderr)
        self.assertEqual(self.cli("flush").returncode, 1)
        self.assertEqual(len(self.sent()), 1)
        with closing(sqlite3.connect(self.queue)) as db:
            self.assertEqual(db.execute("SELECT committed_seq FROM pending").fetchone(), (41,))

    def test_done_requires_result(self):
        args = list(self.args)
        args[3] = "done"
        self.assertEqual(self.cli(*args).returncode, 2)
        self.assertFalse(self.calls.exists())
        self.mode.write_text("ok")
        result = self.cli(*args, "--result-ref", "deliverable.md")
        self.assertEqual(result.returncode, 0)
        self.assertEqual(self.sent()[0]["result_ref"], "deliverable.md")


if __name__ == "__main__":
    unittest.main()
