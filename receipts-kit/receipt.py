"""Submit append-only device receipts through the platform store."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
import sys

sys.dont_write_bytecode = True
PLATFORM = Path(__file__).resolve().parents[1] / "platform"
sys.path.insert(0, str(PLATFORM))
from model import validate
from store import CommonLedgerStore, SubmissionError


def open_queue(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=60, isolation_level=None)
    try:
        db.execute("""CREATE TABLE IF NOT EXISTS pending (
            id INTEGER PRIMARY KEY, event TEXT NOT NULL, committed_seq INTEGER
        )""")
    except BaseException:
        db.close()
        raise
    return db


def submit(config, event):
    for _ in range(2):
        try:
            with config.open(encoding="utf-8-sig") as stream:
                settings = json.load(stream)
            if not isinstance(settings, dict):
                raise ValueError("configuration must be a JSON object")
            return CommonLedgerStore(settings).append(event)["seq"], None
        except SubmissionError as error:
            # A known committed row must be reconciled by the receiver.
            receipt = error.receipt
            seq = receipt.get("seq") if isinstance(receipt, dict) else None
            if type(seq) is int and seq > 0:
                return None, seq
        except (OSError, ValueError):
            continue
    return None, None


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
        if committed_seq is None:
            seq, committed_seq = submit(config, json.loads(payload))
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
            seq, committed_seq = submit(args.config, event)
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
