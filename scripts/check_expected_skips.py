#!/usr/bin/env python3
"""Fail when a JUnit report has a skipped test that scripts/expected-skips.json does not list."""

from __future__ import annotations

import argparse
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ALLOWLIST = ROOT / "scripts" / "expected-skips.json"


def skipped_tests(report: Path) -> tuple[int, dict[str, str]]:
    cases = list(ET.parse(report).getroot().iter("testcase"))
    skipped = {}
    for case in cases:
        marker = case.find("skipped")
        if marker is not None:
            test_id = f"{case.get('classname', '')}::{case.get('name', '')}"
            skipped[test_id] = marker.get("message") or ""
    return len(cases), skipped


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suite", help="key in expected-skips.json, such as python or worker")
    parser.add_argument("report", type=Path, help="JUnit XML report")
    parser.add_argument("--allowlist", type=Path, default=ALLOWLIST)
    args = parser.parse_args(argv)

    expected = {entry["id"] for entry in json.loads(args.allowlist.read_text(encoding="utf-8"))[args.suite]}
    total, skipped = skipped_tests(args.report)
    if total == 0:
        print(f"::error::{args.report} has no test cases; the suite did not report.", file=sys.stderr)
        return 1

    unexpected = sorted(set(skipped) - expected)
    for test_id in unexpected:
        reason = f" ({skipped[test_id]})" if skipped[test_id] else ""
        print(
            f"::error::Unexpected skip in {args.suite}: {test_id}{reason}. "
            f"Make its dependency available in this CI job, or list it in "
            f"scripts/expected-skips.json under {args.suite!r} with a reason.",
            file=sys.stderr,
        )
    for test_id in sorted(expected - set(skipped)):
        print(
            f"::notice::Listed skip did not occur in {args.suite}: {test_id}. "
            "If it now runs in CI, remove it from scripts/expected-skips.json."
        )
    if unexpected:
        return 1
    print(f"{args.suite}: {total} tests, {len(skipped)} skipped, all expected")
    return 0


if __name__ == "__main__":
    sys.exit(main())
