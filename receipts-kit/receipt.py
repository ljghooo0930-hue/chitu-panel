"""Submit append-only device receipts through the platform store."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sqlite3
import sys

sys.dont_write_bytecode = True
PLATFORM = Path(__file__).resolve().parents[1] / "platform"
sys.path.insert(0, str(PLATFORM))
from model import ValidationError, validate
from store import CommonLedgerStore, SubmissionError


def open_queue(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=60, isolation_level=None)
    try:
        db.execute("""CREATE TABLE IF NOT EXISTS pending (
            id INTEGER PRIMARY KEY, event TEXT NOT NULL, committed_seq INTEGER
        )""")
        db.execute("""CREATE TABLE IF NOT EXISTS dead_letter (
            id INTEGER PRIMARY KEY, event TEXT NOT NULL, reason TEXT NOT NULL,
            moved_at TEXT NOT NULL
        )""")
    except BaseException:
        db.close()
        raise
    return db


# The cloud rejects these explicitly and they will never succeed on retry.
# Anything not matched here is treated as transient (stop the queue, keep the row).
PERMANENT_ERRORS = (
    re.compile(r"receipt precedes ticket", re.I),
    re.compile(r"chronological order", re.I),
    re.compile(r"duplicate ticket", re.I),
    re.compile(r"timestamp follows correction", re.I),
    re.compile(r"must equal correction time", re.I),
    re.compile(r"must preserve ticket issuance time", re.I),
    re.compile(r"expected an effective event", re.I),
    re.compile(r":\s*expected\s", re.I),  # field: expected ... (field validation)
)


def rejection_reason(error):
    """Return the explicit rejection reason, or None when it is not provably permanent."""
    if isinstance(error, ValidationError):
        return " ".join(str(error).split())
    if not isinstance(error, SubmissionError):
        return None
    texts = []
    receipt = error.receipt
    if isinstance(receipt, dict):
        value = receipt.get("error")
        if isinstance(value, str) and value.strip():
            texts.append(value)
    for value in (error.stderr, str(error)):
        if isinstance(value, str) and value.strip():
            texts.append(value)
    for text in texts:
        if any(pattern.search(text) for pattern in PERMANENT_ERRORS):
            return " ".join(text.split())
    return None


def submit(config, event):
    """Return (seq, committed_seq, rejection_reason)."""
    for _ in range(2):
        try:
            # Own the retry queue here; the store's internal queue is for other
            # callers and would otherwise hold the row a second time.
            return CommonLedgerStore(config).submit_once(event)["seq"], None, None
        except ValidationError as error:
            return None, None, rejection_reason(error)
        except SubmissionError as error:
            reason = rejection_reason(error)
            if reason:
                return None, None, reason
            # A known committed row must be reconciled by the receiver.
            receipt = error.receipt
            seq = receipt.get("seq") if isinstance(receipt, dict) else None
            if type(seq) is int and seq > 0:
                return None, seq, None
        except (OSError, ValueError):
            continue
    return None, None, None


def flush(db, config):
    while True:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(
            "SELECT id, event, committed_seq FROM pending ORDER BY id LIMIT 1"
        ).fetchone()
        if row is None:
            db.commit()
            return 0
        row_id, payload, committed_seq = row
        seq = None
        rejection = None
        if committed_seq is None:
            seq, committed_seq, rejection = submit(config, json.loads(payload))
        if rejection is not None:
            # A permanent rejection never succeeds on retry: park it aside and
            # let the following rows through.
            db.execute("INSERT INTO dead_letter(event, reason, moved_at) VALUES (?, ?, ?)",
                       (payload, rejection, datetime.now(timezone.utc).isoformat()))
            db.execute("DELETE FROM pending WHERE id = ?", (row_id,))
            db.commit()
            print(f"Pending row {row_id}: 永久拒绝（{rejection}），已移入 dead_letter",
                  file=sys.stderr)
            continue
        if seq is not None:
            db.execute("DELETE FROM pending WHERE id = ?", (row_id,))
        elif committed_seq is not None:
            db.execute("UPDATE pending SET committed_seq = ? WHERE id = ?",
                       (committed_seq, row_id))
        db.commit()
        if seq is not None:
            print(seq, flush=True)
            continue
        if committed_seq is not None:
            print(f"Pending row {row_id}: receiver reconciliation needed for seq {committed_seq}",
                  file=sys.stderr)
        else:
            print(f"Pending row {row_id}: no confirmed receipt", file=sys.stderr)
        return 1


def main(default_config=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["flush"], nargs="?")
    parser.add_argument("--config", type=Path,
                        default=os.environ.get("CHITU_RECEIPT_CONFIG") or default_config)
    parser.add_argument("--queue", type=Path, default=os.environ.get("CHITU_RECEIPT_QUEUE")
                        or Path.home() / ".chitu-receipts" / "pending.sqlite3")
    parser.add_argument("--ticket")
    parser.add_argument("--kind", choices=["start", "progress", "done", "stuck"])
    parser.add_argument("--device")
    parser.add_argument("--seat")
    parser.add_argument("--note")
    parser.add_argument("--result-ref")
    args = parser.parse_args()

    if args.config is None:
        parser.error("set --config or CHITU_RECEIPT_CONFIG")
    if args.action:
        if any(value is not None for value in
               (args.ticket, args.kind, args.device, args.seat, args.note, args.result_ref)):
            parser.error("flush accepts only --config and --queue")
    else:
        event = {
            "type": "receipt", "ticket_no": args.ticket, "kind": args.kind,
            "at": datetime.now(timezone.utc).isoformat(), "by_device": args.device,
            "by_seat": args.seat, "note": args.note, "result_ref": args.result_ref,
        }
        try:
            validate(event)
        except ValueError as error:
            parser.error(str(error))

    try:
        with closing(open_queue(args.queue)) as db:
            if args.action:
                return flush(db, args.config)
            db.execute("BEGIN IMMEDIATE")
            seq, committed_seq, rejection = submit(args.config, event)
            if rejection is not None:
                db.execute("INSERT INTO dead_letter(event, reason, moved_at) VALUES (?, ?, ?)",
                           (json.dumps(event, ensure_ascii=False), rejection,
                            datetime.now(timezone.utc).isoformat()))
                db.commit()
                print(f"Receipt 永久拒绝（{rejection}），已移入 dead_letter", file=sys.stderr)
                return 1
            if seq is None:
                row = db.execute("INSERT INTO pending(event, committed_seq) VALUES (?, ?)",
                                 (json.dumps(event, ensure_ascii=False), committed_seq))
                db.commit()
                detail = (f", receiver reconciliation needed for seq {committed_seq}"
                          if committed_seq is not None else "")
                print(f"Queued row {row.lastrowid} in {args.queue}{detail}", file=sys.stderr)
                return 1
            db.commit()
            print(seq)
            return 0
    except (OSError, sqlite3.Error) as error:
        print(f"Queue operation failed: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
