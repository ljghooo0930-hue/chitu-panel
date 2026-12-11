from contextlib import closing
from datetime import datetime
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


class DeadLetterTests(unittest.TestCase):
    """Poison rows must not block the rest of the retry queue."""

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.queue = self.root / "pending.sqlite3"
        self.config = self.root / "config.json"
        self.attempts = self.root / "attempts.jsonl"
        self.offline = self.root / "offline"
        fake = self.root / "fake.py"
        fake.write_text("""
import json, sys
from pathlib import Path
data = Path(sys.argv[1])
event = json.load(sys.stdin.buffer)
with (data / "attempts.jsonl").open("a", encoding="utf-8") as stream:
    stream.write(json.dumps(event, ensure_ascii=False) + "\\n")
if event.get("note") == "毒行":
    print("event 1: ticket_no: receipt precedes ticket", file=sys.stderr)
    sys.exit(1)
if event.get("note") == "倒序行":
    print(json.dumps(dict(error="events must be in chronological order")))
    sys.exit(0)
if (data / "offline").exists():
    print("{}")
    sys.exit(0)
print(json.dumps(dict(seq=42, committed_at=event["at"], bridge_receipt="fake", error=None)))
""", encoding="utf-8")
        self.config.write_text(json.dumps({"submit": [sys.executable, str(fake), str(self.root)]}),
                               encoding="utf-8")
        with closing(sqlite3.connect(self.queue)) as db:
            db.execute("""CREATE TABLE pending (
                id INTEGER PRIMARY KEY, event TEXT NOT NULL, committed_seq INTEGER)""")
            db.execute("""CREATE TABLE dead_letter (
                id INTEGER PRIMARY KEY, event TEXT NOT NULL, reason TEXT NOT NULL,
                moved_at TEXT NOT NULL)""")

    def event(self, note, minute):
        return {"type": "receipt", "ticket_no": "T1", "kind": "start",
                "at": f"2026-12-10T09:{minute:02}:00+08:00", "by_device": "D1",
                "by_seat": "S1", "note": note, "result_ref": None}

    def enqueue(self, *events):
        with closing(sqlite3.connect(self.queue)) as db, db:
            for event in events:
                db.execute("INSERT INTO pending(event, committed_seq) VALUES (?, NULL)",
                           (json.dumps(event, ensure_ascii=False),))

    def tables(self):
        with closing(sqlite3.connect(self.queue)) as db:
            pending = db.execute("SELECT event FROM pending ORDER BY id").fetchall()
            letters = db.execute("SELECT event, reason, moved_at FROM dead_letter ORDER BY id").fetchall()
        return ([json.loads(row[0]) for row in pending], letters)

    def flush(self):
        return subprocess.run([sys.executable, "-B", str(CLI), "flush",
                               "--config", str(self.config), "--queue", str(self.queue)],
                              capture_output=True, text=True, timeout=15)

    def attempted_notes(self):
        return [json.loads(line)["note"] for line in self.attempts.read_text(encoding="utf-8").splitlines()]

    def test_poison_row_skipped_and_normal_row_continues(self):
        poison, good = self.event("毒行", 1), self.event("正常", 2)
        self.enqueue(poison, good)
        result = self.flush()
        self.assertEqual((result.returncode, result.stdout.strip()), (0, "42"))
        self.assertEqual(self.attempted_notes(), ["毒行", "正常"])
        pending, letters = self.tables()
        self.assertEqual(pending, [])
        self.assertEqual(len(letters), 1)

    def test_transient_failure_still_stops_the_queue(self):
        self.offline.touch()
        self.enqueue(self.event("一", 1), self.event("二", 2))
        result = self.flush()
        self.assertEqual((result.returncode, result.stdout), (1, ""))
        self.assertIn("no confirmed receipt", result.stderr)
        self.assertEqual(self.attempted_notes(), ["一", "一"])
        pending, letters = self.tables()
        self.assertEqual([event["note"] for event in pending], ["一", "二"])
        self.assertEqual(letters, [])

    def test_dead_letter_content_is_complete(self):
        poison = self.event("毒行", 1)
        self.enqueue(poison)
        result = self.flush()
        self.assertEqual(result.returncode, 0)
        _, letters = self.tables()
        event, reason, moved_at = letters[0]
        self.assertEqual(json.loads(event), poison)
        self.assertIn("receipt precedes ticket", reason)
        self.assertTrue(datetime.fromisoformat(moved_at))

    def test_explicit_json_error_also_moves_to_dead_letter(self):
        poison, good = self.event("倒序行", 1), self.event("正常", 2)
        self.enqueue(poison, good)
        result = self.flush()
        self.assertEqual((result.returncode, result.stdout.strip()), (0, "42"))
        self.assertEqual(self.attempted_notes(), ["倒序行", "正常"])
        pending, letters = self.tables()
        self.assertEqual(pending, [])
        self.assertIn("chronological order", letters[0][1])


if __name__ == "__main__":
    unittest.main()
