"""Validation and replay of the append-only platform event stream."""
from collections.abc import Mapping
from datetime import datetime, timezone
import re


class ValidationError(ValueError):
    """An event violates the platform contract."""


def timestamp(value, field="at"):
    if isinstance(value, str) and re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)", value
    ):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)
        except (ValueError, OverflowError):
            pass
    raise ValidationError(f"{field}: expected ISO 8601 timestamp with timezone")


def _text(event, field, nullable=False):
    value = event.get(field)
    if nullable and value is None:
        return
    if not isinstance(value, str) or not value.strip():
        raise ValidationError(f"{field}: expected non-empty text")


def validate(event):
    if not isinstance(event, Mapping):
        raise ValidationError("event: expected mapping")
    event_type = event.get("type")
    if event_type == "correction":
        if type(event.get("replaces")) is not int or event["replaces"] < 1:
            raise ValidationError("replaces: expected positive event number")
        replacement = event.get("replacement")
        if not isinstance(replacement, Mapping) or replacement.get("type") not in ("ticket", "receipt"):
            raise ValidationError("replacement: expected ticket or receipt")
        validate(replacement)
        corrected_at = timestamp(event.get("at"))
        if event_time(replacement) > corrected_at:
            raise ValidationError("replacement: timestamp follows correction")
        if replacement["type"] == "receipt" and event_time(replacement) != corrected_at:
            raise ValidationError("replacement.at: must equal correction time")
        return

    _text(event, "ticket_no")
    if event_type == "ticket":
        for field in ("title", "from_line", "device", "task_ref"):
            _text(event, field)
        _text(event, "seat", nullable=True)
        timestamp(event.get("created_at"), "created_at")
        timestamp(event.get("start_deadline"), "start_deadline")
        if event.get("finish_deadline") is not None:
            timestamp(event["finish_deadline"], "finish_deadline")
    elif event_type == "receipt":
        if event.get("kind") not in ("start", "progress", "done", "stuck"):
            raise ValidationError("kind: expected start, progress, done or stuck")
        timestamp(event.get("at"))
        _text(event, "by_device")
        _text(event, "by_seat", nullable=True)
        _text(event, "note")
        if event["note"].splitlines() != [event["note"]]:
            raise ValidationError("note: expected one line")
        _text(event, "result_ref", nullable=event["kind"] != "done")
    else:
        raise ValidationError("type: expected ticket, receipt or correction")


def event_time(event):
    field = "created_at" if event["type"] == "ticket" else "at"
    return timestamp(event.get(field), field)


def replay(events, now=None):
    """Return effective records and last activity per device and seat.

    Order is enforced per ticket only: the ticket comes first, a receipt is not
    earlier than its ticket, and receipts of one ticket never go backwards.
    Different tickets are independent, so a late receipt of an old ticket cannot
    be rejected just because newer events of other tickets already arrived.
    Returned records are ordered by time so state derivation is identical for
    out-of-order arrival and time-sorted arrival.
    """
    effective = {}
    tickets = {}
    activity = {}
    last_at = {}
    for number, event in enumerate(events, 1):
        try:
            validate(event)
            at = event_time(event)
            ticket_no = (event["replacement"]["ticket_no"] if event["type"] == "correction"
                         else event["ticket_no"])
            prior = last_at.get(ticket_no)
            if prior is not None and at < prior:
                raise ValidationError("timestamp: events must be in chronological order")
            last_at[ticket_no] = at
            if now is not None and at > now:
                continue

            record = event
            if event["type"] == "correction":
                old = effective.get(event["replaces"])
                record = event["replacement"]
                if old is None or (old["type"], old["ticket_no"]) != (record["type"], record["ticket_no"]):
                    raise ValidationError("replaces: expected an effective event of the same ticket and type")
                if old["type"] == "ticket" and event_time(old) != event_time(record):
                    raise ValidationError("replacement.created_at: must preserve ticket issuance time")
                del effective[event["replaces"]]
            elif event["type"] == "ticket" and event["ticket_no"] in tickets:
                raise ValidationError("ticket_no: duplicate ticket")

            ticket_no = record["ticket_no"]
            if record["type"] == "ticket":
                tickets[ticket_no] = record
            elif ticket_no not in tickets:
                raise ValidationError("ticket_no: receipt precedes ticket")

            ticket = tickets[ticket_no]
            devices = [(ticket["device"], ticket.get("seat"))]
            if record["type"] == "receipt":
                devices.append((record["by_device"], record.get("by_seat")))
            for device, seat in devices:
                for key in ((device, None), (device, seat)):
                    seen = activity.get(key)
                    if seen is None or at > seen:
                        activity[key] = at
            effective[number] = record
        except ValidationError as error:
            raise ValidationError(f"event {number}: {error}") from error
    # Stable sort by time only: equal timestamps keep append order, matching the
    # contract's "同刻以追加顺序为准" while making cross-ticket arrival order
    # irrelevant to the derived state.
    records = sorted(effective.values(), key=event_time)
    return records, activity
