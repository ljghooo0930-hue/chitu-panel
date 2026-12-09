"""Project tickets and lights from the event stream at a supplied time."""
from collections import defaultdict
from datetime import timedelta

from model import replay, timestamp


def ticket_facts(events, now):
    records, activity = replay(events, now)
    tickets = {}
    receipts = defaultdict(list)
    for record in records:
        if record["type"] == "ticket":
            tickets[record["ticket_no"]] = record
        else:
            receipts[record["ticket_no"]].append(record)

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
    return facts, activity


def project(events, now, *, stale_after, devices=(), seats=()):
    """Return JSON-serializable ticket, device and seat projections."""
    now = timestamp(now, "now")
    if not isinstance(stale_after, timedelta) or stale_after <= timedelta(0):
        raise ValueError("stale_after: expected a positive timedelta")
    tickets, activity = ticket_facts(events, now)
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
    }
