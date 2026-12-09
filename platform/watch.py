"""Compute pending alerts and the active deduplication keys."""
import json

from model import timestamp
from state import ticket_facts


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
