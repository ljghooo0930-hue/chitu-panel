"""Compare an exported main ledger with the public feed from the same round."""
import argparse
from collections import Counter
import json
from pathlib import Path


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def compare(main, feed, meta):
    identifiers = Counter(row["ticket_no"] for group in ("tickets", "history") for row in feed[group])
    expected = set(main["tickets"])
    actual = set(identifiers)
    return {
        "as_of": feed["as_of"],
        "same_publication_round": feed["as_of"] == meta["as_of"],
        "main_count": len(expected),
        "public_count": len(feed["tickets"]),
        "history_count": len(feed["history"]),
        "missing_from_publication": sorted(expected - actual),
        "missing_from_main": sorted(actual - expected),
        "duplicate_publication_ids": sorted(key for key, count in identifiers.items() if count > 1),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("main_snapshot", type=Path)
    parser.add_argument("panel_feed", type=Path)
    parser.add_argument("panel_feed_meta", type=Path)
    args = parser.parse_args()
    try:
        report = compare(read(args.main_snapshot), read(args.panel_feed), read(args.panel_feed_meta))
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(2, f"{exc}\n")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return int(
        not report["same_publication_round"]
        or bool(report["missing_from_publication"] or report["missing_from_main"]
                or report["duplicate_publication_ids"])
    )


if __name__ == "__main__":
    raise SystemExit(main())
