"""Send one event from a detached producer process via the configured transport."""
import argparse
import base64
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    parser.add_argument("payload")
    args = parser.parse_args()
    stage = "read-config"
    try:
        config = json.loads(args.config.read_text(encoding="utf-8-sig"))
        stage = "decode-events"
        payload = base64.b64decode(args.payload, validate=True)
        events = json.loads(payload)
        if isinstance(events, dict):
            events = [events]
        stage = "submit"
        failed = False
        for event in events:
            try:
                result = subprocess.run(
                    config["submit"], input=json.dumps(event, ensure_ascii=False).encode(),
                    capture_output=True, timeout=25, check=True,
                )
                receipt = parse_receipt(result.stdout)
                if receipt is None or not confirmed_delivery(receipt):
                    log_failure(args.config, ValueError("missing or unsuccessful receiver receipt"),
                                event, stage, config.get("failure_notify"), receipt)
                    failed = True
            except (OSError, subprocess.SubprocessError) as exc:
                receipt = parse_receipt(getattr(exc, "stdout", None))
                if receipt is not None and confirmed_delivery(receipt):
                    # The receiver committed and delivered before SSH timed out or failed.
                    with args.config.with_suffix(".receipts.jsonl").open("a", encoding="utf-8") as stream:
                        stream.write(json.dumps({"at": datetime.now(timezone.utc).isoformat(),
                                                 "transport_error": str(exc), "receipt": receipt}) + "\n")
                    continue
                log_failure(args.config, exc, event, stage, config.get("failure_notify"), receipt)
                failed = True
        return int(failed)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        log_failure(args.config, exc, None, stage)
        return 1


def parse_receipt(output):
    try:
        receipt = json.loads(output) if output else None
    except (ValueError, UnicodeError):
        return None
    if (isinstance(receipt, dict) and type(receipt.get("seq")) is int
            and receipt["seq"] > 0 and isinstance(receipt.get("committed_at"), str)
            and receipt["committed_at"] and {"bridge_receipt", "error"} <= receipt.keys()):
        return receipt
    return None


def confirmed_delivery(receipt):
    return (receipt["error"] is None and isinstance(receipt["bridge_receipt"], str)
            and bool(receipt["bridge_receipt"].strip()))


def log_failure(config, exc, event, stage, notify=None, receipt=None):
    # A delivery failure may occur after the remote commit. Keep its stdout
    # receipt apart from stderr so the operator can check before retrying.
    record = {
        "at": datetime.now(timezone.utc).isoformat(),
        "stage": stage,
        "error": str(exc),
        "detail": failure_output(getattr(exc, "stdout", None) or getattr(exc, "stderr", None)),
        "stderr": failure_output(getattr(exc, "stderr", None)),
        "returncode": getattr(exc, "returncode", None),
        "event": event,
        "receiver_receipt": receipt,
    }
    error_path = config.with_suffix(".errors.jsonl")
    with error_path.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(record) + "\n")
    if not notify:
        return
    notice = {key: record[key] for key in ("at", "stage", "returncode")}
    notice["type"] = "common_ledger_submit_failed"
    notice["log"] = str(error_path)
    notice["committed_seq"] = receipt["seq"] if receipt is not None else None
    try:
        result = subprocess.run(
            notify, input=(json.dumps(notice) + "\n").encode("utf-8"),
            capture_output=True, timeout=15, check=True,
        )
        receipt = result.stdout.decode("utf-8").strip()
        if not receipt:
            raise ValueError("failure notification returned no receipt")
        outcome = {"alert_receipt": receipt[:2000]}
    except (OSError, ValueError, subprocess.SubprocessError) as alert_error:
        outcome = {"alert_error": str(alert_error)}
    with error_path.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps({**notice, **outcome}) + "\n")


def failure_output(value):
    return value.decode("utf-8", errors="replace")[:2000] if value else ""


if __name__ == "__main__":
    sys.exit(main())
