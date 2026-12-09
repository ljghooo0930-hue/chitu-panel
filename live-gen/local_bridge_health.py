"""Independent watchdog and round receipt for local-line-bridge-2m."""
import argparse
import base64
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import subprocess
import sys

CST = timezone(timedelta(hours=8))
OK = re.compile(
    r"^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) CST OK "
    r"在干 (\d+) 条（写入/刷新 (\d+)），收尾标 done (\d+)，删旧 done (\d+)\s*$"
)


def receipts(lines):
    for line in lines:
        match = OK.fullmatch(line)
        if match:
            at, active, refreshed, finished, removed = match.groups()
            yield {
                "at": datetime.fromisoformat(at).replace(tzinfo=CST),
                "active": int(active), "refreshed": int(refreshed),
                "finished": int(finished), "removed": int(removed),
            }


def run_round(log, command):
    # Run serially with the existing bridge, which appends the OK receipt.
    with log.open("a+b") as stream:
        stream.seek(0, 2)
        start = stream.tell()
        result = subprocess.run(command, check=False)
        stream.seek(start)
        lines = stream.read().decode("utf-8", "replace").splitlines()
    row = next(reversed(list(receipts(lines))), None)
    report = {"stage": "bridge-round", "commandExit": result.returncode}
    if row:
        report.update(row, at=row["at"].isoformat(), spawns=row["active"])
    print(json.dumps(report))
    if result.returncode:
        return result.returncode
    if row is None:
        return 4
    return 0 if row["active"] else 3


def watch(log, state, config, minutes, now):
    if sorted(set(minutes)) != minutes or minutes[0] <= 0:
        raise ValueError("three thresholds must be positive and strictly increasing")
    with log.open(encoding="utf-8", errors="replace") as stream:
        last = max((row["at"] for row in receipts(stream) if row["at"] <= now), default=None)
    if last is None:
        raise ValueError("no timestamped bridge OK receipt")
    age = (now - last).total_seconds()
    level = sum(age >= threshold * 60 for threshold in minutes)
    previous = json.loads(state.read_text(encoding="utf-8")) if state.exists() else {}
    if not level or previous.get("lastOK") == last.isoformat() and previous.get("level", 0) >= level:
        return 0
    event = {
        "source": "local-line-bridge-2m", "task": "两分钟桥断档",
        "status": f"BRIDGE_STALE_{level}", "at": now.isoformat(timespec="seconds"),
        "situation": f"第 {level} 档，阈值 {minutes[level - 1]} 分钟，最后 OK {last.isoformat()}，已过 {int(age)} 秒",
    }
    payload = base64.b64encode(json.dumps(event, ensure_ascii=False).encode()).decode("ascii")
    sender = Path(__file__).resolve().parent.parent / "deploy/chitu-ledger-service/send_common_ledger_event.py"
    result = subprocess.run([sys.executable, str(sender), str(config), payload], check=False)
    if result.returncode:
        return result.returncode
    pending = state.with_suffix(state.suffix + ".pending")
    pending.write_text(json.dumps({"lastOK": last.isoformat(), "level": level}), encoding="utf-8")
    pending.replace(state)
    print(json.dumps(event, ensure_ascii=False))
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    run = actions.add_parser("run")
    run.add_argument("log", type=Path)
    run.add_argument("command", nargs=argparse.REMAINDER)
    check = actions.add_parser("watch")
    check.add_argument("log", type=Path)
    check.add_argument("state", type=Path)
    check.add_argument("config", type=Path)
    check.add_argument("--minutes", type=int, nargs=3, required=True)
    args = parser.parse_args()
    try:
        if args.action == "run":
            command = args.command[1:] if args.command[:1] == ["--"] else args.command
            if not command:
                parser.error("run requires a bridge command")
            return run_round(args.log, command)
        return watch(args.log, args.state, args.config, args.minutes, datetime.now(timezone.utc))
    except (OSError, ValueError) as exc:
        print(json.dumps({"stage": args.action, "error": str(exc)}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
