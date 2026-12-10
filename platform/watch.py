"""Compute pending alerts and the active deduplication keys."""
import json
from pathlib import Path
import sqlite3

import store

from model import timestamp
from state import check_destination, current_time, event_parser, ticket_facts


def scan(events, now, reported_keys=()):
    """Return pending alerts and active keys. The caller owns the durable report history."""
    facts, _ = ticket_facts(events, timestamp(now, "now"))
    reported = set(reported_keys)
    pending = []
    active_keys = []

    def add(ticket_no, category, reason, at):
        key = json.dumps([ticket_no, category], ensure_ascii=False, separators=(",", ":"))
        active_keys.append(key)
        if key not in reported:
            pending.append({
                "ticket_no": ticket_no, "category": category, "reason": reason,
                "at": at, "dedup_key": key,
            })

    for ticket_no, item in facts.items():
        ticket = item["ticket"]
        if item["start_overdue"]:
            add(ticket_no, "start_overdue", "超过开工期限且无 start 回执", ticket["start_deadline"])
        if item["finish_overdue"]:
            add(ticket_no, "finish_overdue", "超过完工期限且无 done 回执", ticket["finish_deadline"])
        if item["status"] == "stuck":
            receipt = item["last_receipt"]
            add(ticket_no, "stuck", receipt["note"], receipt["at"])
    return {"pending": pending, "active_keys": active_keys}


def _reported_keys(path):
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return set()
    if not isinstance(document, dict):
        raise ValueError(f"{path}: expected a deduplication state object")
    for field in ("reported_keys", "active_keys"):
        keys = document.get(field)
        if not isinstance(keys, list) or any(not isinstance(key, str) for key in keys):
            raise ValueError(f"{path}: {field} must be an array of strings")
    return set(document["reported_keys"])


def main():
    parser = event_parser("Emit pending alerts as JSON and retain their deduplication state.")
    parser.add_argument("--dedup-state", type=Path, required=True)
    args = parser.parse_args()
    path = args.dedup_state
    lock = path.with_name(path.name + ".lock")
    try:
        check_destination(args, path)
        check_destination(args, lock)
        with store._lock(lock):
            reported = _reported_keys(path)
            events = store.read_events(jsonl=args.jsonl, sqlite=args.sqlite)
            batch = scan(events, current_time(args.now), reported)
            print(json.dumps(batch, ensure_ascii=True), flush=True)
            reported.update(alert["dedup_key"] for alert in batch["pending"])
            store.atomic_json(path, {"reported_keys": sorted(reported),
                                     "active_keys": batch["active_keys"]})
    except (ValueError, OSError, sqlite3.Error) as error:
        parser.exit(1, f"{parser.prog}: {error}\n")


if __name__ == "__main__":
    main()
