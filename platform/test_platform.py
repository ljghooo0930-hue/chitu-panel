"""Offline contract tests. Run with py -3 -B -m unittest discover -s platform -v."""
from contextlib import closing
from datetime import timedelta
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest

from model import ValidationError, replay, validate
from state import project
from store import CommonLedgerStore, JsonlStore, SubmissionError, read_events
from watch import scan


def at(minute):
    return f"2026-12-10T09:{minute:02}:00+08:00"


def ticket(**changes):
    return {
        "type": "ticket", "ticket_no": "T1", "title": "云台", "from_line": "门",
        "device": "dev", "seat": "A", "created_at": at(0), "start_deadline": at(5),
        "finish_deadline": at(10), "task_ref": "task.md", **changes,
    }


def receipt(kind, minute=2, **changes):
    return {
        "type": "receipt", "ticket_no": "T1", "kind": kind, "at": at(minute),
        "by_device": "dev", "by_seat": "A", "note": "等材料" if kind == "stuck" else "回执",
        "result_ref": "result.md" if kind == "done" else None, **changes,
    }


class PlatformTest(unittest.TestCase):
    def snapshot(self, events, minute=3, **options):
        return project(events, at(minute), stale_after=timedelta(minutes=30), **options)

    def status(self, events, minute=3):
        return self.snapshot(events, minute)["tickets"]["T1"]["status"]

    def test_lifecycle_through_jsonl(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JsonlStore(Path(directory) / "events.jsonl")
            self.assertEqual(store.read(), [])
            self.assertEqual(store.append(ticket()), 1)
            self.assertEqual(self.status(store.read()), "issued")
            self.assertEqual(store.append(receipt("start")), 2)
            self.assertEqual(self.status(store.read()), "working")
            self.assertEqual(store.append(receipt("done", 3)), 3)
            self.assertEqual(self.status(store.read()), "done")

    def test_start_timeout_and_resolution(self):
        events = [ticket()]
        self.assertEqual(scan(events, at(5))["pending"], [])
        self.assertEqual(self.status(events, 6), "start_overdue")
        alert, = scan(events, at(6))["pending"]
        self.assertEqual((alert["ticket_no"], alert["category"], alert["at"]), ("T1", "start_overdue", at(5)))
        self.assertEqual(scan(events, at(7), [alert["dedup_key"]])["pending"], [])
        events.append(receipt("start", 7))
        self.assertEqual(scan(events, at(7), [alert["dedup_key"]])["active_keys"], [])

    def test_finish_timeout_and_stuck_suppression(self):
        events = [ticket(), receipt("start")]
        self.assertEqual(self.status(events, 11), "finish_overdue")
        alert, = scan(events, at(11))["pending"]
        self.assertEqual((alert["category"], alert["at"]), ("finish_overdue", at(10)))
        self.assertEqual(scan(events, at(11), [alert["dedup_key"]])["pending"], [])
        events.append(receipt("stuck", 11))
        self.assertEqual([item["category"] for item in scan(events, at(11))["pending"]], ["stuck"])

    def test_stuck_reason_and_deduplication(self):
        events = [ticket(), receipt("start"), receipt("stuck", 3)]
        self.assertEqual(self.status(events), "stuck")
        alert, = scan(events, at(3))["pending"]
        self.assertEqual((alert["category"], alert["reason"], alert["at"]), ("stuck", "等材料", at(3)))
        events.append(receipt("progress", 4))
        self.assertEqual(scan(events, at(4))["active_keys"], [])
        events.append(receipt("stuck", 5))
        self.assertEqual(scan(events, at(5), [alert["dedup_key"]])["pending"], [])

    def test_progress_keeps_working_and_future_events_are_hidden(self):
        events = [ticket(), receipt("start"), receipt("progress", 3), receipt("done", 4)]
        self.assertEqual(self.status(events), "working")
        self.assertEqual(self.status([ticket(), receipt("progress")]), "working")

    def test_invalid_fields(self):
        for event, field in (
            (receipt("done", result_ref=None), "result_ref"),
            (receipt("unknown"), "kind"),
            (receipt("start", at="2026-12-10"), "at"),
            (ticket(title=""), "title"),
        ):
            with self.subTest(field=field), self.assertRaisesRegex(ValidationError, field):
                validate(event)

    def test_correction_replaces_receipt_and_preserves_log(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JsonlStore(Path(directory) / "events.jsonl")
            original = [ticket(), receipt("start"), receipt("stuck", 3)]
            for event in original:
                store.append(event)
            correction = {"type": "correction", "at": at(4), "replaces": 3, "replacement": receipt("done", 4)}
            store.append(correction)
            self.assertEqual(store.read(), original + [correction])
            self.assertEqual(self.status(store.read(), 3), "stuck")
            self.assertEqual(self.status(store.read(), 4), "done")
            self.assertEqual(scan(store.read(), at(4))["active_keys"], [])

    def test_all_lights(self):
        events = [
            ticket(), ticket(ticket_no="T2", seat="B"), ticket(ticket_no="T3", seat="C"),
            receipt("start"), receipt("stuck", ticket_no="T2", by_seat="B"),
            receipt("done", ticket_no="T3", by_seat="C"),
        ]
        view = self.snapshot(events, seats=[("dev", "D")])
        self.assertEqual({entry["seat"]: entry["light"] for entry in view["seats"]},
                         {"A": "on", "B": "stuck", "C": "off", "D": "gray"})
        self.assertEqual(view["devices"]["dev"]["light"], "on")
        self.assertEqual(self.snapshot(events, 32)["devices"]["dev"]["light"], "gray")

    def test_invalid_stream_append_preserves_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "events.jsonl"
            store = JsonlStore(path)
            with self.assertRaisesRegex(ValidationError, "precedes ticket"):
                store.append(receipt("start"))
            store.append(ticket())
            store.append(receipt("start"))
            original = path.read_bytes()
            with self.assertRaisesRegex(ValidationError, "duplicate"):
                store.append(ticket(created_at=at(2)))
            with self.assertRaisesRegex(ValidationError, "chronological"):
                store.append(receipt("progress", 1))
            self.assertEqual(path.read_bytes(), original)

    def test_timeout_with_delivery_is_logged_and_never_queued(self):
        reply = {"seq": 1, "committed_at": at(0), "bridge_receipt": "confirmed", "error": None}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config = root / "sender.json"
            script = (
                "import sys,time; sys.stdin.buffer.read(); "
                f"print({json.dumps(reply)!r}, flush=True); time.sleep(15)"
            )
            config.write_text(json.dumps({
                "submit": [sys.executable, "-c", script], "timeout": 2,
            }), encoding="utf-8")
            store = CommonLedgerStore(config)
            self.assertEqual(store.append(ticket()), reply)
            self.assertEqual(json.loads((root / ".receipts.jsonl").read_bytes()), reply)
            self.assertFalse((root / ".pending.jsonl").exists())
            self.assertEqual(store.flush(), [])

    def test_queue_survives_failure_and_cli_flush_drains_in_order(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            database = root / "events.sqlite3"
            config = root / "sender.json"
            command = [sys.executable, "-B", str(Path(__file__).with_name("store.py"))]
            config.write_text(json.dumps({
                "submit": [*command, "receive", "--sqlite", str(database)],
                "queue": "pending.jsonl", "receipts": "confirmed.jsonl",
            }), encoding="utf-8")
            for event in [ticket(), receipt("start")]:
                with self.assertRaises(SubmissionError):
                    CommonLedgerStore(config).append(event)
            queue = root / "pending.jsonl"
            queued = queue.read_bytes()
            self.assertEqual([json.loads(line) for line in queued.splitlines()], [ticket(), receipt("start")])
            with self.assertRaises(SubmissionError):
                CommonLedgerStore(config).flush()
            self.assertEqual(queue.read_bytes(), queued)
            self.assertFalse(database.exists())
            with closing(sqlite3.connect(database)) as connection, connection:
                connection.execute("CREATE TABLE events(seq INTEGER PRIMARY KEY, "
                                   "raw TEXT NOT NULL, stored_at TEXT NOT NULL)")
            completed = subprocess.run([*command, "flush", "--config", str(config)],
                                       check=True, capture_output=True)
            self.assertEqual([item["seq"] for item in json.loads(completed.stdout)], [1, 2])
            self.assertEqual(queue.read_bytes(), b"")
            self.assertEqual(read_events(sqlite=database), [ticket(), receipt("start")])
            self.assertEqual(len((root / "confirmed.jsonl").read_bytes().splitlines()), 2)
            self.assertEqual(CommonLedgerStore(config).flush(), [])
            self.assertEqual(len(read_events(sqlite=database)), 2)

    def test_submit_requires_confirmed_receiver_receipt(self):
        expected = {"seq": 3, "committed_at": at(1), "bridge_receipt": "confirmed", "error": None}
        for reply, exit_code, accepted in (
            (expected, 0, True),
            (expected, 1, True),
            ({**expected, "bridge_receipt": ""}, 0, False),
            ({**expected, "error": "no delivery"}, 0, False),
            ({**expected, "seq": True}, 0, False),
            (None, 0, False),
        ):
            with self.subTest(reply=reply, exit_code=exit_code), tempfile.TemporaryDirectory() as directory:
                script = (
                    "import json,sys; event=json.load(sys.stdin.buffer); "
                    "assert event['ticket_no']=='T1' and event['title']==chr(20113)+chr(21488); "
                    f"print({json.dumps(reply)!r}); sys.exit({exit_code})"
                )
                store = CommonLedgerStore({
                    "submit": [sys.executable, "-c", script],
                    "queue": str(Path(directory) / "pending.jsonl"),
                    "receipts": str(Path(directory) / "receipts.jsonl"),
                })
                if accepted:
                    self.assertEqual(store.append(ticket()), expected)
                else:
                    with self.assertRaises(SubmissionError) as raised:
                        store.append(ticket())
                    self.assertEqual(raised.exception.receipt, reply)


class PerTicketTimingTests(unittest.TestCase):
    """Timing is scoped to a ticket, and derivation ignores cross-ticket arrival order."""

    def events(self):
        first = ticket()
        second = ticket(ticket_no="T2", seat="B", created_at=at(1))
        early = receipt("start")                                  # T1 @2
        late = receipt("done", 3, ticket_no="T2", by_seat="B")    # T2 @3
        return [first, second, early, late], [second, first, late, early]

    def test_out_of_order_arrival_matches_sorted_state(self):
        ordered, shuffled = self.events()
        # A global monotonic check would reject the shuffled stream outright.
        self.assertEqual(replay(shuffled)[0], replay(ordered)[0])
        self.assertEqual(replay(shuffled)[1], replay(ordered)[1])
        options = dict(stale_after=timedelta(minutes=30))
        self.assertEqual(project(shuffled, at(4), **options), project(ordered, at(4), **options))
        self.assertEqual(scan(shuffled, at(4)), scan(ordered, at(4)))

    def test_old_receipt_after_new_ticket_is_accepted(self):
        events = [ticket(ticket_no="T2", seat="B", created_at=at(8),
                         start_deadline=at(10), finish_deadline=None),
                  ticket(), receipt("start")]
        # T1 receipt @2 arrives after T2 ticket @8: legal, no global order needed.
        self.assertEqual(len(replay(events)[0]), 3)
        self.assertEqual(scan(events, at(9))["pending"], [])

    def test_same_ticket_order_still_enforced(self):
        cases = (
            [ticket(), receipt("start", 5), receipt("progress", 4)],
            [ticket(created_at=at(5)), receipt("start", 4)],
        )
        for events in cases:
            with self.subTest(events=events), self.assertRaisesRegex(ValidationError, "chronological"):
                replay(events)
        with self.assertRaisesRegex(ValidationError, "precedes ticket"):
            replay([receipt("start")])

    def test_jsonl_append_accepts_cross_ticket_inversion(self):
        with tempfile.TemporaryDirectory() as directory:
            store = JsonlStore(Path(directory) / "events.jsonl")
            events = [ticket(ticket_no="T2", seat="B", created_at=at(8)), ticket(), receipt("start")]
            for index, event in enumerate(events, 1):
                self.assertEqual(store.append(event), index)
            self.assertEqual(store.read(), events)


if __name__ == "__main__":
    unittest.main()
