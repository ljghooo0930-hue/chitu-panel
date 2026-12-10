"""Offline acceptance tests for the publisher and watch commands."""
from datetime import timedelta
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest

from state import project
from store import JsonlStore, read_events
from test_platform import at, receipt, ticket
from watch import scan


PLATFORM = Path(__file__).resolve().parent


class ReadCommandsTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.jsonl = self.root / "events.jsonl"
        self.sqlite = self.root / "events # ledger.sqlite3"
        self.output = self.root / "platform-state.json"
        self.dedup = self.root / "watch.json"

    def fixture(self, events):
        for event in events:
            JsonlStore(self.jsonl).append(event)
        connection = sqlite3.connect(self.sqlite)
        try:
            with connection:
                connection.execute(
                    "CREATE TABLE events(seq INTEGER PRIMARY KEY, raw TEXT NOT NULL, stored_at TEXT NOT NULL)"
                )
                connection.executemany(
                    "INSERT INTO events(seq, raw, stored_at) VALUES (?, ?, ?)",
                    [(seq, json.dumps(events[seq - 1], ensure_ascii=False), at(12))
                     for seq in reversed(range(1, len(events) + 1))],
                )
        finally:
            connection.close()

    def command(self, script, source, now, *options):
        return subprocess.run(
            [sys.executable, "-B", str(PLATFORM / script), f"--{source}",
             str(getattr(self, source)), "--now", now, *map(str, options)],
            cwd=self.root, capture_output=True, encoding="utf-8",
        )

    def test_sqlite_jsonl_projection_and_watch_parity(self):
        events = [
            ticket(), receipt("start"), receipt("stuck", 3),
            {"type": "correction", "at": at(4), "replaces": 3,
             "replacement": receipt("progress", 4)},
        ]
        self.fixture(events)
        jsonl_events = read_events(jsonl=self.jsonl)
        sqlite_events = read_events(sqlite=self.sqlite)
        self.assertEqual(jsonl_events, events)
        self.assertEqual(sqlite_events, jsonl_events)
        options = {"stale_after": timedelta(days=1)}
        self.assertEqual(project(sqlite_events, at(11), **options),
                         project(jsonl_events, at(11), **options))
        self.assertEqual(scan(sqlite_events, at(11)), scan(jsonl_events, at(11)))

        result = self.command("watch.py", "sqlite", at(11), "--dedup-state", self.dedup)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), scan(jsonl_events, at(11)))

    def test_watch_persists_reports_and_clears_only_active_keys(self):
        self.fixture([ticket(finish_deadline=None), receipt("stuck", 3)])

        def watch(minute):
            result = self.command("watch.py", "jsonl", at(minute), "--dedup-state", self.dedup)
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads(result.stdout)

        first = watch(4)
        stuck, = first["pending"]
        self.assertEqual(stuck["category"], "stuck")
        self.assertEqual(watch(4), {"pending": [], "active_keys": first["active_keys"]})

        events = JsonlStore(self.jsonl)
        events.append(receipt("start", 5))
        self.assertEqual(watch(6), {"pending": [], "active_keys": []})
        events.append(receipt("stuck", 7))
        events.append(ticket(ticket_no="T2", created_at=at(8), start_deadline=at(9), finish_deadline=None))
        new, = watch(11)["pending"]
        self.assertEqual((new["ticket_no"], new["category"]), ("T2", "start_overdue"))
        state = json.loads(self.dedup.read_text(encoding="utf-8"))
        self.assertCountEqual(state["reported_keys"], [stuck["dedup_key"], new["dedup_key"]])
        self.assertCountEqual(state["active_keys"], state["reported_keys"])

    def test_publication_exact_schema_and_dual_source_bytes(self):
        self.fixture([
            ticket(finish_deadline=None),
            ticket(ticket_no="T2", seat="B"),
            ticket(ticket_no="T3", seat="C"),
            ticket(ticket_no="T4", seat="D"),
            ticket(ticket_no="T5", seat=None, start_deadline=at(15), finish_deadline=None),
            ticket(ticket_no="T6", seat="E", finish_deadline=None),
            receipt("start", 1),
            receipt("start", 2, ticket_no="T2", by_seat="B"),
            receipt("start", 2, ticket_no="T3", by_seat="C"),
            receipt("start", 2, ticket_no="T6", by_seat="E"),
            receipt("stuck", 3, ticket_no="T2", by_seat="B"),
            receipt("done", 4, ticket_no="T3", by_seat="C"),
        ])
        self.output.write_text('{"previous": true}', encoding="utf-8")
        result = self.command("state.py", "sqlite", at(11), "--output", self.output)
        self.assertEqual(result.returncode, 0, result.stderr)
        original = self.output.read_bytes()
        expected_tickets = [
            ("T1", "A", "working", at(1), "回执"),
            ("T2", "B", "stuck", at(3), "等材料"),
            ("T3", "C", "done", at(4), "回执"),
            ("T4", "D", "overdue_start", None, ""),
            ("T5", "", "issued", None, ""),
            ("T6", "E", "working", at(2), "回执"),
        ]
        expected_seats = [
            ("A", "on", "T1", "01:01"),
            ("B", "stuck", "T2", "01:03"),
            ("C", "off", None, "01:04"),
            ("D", "off", None, "01:00"),
            ("E", "on", "T6", "01:02"),
        ]
        self.assertEqual(json.loads(original), {
            "generated_at": "2026-12-10T01:11:00+00:00", "source": "platform",
            "tickets": [{"ticket_no": number, "title": "云台", "device": "dev", "seat": seat,
                         "state": state, "last_receipt_at": last, "note": note}
                        for number, seat, state, last, note in expected_tickets],
            "seats": [{"device": "dev", "seat": seat, "lamp": lamp, "current_ticket": current,
                       "since": f"2026-12-10T{since}:00+00:00"}
                      for seat, lamp, current, since in expected_seats],
        })
        result = self.command("state.py", "jsonl", at(11), "--output", self.output)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.output.read_bytes(), original)
        result = self.command("state.py", "jsonl", at(11), "--output", self.output,
                              "--stale-after-seconds", 0)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(self.output.read_bytes(), original)

    def test_publication_overdue_finish_unknown_and_tie_order(self):
        self.fixture([
            ticket(), ticket(ticket_no="T2", finish_deadline=None),
            receipt("start", 2, ticket_no="T2"), receipt("start", 2),
        ])
        result = self.command("state.py", "sqlite", at(11), "--output", self.output)
        self.assertEqual(result.returncode, 0, result.stderr)
        document = json.loads(self.output.read_text(encoding="utf-8"))
        self.assertEqual(document["tickets"][0]["state"], "overdue_finish")
        self.assertEqual(document["seats"][0]["current_ticket"], "T1")
        result = self.command("state.py", "sqlite", at(11), "--output", self.output,
                              "--stale-after-seconds", 60)
        self.assertEqual(result.returncode, 0, result.stderr)
        document = json.loads(self.output.read_text(encoding="utf-8"))
        self.assertEqual(document["seats"][0]["lamp"], "unknown")
        self.assertIsNone(document["seats"][0]["current_ticket"])

    def test_readonly_missing_database_and_output_collision(self):
        result = self.command("state.py", "sqlite", at(11), "--output", self.output)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertFalse(self.sqlite.exists())
        self.assertFalse(self.output.exists())

        self.fixture([ticket()])
        original = self.sqlite.read_bytes()
        result = self.command("state.py", "sqlite", at(11), "--output", self.sqlite)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(self.sqlite.read_bytes(), original)
