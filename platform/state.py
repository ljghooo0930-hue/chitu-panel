"""Project tickets and lights from the event stream at a supplied time."""
import argparse
import sqlite3
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import store
from model import replay, timestamp


def ticket_facts(events, now):
    facts, activity, _ = _ticket_facts(events, now)
    return facts, activity


def _ticket_facts(events, now):
    records, activity = replay(events, now)
    tickets = {}
    receipts = defaultdict(list)
    receipt_order = {}
    for position, record in enumerate(records):
        if record["type"] == "ticket":
            tickets[record["ticket_no"]] = record
        else:
            receipts[record["ticket_no"]].append(record)
            receipt_order[record["ticket_no"]] = position

    facts = {}
    for ticket_no, ticket in tickets.items():
        history = receipts[ticket_no]
        kinds = {receipt["kind"] for receipt in history}
        last = history[-1] if history else None
        last_kind = last["kind"] if last else None
        start = timestamp(ticket["start_deadline"])
        finish = ticket.get("finish_deadline")
        late_start = now > start and "start" not in kinds
        late_finish = bool(finish and now > timestamp(finish) and "done" not in kinds and last_kind != "stuck")
        status = "issued"
        if last_kind == "stuck":
            status = "stuck"
        elif last_kind == "done":
            status = "done"
        elif late_start:
            status = "start_overdue"
        elif late_finish:
            status = "finish_overdue"
        elif last_kind in ("start", "progress"):
            status = "working"
        facts[ticket_no] = {
            "ticket": ticket, "last_receipt": last, "status": status,
            "start_overdue": late_start, "finish_overdue": late_finish,
            "working": last_kind in ("start", "progress"),
        }
    return facts, activity, receipt_order


def project(events, now, *, stale_after, devices=(), seats=()):
    """Return JSON-serializable ticket, device and seat projections."""
    view, _ = _project(events, timestamp(now, "now"), stale_after, devices, seats)
    return view


def _project(events, now, stale_after, devices, seats):
    if not isinstance(stale_after, timedelta) or stale_after <= timedelta(0):
        raise ValueError("stale_after: expected a positive timedelta")
    tickets, activity, receipt_order = _ticket_facts(events, now)
    assignments = defaultdict(list)
    for facts in tickets.values():
        ticket = facts["ticket"]
        device, seat = ticket["device"], ticket.get("seat")
        assignments[device, None].append(facts)
        if seat is not None:
            assignments[device, seat].append(facts)

    def light(device, seat):
        last = activity.get((device, seat))
        assigned = assignments[device, seat]
        if last is None or now - last >= stale_after:
            color = "gray"
        elif any(facts["working"] for facts in assigned):
            color = "on"
        elif any(facts["status"] == "stuck" for facts in assigned):
            color = "stuck"
        else:
            color = "off"
        return {"light": color, "last_event_at": last.isoformat() if last is not None else None}

    device_keys = set(devices) | {device for device, _ in activity}
    seat_keys = set(seats) | {key for key in activity if key[1] is not None}
    device_keys.update(device for device, _ in seat_keys)
    return {
        "tickets": tickets,
        "devices": {device: light(device, None) for device in sorted(device_keys)},
        "seats": [{"device": device, "seat": seat, **light(device, seat)} for device, seat in sorted(seat_keys)],
    }, receipt_order


def publication(events, now, *, stale_after=timedelta(days=1), seats=()):
    """Return the platform-state.json document."""
    instant = timestamp(now, "now")
    view, receipt_order = _project(events, instant, stale_after, (), seats)
    states = {"start_overdue": "overdue_start", "finish_overdue": "overdue_finish"}
    tickets = []
    candidates = {}
    for ticket_no, facts in view["tickets"].items():
        ticket = facts["ticket"]
        receipt = facts["last_receipt"]
        seat = ticket.get("seat")
        tickets.append({
            "ticket_no": ticket_no,
            "title": ticket["title"],
            "device": ticket["device"],
            "seat": seat if seat is not None else "",
            "state": states.get(facts["status"], facts["status"]),
            "last_receipt_at": receipt["at"] if receipt else None,
            "note": receipt["note"] if receipt else "",
        })
        if seat is None:
            continue
        if facts["working"]:
            lamp = "on"
        elif facts["status"] == "stuck":
            lamp = "stuck"
        else:
            continue
        key = (ticket["device"], seat, lamp)
        position = receipt_order[ticket_no]
        if key not in candidates or position > candidates[key][0]:
            candidates[key] = (position, ticket_no)

    published_seats = []
    for entry in view["seats"]:
        key = (entry["device"], entry["seat"], entry["light"])
        _, current = candidates.get(key, (None, None))
        published_seats.append({
            "device": entry["device"],
            "seat": entry["seat"],
            "lamp": "unknown" if entry["light"] == "gray" else entry["light"],
            "current_ticket": current,
            "since": entry["last_event_at"],
        })
    return {"generated_at": instant.isoformat(), "source": "platform",
            "tickets": tickets, "seats": published_seats}


def event_parser(description):
    parser = argparse.ArgumentParser(description=description)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--jsonl", type=Path, help="event JSONL path")
    source.add_argument("--sqlite", type=Path, help="read-only event SQLite path")
    parser.add_argument("--now", help="ISO 8601 timestamp with timezone (default: current UTC time)")
    return parser


def current_time(now):
    return now if now is not None else datetime.now(timezone.utc).isoformat()


def check_destination(args, path):
    source = args.jsonl if args.jsonl is not None else args.sqlite
    protected = {source.resolve()}
    if args.jsonl is not None:
        protected.add(source.with_name(source.name + ".lock").resolve())
    else:
        protected.update(source.with_name(source.name + suffix).resolve()
                         for suffix in ("-wal", "-shm", "-journal"))
    if path.resolve() in protected:
        raise ValueError("destination must be separate from the event source and its sidecar files")


def main():
    parser = event_parser("Publish the derived platform state as an atomic JSON snapshot.")
    parser.add_argument("--output", default=Path("platform-state.json"), type=Path)
    parser.add_argument("--stale-after-seconds", type=int, default=86400)
    args = parser.parse_args()
    try:
        check_destination(args, args.output)
        events = store.read_events(jsonl=args.jsonl, sqlite=args.sqlite)
        document = publication(events, current_time(args.now),
                               stale_after=timedelta(seconds=args.stale_after_seconds))
        store.atomic_json(args.output, document)
    except (ValueError, OSError, OverflowError, sqlite3.Error) as error:
        parser.exit(1, f"{parser.prog}: {error}\n")


if __name__ == "__main__":
    main()
